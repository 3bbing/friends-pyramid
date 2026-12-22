import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type Database from 'better-sqlite3';
import { addCards, addPlayer, createGame, loadGameState, setHost } from './db';
import { drawCards, loadPools, NotEnoughQuestionsError, type Pools } from './questions';
import { authenticate, generateToken, hashToken } from './identity';
import { projectState } from './ws';

const poolLabel = (id: string) => id.split('_').map(part => part[0].toUpperCase() + part.slice(1)).join(' & ');

export type HttpOptions = { onGameChange?: (gameId: string) => void; pools?: Pools; staticDir?: string };
const invalidIdentity = { error: 'Zugang ungültig' };
function send(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' });
  response.end(JSON.stringify(body));
}
async function readJson(request: IncomingMessage): Promise<any> {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 16_384) throw new Error('Anfrage zu groß');
  }
  return JSON.parse(body || '{}');
}
function validName(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 40;
}

export function createHttpServer(db: Database.Database, options: HttpOptions = {}) {
  const pools = options.pools ?? loadPools();
  return createServer(async (request, response) => {
    if (request.method === 'OPTIONS') {
      response.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' });
      response.end();
      return;
    }
    try {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname;
      if (request.method === 'GET' && path === '/api/pools') {
        send(response, 200, { pools: [...pools].map(([id, questions]) => ({ id, label: poolLabel(id), count: questions.length })) });
        return;
      }
      if (request.method === 'GET' && path === '/api/health') {
        send(response, 200, { ok: true });
        return;
      }
      if (request.method === 'POST' && path === '/api/games') {
        const body = await readJson(request);
        if (!validName(body.name) || typeof body.pool !== 'string' || !Number.isInteger(body.depth)
          || body.depth < 1 || body.depth > 12 || ![0, 60, 120, 180].includes(body.timerSeconds)) {
          send(response, 400, { error: 'Ungültige Spielangaben' });
          return;
        }
        const pool = pools.get(body.pool);
        if (!pool) { send(response, 400, { error: 'Fragenpool nicht gefunden' }); return; }
        let cards;
        try { cards = drawCards(pool, body.depth); }
        catch (error) {
          if (error instanceof NotEnoughQuestionsError) { send(response, 422, { code: error.code, error: error.message }); return; }
          throw error;
        }
        const result = db.transaction(() => {
          const game = createGame(db, { pool: body.pool, depth: body.depth, timerSeconds: body.timerSeconds });
          addCards(db, game.id, cards);
          const token = generateToken();
          const player = addPlayer(db, { gameId: game.id, name: body.name.trim(), tokenHash: hashToken(token) });
          setHost(db, game.id, player.id);
          return { gameId: game.id, playerId: player.id, token };
        })();
        send(response, 201, result);
        return;
      }
      const match = /^\/api\/games\/([0-9a-f-]{36})\/(join|auth)$/.exec(path);
      if (request.method === 'POST' && match) {
        const [, gameId, action] = match;
        const body = await readJson(request);
        if (action === 'join') {
          if (!validName(body.name)) {
            send(response, 400, { error: 'Bitte gib einen Namen ein' });
            return;
          }
          if (!loadGameState(db, gameId)) {
            send(response, 404, { error: 'Partie nicht gefunden' });
            return;
          }
          const token = generateToken();
          const player = addPlayer(db, { gameId, name: body.name.trim(), tokenHash: hashToken(token) });
          send(response, 201, { gameId, playerId: player.id, token });
          options.onGameChange?.(gameId);
          return;
        }
        if (typeof body.playerId !== 'string' || typeof body.token !== 'string'
          || !authenticate(db, { gameId, playerId: body.playerId, token: body.token })) {
          send(response, 401, invalidIdentity);
          return;
        }
        send(response, 200, { playerId: body.playerId, state: projectState(loadGameState(db, gameId)!) });
        return;
      }
      if (request.method === 'GET' && options.staticDir && !path.startsWith('/api/')) {
        const root = resolve(options.staticDir);
        const file = path === '/' || /^\/game\/[0-9a-f-]{36}$/.test(path) ? resolve(root, 'index.html') : resolve(root, '.' + path);
        if ((file === root || file.startsWith(root + sep)) && existsSync(file)) {
          const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'text/javascript'
            : file.endsWith('.css') ? 'text/css' : file.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
          response.writeHead(200, { 'content-type': type + '; charset=utf-8' });
          response.end(readFileSync(file));
          return;
        }
      }
      send(response, 404, { error: 'Nicht gefunden' });
    } catch {
      send(response, 400, { error: 'Ungültige Anfrage' });
    }
  });
}
