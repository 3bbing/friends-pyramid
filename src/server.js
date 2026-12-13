import { createServer } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { clean, problem, reveal, snapshot, start, ttl } from './game.js';

const env = process.env;
const secure = env.NODE_ENV === 'production';
const host = env.HOST || '127.0.0.1';
const port = Number(env.PORT || 8080);
const origin = new URL(env.PUBLIC_ORIGIN || 'http://localhost:' + port);
if (secure && (origin.protocol !== 'https:' || !env.PUBLIC_ORIGIN || !env.DATA_FILE)) {
  throw new Error('Production needs an HTTPS PUBLIC_ORIGIN and a persistent DATA_FILE outside public/.');
}
const dataFile = resolve(env.DATA_FILE || 'var/friends-pyramid.sqlite');
mkdirSync(dirname(dataFile), { recursive: true, mode: 0o700 });
process.umask(0o077);
const db = new DatabaseSync(dataFile);
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2500; CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, expires INTEGER NOT NULL, data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS rooms_expiry ON rooms(expires);');
const get = db.prepare('SELECT data FROM rooms WHERE code=? AND expires>?');
const save = db.prepare('UPDATE rooms SET data=? WHERE code=?');
const insert = db.prepare('INSERT INTO rooms VALUES (?,?,?)');
const purge = db.prepare('DELETE FROM rooms WHERE expires<=?');
const count = db.prepare('SELECT count(*) AS n FROM rooms');
purge.run(Date.now());
setInterval(() => purge.run(Date.now()), 60_000).unref();

