import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Server } from 'node:http';
import { openDb } from '../src/db';
import { createHttpServer } from '../src/http';
import Database from 'better-sqlite3';

let db: Database.Database;
let server: Server;
let base: string;
beforeEach(async () => {
  db = openDb(':memory:');
  server = createHttpServer(db);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  db.close();
});
const post = async (path: string, body: unknown) => {
  const response = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
};

test('Anlegen und Beitreten liefern eindeutige Token; dasselbe Token erkennt den Spieler wieder', async () => {
  const created = await post('/api/games', { name: 'Gastgeber', pool: 'standard', depth: 1, timerSeconds: 0 });
  expect(created.status).toBe(201);
  expect(created.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const joined = await post(`/api/games/${created.body.gameId}/join`, { name: 'Anna' });
  expect(joined.status).toBe(201);
  expect(joined.body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(joined.body.token).not.toBe(created.body.token);
  const auth = await post(`/api/games/${created.body.gameId}/auth`, { playerId: joined.body.playerId, token: joined.body.token });
  expect(auth.status).toBe(200);
  expect(auth.body.state.players.map((p: { id: string }) => p.id)).toContain(joined.body.playerId);
  expect(JSON.stringify(auth.body)).not.toContain(joined.body.token);
  expect(JSON.stringify(auth.body)).not.toContain('tokenHash');
});

test('Falsches Token und unbekannter Spieler liefern dieselbe Antwort', async () => {
  const created = await post('/api/games', { name: 'Gastgeber', pool: 'standard', depth: 1, timerSeconds: 0 });
  const wrong = await post(`/api/games/${created.body.gameId}/auth`, { playerId: created.body.playerId, token: 'falsch' });
  const missing = await post(`/api/games/${created.body.gameId}/auth`, { playerId: '00000000-0000-0000-0000-000000000000', token: created.body.token });
  expect(wrong).toEqual(missing);
  expect(wrong.status).toBe(401);
});

test('Zwei Partien sehen einander nicht', async () => {
  const one = await post('/api/games', { name: 'Eins', pool: 'standard', depth: 1, timerSeconds: 0 });
  const two = await post('/api/games', { name: 'Zwei', pool: 'standard', depth: 1, timerSeconds: 0 });
  await post(`/api/games/${one.body.gameId}/join`, { name: 'Anna' });
  const authOne = await post(`/api/games/${one.body.gameId}/auth`, { playerId: one.body.playerId, token: one.body.token });
  const authTwo = await post(`/api/games/${two.body.gameId}/auth`, { playerId: two.body.playerId, token: two.body.token });
  expect(authOne.body.state.players.map((p: { name: string }) => p.name)).toEqual(['Eins', 'Anna']);
  expect(authTwo.body.state.players.map((p: { name: string }) => p.name)).toEqual(['Zwei']);
  const cross = await post(`/api/games/${two.body.gameId}/auth`, { playerId: one.body.playerId, token: one.body.token });
  expect(cross.status).toBe(401);
});

test('HTTP-Wiederherstellung verrät vor dem Aufdecken keine Antworten oder späteren Fragen', async () => {
  const created = await post('/api/games', { name: 'Gastgeber', pool: 'standard', depth: 2, timerSeconds: 0 });
  const cards = db.prepare('SELECT id FROM cards WHERE game_id = ? ORDER BY position').all(created.body.gameId) as { id: string }[];
  db.prepare("UPDATE games SET phase = 'ROUND_ACTIVE' WHERE id = ?").run(created.body.gameId);
  db.prepare('INSERT INTO answers (game_id, card_id, player_id, choice) VALUES (?, ?, ?, ?)')
    .run(created.body.gameId, cards[0].id, created.body.playerId, 'A');
  const auth = await post(`/api/games/${created.body.gameId}/auth`, { playerId: created.body.playerId, token: created.body.token });
  expect(auth.body.state.answers).toEqual([]);
  expect(auth.body.state.cards[1].question).toBeUndefined();
  expect(auth.body.state.answeredPlayerIds).toEqual([created.body.playerId]);
});
