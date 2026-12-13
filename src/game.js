import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';

const files = { basic: 'questions', university: 'university', couples: 'couples', spicy: 'spicy' };
export const catalog = Object.fromEntries(Object.entries(files).map(([id, name]) =>
  [id, JSON.parse(readFileSync(new URL('../questions/' + name + '.json', import.meta.url), 'utf8'))]));
export const timers = [0, 30, 60, 90, 120];
export const depths = [2, 3, 4, 5, 6];
export const ttl = 7 * 86400_000;
export function problem(status, message) { throw Object.assign(new Error(message), { status }); }
export function clean(value, max) {
  if (typeof value !== 'string') problem(400, 'Bitte fülle alle Felder aus.');
  const result = value.trim().replace(/\s+/gu, ' ');
  if (!result || [...result].length > max || /[\p{Cc}\p{Cf}]/u.test(result)) problem(400, 'Bitte prüfe Länge und Inhalt der Eingabe.');
  return result;
}

export function start(room, input, now) {
  const { depth, timer, pools } = input;
  if (room.players.length < 2) problem(409, 'Ihr braucht mindestens zwei Personen.');
  if (!depths.includes(depth) || !timers.includes(timer) ||
      !Array.isArray(pools) || pools.length > Object.keys(catalog).length ||
      !pools.every(p => typeof p === 'string' && Object.hasOwn(catalog, p)) ||
      new Set(pools).size !== pools.length) problem(400, 'Bitte prüfe die Rundeneinstellungen.');
  const cards = [...pools.flatMap(p => catalog[p]), ...room.custom];
  const count = depth * (depth + 1) / 2;
  if (cards.length < count) problem(400, 'Für diese Tiefe fehlen Fragen. Wähle mehr Kartenstapel oder weniger Ebenen.');
  for (let i = 0; i < count; i++) {
    const j = randomInt(i, cards.length);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  const n = (room.round?.n ?? 0) + 1;
  room.round = { n, depth, timer, pools, cards: cards.slice(0, count),
    focus: room.players[(n - 1) % room.players.length].id,
    end: timer ? now + timer * 1000 : null, answers: {}, phase: 'playing', result: null };
}

export function pathTrace(path, depth) {
  let col = 0;
  return Array.from({ length: depth }, (_, row) => {
    const idx = row * (row + 1) / 2 + col;
    if (path[row] === 'R') col++;
    return idx;
  });
}

export function reveal(room) {
  const r = room.round;
  if (!r || r.phase !== 'playing') return false;
  const truth = r.answers[r.focus] ?? null;
  r.result = {
    truth,
    leaf: truth ? [...truth].filter(c => c === 'R').length : null,
    guesses: room.players.filter(p => p.id !== r.focus).map(p => {
      const path = r.answers[p.id] ?? null;
      const matches = truth && path ? [...truth].filter((c, i) => c === path[i]).length : null;
      const exact = truth !== null && path === truth;
      const points = matches === null ? 0 : matches + (exact ? r.depth : 0);
      p.total += points;
      return { id: p.id, submitted: path !== null, matches, exact, points };
    })
  };
  r.phase = 'revealed';
  return true;
}

export function snapshot(room, id, now) {
  const r = room.round;
  return {
    code: room.code, title: room.title, you: id, isHost: id === room.host, now,
    players: room.players.map(({ id, name, total }) => ({ id, name, total, ready: Boolean(r?.answers[id]) })),
    customCount: room.custom.length,
    round: r && { n: r.n, depth: r.depth, timer: r.timer, pools: r.pools, cards: r.cards,
      focus: r.focus, end: r.end, phase: r.phase, own: r.answers[id] ?? null, result: r.result }
  };
}