const codePattern = /^[a-f0-9]{16}$/;
const tokenPattern = /^[a-f0-9]{64}$/;
const hash = x => createHash('sha256').update(x).digest('hex');
const hex = n => randomBytes(n).toString('hex');
const api = /^\/api\/rooms\/([a-f0-9]{16})(?:\/(join|start|submit|reveal|question|close))?$/;
const ipLimit = new Map();
setInterval(() => ipLimit.clear(), 60_000).unref();
function limit(req, type, max) {
  // At a reverse proxy, forward a *single overwritten* client IP and explicitly enable this.
  const forwarded = req.headers['x-real-ip'];
  const ip = env.TRUST_PROXY === '1' && typeof forwarded === 'string' && /^[a-fA-F0-9.:]{2,45}$/.test(forwarded) ? forwarded : req.socket.remoteAddress;
  const key = type + ':' + ip;
  const hits = (ipLimit.get(key) || 0) + 1;
  if (ipLimit.size < 10000 || ipLimit.has(key)) ipLimit.set(key, hits);
  else problem(503, 'Der Server ist gerade ausgelastet.');
  if (hits > max) problem(429, 'Zu viele Versuche. Bitte warte kurz.');
}
function addPlayer(room, name) {
  const token = hex(32), id = hex(8);
  room.players.push({ id, name, credential: hash(token), total: 0 });
  return { token, id };
}
function player(req, room) {
  const val = (req.headers.cookie || '').split(';').map(x => x.trim())
    .find(x => x.startsWith('fp_' + room.code + '='))?.split('=')[1];
  return val && tokenPattern.test(val) ? room.players.find(p => p.credential === hash(val)) : null;
}
function cookie(res, code, token) {
  res.setHeader('Set-Cookie', 'fp_' + code + '=' + token + '; Path=/api/rooms/' + code +
    '; HttpOnly; SameSite=Lax; Max-Age=' + (token ? ttl / 1000 : 0) + (secure ? '; Secure' : ''));
}
async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) problem(415, 'JSON erwartet.');
  if (Number(req.headers['content-length'] || 0) > 4096) problem(413, 'Eingabe zu lang.');
  const data = await new Promise((ok, fail) => {
    const chunks = []; let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size <= 4096) chunks.push(chunk);
      else fail(Object.assign(new Error('Eingabe zu lang.'), { status: 413 }));
    });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', fail);
    req.on('aborted', () => fail(Object.assign(new Error('Anfrage abgebrochen.'), { status: 400 })));
  });
  let value;
  try { value = JSON.parse(data); } catch { problem(400, 'Ungültige Eingabe.'); }
  if (!value || Array.isArray(value) || typeof value !== 'object') problem(400, 'Ungültige Eingabe.');
  return value;
}
function json(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
const files = new Map(Object.entries({
  '/': ['index.html','text/html'], '/style.css': ['style.css','text/css'],
  '/app.js': ['app.js','text/javascript'], '/sw.js': ['sw.js','text/javascript'],
  '/manifest.webmanifest': ['manifest.webmanifest','application/manifest+json'],
  '/privacy.html': ['privacy.html','text/html'],
  '/icons/icon.svg': ['icons/icon.svg','image/svg+xml'],
  '/icons/icon-192.png': ['icons/icon-192.png','image/png'],
  '/icons/icon-512.png': ['icons/icon-512.png','image/png'],
  '/icons/maskable-512.png': ['icons/maskable-512.png','image/png']
}).map(([url,[path,mime]]) => [url,[readFileSync(new URL('../public/' + path, import.meta.url)),mime]]));

function transact(work) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = work(); db.exec('COMMIT'); return result; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (req, res) => {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'");
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  try {
    const { pathname } = new URL(req.url, origin);
    if ((req.method === 'GET' || req.method === 'HEAD') && files.has(pathname)) {
      const [data,mime] = files.get(pathname);
      res.writeHead(200, { 'Content-Type': mime + (mime.startsWith('image/') ? '' : '; charset=utf-8'),
        'Cache-Control': 'no-cache', 'Content-Length': data.length });
      return res.end(req.method === 'HEAD' ? undefined : data);
    }
    const match = api.exec(pathname);
    const create = pathname === '/api/rooms';
    if (!match && !create) return json(res, 404, { error: 'Nicht gefunden.' });
    if (req.method !== 'GET' && req.method !== 'POST') problem(405, 'Methode nicht erlaubt.');
    let input = {};
    if (req.method === 'POST') {
      if (req.headers.origin !== origin.origin && (secure || req.headers.origin !== undefined)) problem(403, 'Diese Anfrage darf nur von der Spielseite kommen.');
      limit(req, 'write', 180);
      if (create || match?.[2] === 'join') limit(req, 'entry', 40);
      input = await body(req);
    }
    const now = Date.now();
    const result = transact(() => {
      if (create && req.method === 'POST') {
        if (count.get().n >= 10000) problem(503, 'Gerade können keine neuen Räume angelegt werden.');
        const room = { code: hex(8), title: clean(input.title, 40), players: [], custom: [], round: null };
        const who = addPlayer(room, clean(input.name, 24));
        room.host = who.id;
        insert.run(room.code, now + ttl, JSON.stringify(room));
        return { status: 201, state: snapshot(room, who.id, now), cookie: [room.code, who.token] };
      }
      if (!match || !codePattern.test(match[1])) problem(405, 'Methode nicht erlaubt.');
      const [, code, action] = match;
      const row = get.get(code, now);
      if (!row) problem(404, 'Raum nicht gefunden oder abgelaufen.');
      const room = JSON.parse(row.data);
      let me = player(req, room), newCookie, dirty = false;
      if (!me && req.method === 'POST' && action === 'join') {
        if (room.round) problem(409, 'Das Spiel läuft bereits. Der Beitritt ist vor Runde 1 möglich.');
        if (room.players.length >= 12) problem(409, 'Der Raum ist voll (max. 12 Personen).');
        const name = clean(input.name, 24);
        if (room.players.some(p => p.name.toLocaleLowerCase('de') === name.toLocaleLowerCase('de'))) problem(409, 'Dieser Name ist im Raum schon vergeben.');
        const who = addPlayer(room, name);
        me = room.players.at(-1);
        newCookie = [code, who.token];
        dirty = true;
      }
      if (!me) problem(401, 'Tritt dem Raum zuerst mit deinem Namen bei.');
      const r = room.round;
      if (r?.phase === 'playing' && r.end !== null && now >= r.end) {
        reveal(room);
        save.run(JSON.stringify(room), code);
        if (req.method === 'POST' && ['submit','reveal'].includes(action)) {
          return { status: 409, state: { error: 'Die Runde ist gerade abgelaufen. Der Spielstand wurde aktualisiert.' } };
        }
      }
      if (req.method === 'GET') {
        if (action) problem(405, 'Methode nicht erlaubt.');
      } else if (action !== 'join') {
        if (['start','reveal','question','close'].includes(action) && me.id !== room.host) problem(403, 'Das kann nur der Host.');
        if (action === 'start') {
          if (r?.phase === 'playing' || input.round !== (r?.n ?? 0)) problem(409, 'Diese Runde kann nicht gestartet werden.');
          start(room, input, now);
        } else if (action === 'submit') {
          if (r?.phase !== 'playing' || input.round !== r.n) problem(409, 'Diese Runde ist vorbei.');
          if (typeof input.path !== 'string' || input.path.length !== r.depth || /[^LR]/.test(input.path)) problem(400, 'Der Pfad ist nicht vollständig.');
          if (r.answers[me.id] && r.answers[me.id] !== input.path) problem(409, 'Dein Pfad ist bereits eingeloggt.');
          r.answers[me.id] = input.path;
          if (room.players.every(p => r.answers[p.id])) reveal(room);
        } else if (action === 'reveal') {
          if (r?.phase !== 'playing' || input.round !== r.n) problem(409, 'Diese Runde ist vorbei.');
          if (!r.answers[r.focus]) problem(409, 'Die Person im Fokus muss zuerst fertig sein.');
          reveal(room);
        } else if (action === 'question') {
          if (r?.phase === 'playing') problem(409, 'Erst zwischen den Runden möglich.');
          if (room.custom.length >= 30) problem(409, 'Maximal 30 eigene Fragen pro Raum.');
          const card = { question: clean(input.question,100), optionA: clean(input.optionA,50), optionB: clean(input.optionB,50) };
          if (card.optionA.toLocaleLowerCase('de') === card.optionB.toLocaleLowerCase('de')) problem(400, 'Die beiden Antworten müssen sich unterscheiden.');
          room.custom.push(card);
        } else if (action === 'close') {
          db.prepare('DELETE FROM rooms WHERE code=?').run(code);
          return { status: 200, state: { closed: true }, cookie: [code, ''] };
        } else problem(405, 'Methode nicht erlaubt.');
        dirty = true;
      }
      if (dirty) save.run(JSON.stringify(room), code);
      return { status: 200, state: snapshot(room, me.id, now), cookie: newCookie };
    });
    if (result.cookie) cookie(res, ...result.cookie);
    json(res, result.status, result.state);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : 'Serverfehler. Bitte versuche es noch einmal.' });
  }
});
server.listen(port, host, () => console.log('Friends Pyramid: ' + host + ':' + server.address().port));
