import { afterEach, beforeEach, expect, test } from 'vitest';
import { createServer, type Server } from 'node:http';
import WebSocket from 'ws';
import type Database from 'better-sqlite3';
import { openDb, createGame, addPlayer, addCards, setHost, setAnswer } from '../src/db';
import { generateToken, hashToken } from '../src/identity';
import { attachWebSocket } from '../src/ws';

let db: Database.Database;
let server: Server;
let sockets: WebSocket[];
let port: number;
beforeEach(async () => {
  db = openDb(':memory:');
  server = createServer();
  attachWebSocket(server, db);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as { port: number }).port;
  sockets = [];
});
afterEach(async () => {
  for (const socket of sockets) socket.terminate();
  await new Promise<void>(resolve => server.close(() => resolve()));
  db.close();
});
function connect(hello: unknown): Promise<{ socket: WebSocket; message: any }> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(socket);
    socket.on('error', reject);
    socket.on('open', () => socket.send(JSON.stringify(hello)));
    socket.once('message', data => resolve({ socket, message: JSON.parse(data.toString()) }));
  });
}
function fixture() {
  const game = createGame(db, { pool: 'standard', depth: 1, timerSeconds: 0 });
  const [card] = addCards(db, game.id, [{ question: 'Wohin?', optionA: 'A', optionB: 'B' }]);
  const token = generateToken();
  const player = addPlayer(db, { gameId: game.id, name: 'Anna', tokenHash: hashToken(token) });
  setHost(db, game.id, player.id);
  return { game, card, token, player };
}

test('gültiges Token bekommt sofort den vollständigen Stand auf mehreren Geräten', async () => {
  const { game, token, player } = fixture();
  const first = await connect({ type: 'hello', gameId: game.id, token });
  const second = await connect({ type: 'hello', gameId: game.id, token });
  expect(first.message.type).toBe('state');
  expect(first.message.selfId).toBe(player.id);
  expect(second.message.state).toEqual(first.message.state);
  expect(first.message.state.players).toHaveLength(1);
  expect(JSON.stringify(first.message)).not.toContain(token);
});

test('Wiederverbinden während ROUND_REVEAL zeigt die aufgedeckten Antworten', async () => {
  const { game, token, player, card } = fixture();
  db.prepare("UPDATE games SET phase = 'ROUND_REVEAL' WHERE id = ?").run(game.id);
  setAnswer(db, { gameId: game.id, cardId: card.id, playerId: player.id, choice: 'B' });
  const first = await connect({ type: 'hello', gameId: game.id, token });
  const reconnected = await connect({ type: 'hello', gameId: game.id, token });
  expect(reconnected.message.state).toEqual(first.message.state);
  expect(reconnected.message.state.phase).toBe('ROUND_REVEAL');
  expect(reconnected.message.state.answers).toEqual([{ cardId: card.id, playerId: player.id, choice: 'B' }]);
});

test('ohne gültiges Token wird die Verbindung ohne Grund geschlossen', async () => {
  const { game } = fixture();
  const close = (token: string) => new Promise<{ code: number; reason: string }>((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(socket);
    socket.on('error', reject);
    socket.on('open', () => socket.send(JSON.stringify({ type: 'hello', gameId: game.id, token })));
    socket.on('close', (code, reason) => resolve({ code, reason: reason.toString() }));
  });
  expect(await close('falsch')).toEqual(await close('anders-falsch'));
  expect(await close('falsch')).toEqual({ code: 1008, reason: '' });
});
