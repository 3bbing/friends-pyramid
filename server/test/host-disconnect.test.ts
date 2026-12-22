import { expect, test } from 'vitest';
import { createServer } from 'node:http';
import WebSocket from 'ws';
import { openDb, createGame, addPlayer, addCards, setHost } from '../src/db';
import { generateToken, hashToken } from '../src/identity';
import { attachWebSocket } from '../src/ws';
import { GameEngine } from '../src/game';

test('bei Verbindungsverlust des Gastgebers übernimmt ein anderer Spieler', async () => {
  const db = openDb(':memory:');
  const gameId = createGame(db, { pool: 'standard', depth: 1, timerSeconds: 0 }).id;
  addCards(db, gameId, [{ question: 'Frage', optionA: 'A', optionB: 'B' }]);
  const hostToken = generateToken();
  const guestToken = generateToken();
  const host = addPlayer(db, { gameId, name: 'Host', tokenHash: hashToken(hostToken) });
  const guest = addPlayer(db, { gameId, name: 'Gast', tokenHash: hashToken(guestToken) });
  setHost(db, gameId, host.id);
  const server = createServer();
  let broadcast = (_id: string) => {};
  const engine = new GameEngine(db, id => broadcast(id));
  const bridge = attachWebSocket(server, db, (id, player, intent) => engine.handleIntent(id, player, intent),
    (id, player, online) => engine.hostDisconnected(id, player, online), undefined, { hostGraceMs: 20 });
  broadcast = bridge.broadcast;
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const connect = (token: string) => new Promise<WebSocket>((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    socket.on('error', reject);
    socket.on('open', () => socket.send(JSON.stringify({ type: 'hello', gameId, token })));
    socket.once('message', () => resolve(socket));
  });
  const hostSocket = await connect(hostToken);
  const guestSocket = await connect(guestToken);
  const next = new Promise<any>(resolve => guestSocket.once('message', raw => resolve(JSON.parse(raw.toString()))));
  hostSocket.close();
  const message = await next;
  expect(message.state.hostPlayerId).toBe(guest.id);
  const guestClosed = new Promise<void>(resolve => guestSocket.once('close', () => resolve()));
  guestSocket.close();
  await guestClosed;
  await new Promise<void>(resolve => bridge.wss.close(() => resolve()));
  engine.dispose();
  await new Promise<void>(resolve => server.close(() => resolve()));
  db.close();
});

test('ein verbundener Gast übernimmt vor einem älteren Gast ohne Verbindung', async () => {
  const db = openDb(':memory:');
  const gameId = createGame(db, { pool: 'standard', depth: 1, timerSeconds: 0 }).id;
  const host = addPlayer(db, { gameId, name: 'Host', tokenHash: hashToken(generateToken()) });
  const offline = addPlayer(db, { gameId, name: 'Offline', tokenHash: hashToken(generateToken()) });
  const online = addPlayer(db, { gameId, name: 'Online', tokenHash: hashToken(generateToken()) });
  db.prepare('UPDATE players SET joined_at = ? WHERE id = ?').run(1, host.id);
  db.prepare('UPDATE players SET joined_at = ? WHERE id = ?').run(2, offline.id);
  db.prepare('UPDATE players SET joined_at = ? WHERE id = ?').run(3, online.id);
  setHost(db, gameId, host.id);
  const engine = new GameEngine(db, () => {});
  engine.hostDisconnected(gameId, host.id, new Set([online.id]));
  expect(db.prepare('SELECT host_player_id AS id FROM games WHERE id = ?').get(gameId)).toEqual({ id: online.id });
  expect(offline.id).not.toBe(online.id);
  engine.dispose(); db.close();
});

test('nach vollständigem Verbindungsverlust übernimmt ein wiederkehrender Gast', async () => {
  const db = openDb(':memory:');
  const gameId = createGame(db, { pool: 'standard', depth: 1, timerSeconds: 0 }).id;
  const host = addPlayer(db, { gameId, name: 'Host', tokenHash: hashToken(generateToken()) });
  const guest = addPlayer(db, { gameId, name: 'Gast', tokenHash: hashToken(generateToken()) });
  setHost(db, gameId, host.id);
  const engine = new GameEngine(db, () => {});
  engine.hostDisconnected(gameId, host.id, new Set());
  engine.reconcileHost(gameId, new Set([guest.id]));
  expect(db.prepare('SELECT host_player_id AS id FROM games WHERE id = ?').get(gameId)).toEqual({ id: guest.id });
  engine.dispose(); db.close();
});

test('nach Trennung aller Sockets kann ein Gast per WebSocket die Gastgeberrolle übernehmen', async () => {
  const db = openDb(':memory:');
  const gameId = createGame(db, { pool: 'standard', depth: 1, timerSeconds: 0 }).id;
  const hostToken = generateToken();
  const guestToken = generateToken();
  const host = addPlayer(db, { gameId, name: 'Host', tokenHash: hashToken(hostToken) });
  const guest = addPlayer(db, { gameId, name: 'Gast', tokenHash: hashToken(guestToken) });
  setHost(db, gameId, host.id);
  const server = createServer();
  let broadcast = (_id: string) => {};
  const engine = new GameEngine(db, id => broadcast(id));
  const bridge = attachWebSocket(server, db, undefined,
    (id, player, online) => engine.hostDisconnected(id, player, online),
    (id, online) => engine.reconcileHost(id, online), { hostGraceMs: 20 });
  broadcast = bridge.broadcast;
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  async function connect(token: string): Promise<WebSocket> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      socket.on('error', reject);
      socket.on('open', () => socket.send(JSON.stringify({ type: 'hello', gameId, token })));
      socket.once('message', () => resolve());
    });
    return socket;
  }
  const first = await connect(hostToken);
  first.close();
  await new Promise<void>(resolve => first.once('close', resolve));
  const returned = await connect(guestToken);
  const update = await new Promise<any>(resolve => returned.once('message', raw => resolve(JSON.parse(raw.toString()))));
  expect(update.state.hostPlayerId).toBe(guest.id);
  returned.close();
  await new Promise<void>(resolve => returned.once('close', resolve));
  await new Promise<void>(resolve => bridge.wss.close(() => resolve()));
  engine.dispose(); await new Promise<void>(resolve => server.close(() => resolve())); db.close();
});

test('Heartbeat entfernt eine stumm gewordene Gastgeberverbindung', async () => {
  const db = openDb(':memory:');
  const gameId = createGame(db, { pool: 'standard', depth: 1, timerSeconds: 0 }).id;
  const hostToken = generateToken();
  const guestToken = generateToken();
  const host = addPlayer(db, { gameId, name: 'Host', tokenHash: hashToken(hostToken) });
  const guest = addPlayer(db, { gameId, name: 'Gast', tokenHash: hashToken(guestToken) });
  setHost(db, gameId, host.id);
  const server = createServer();
  let broadcast = (_id: string) => {};
  const engine = new GameEngine(db, id => broadcast(id));
  const bridge = attachWebSocket(server, db, undefined,
    (id, player, online) => engine.hostDisconnected(id, player, online),
    undefined, { heartbeatIntervalMs: 20, hostGraceMs: 20 });
  broadcast = bridge.broadcast;
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  async function connect(token: string): Promise<WebSocket> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      socket.on('error', reject);
      socket.on('open', () => socket.send(JSON.stringify({ type: 'hello', gameId, token })));
      socket.once('message', () => resolve());
    });
    return socket;
  }
  const hostSocket = await connect(hostToken);
  const guestSocket = await connect(guestToken);
  const update = new Promise<any>(resolve => guestSocket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    if (message.type === 'state' && message.state.hostPlayerId === guest.id) resolve(message);
  }));
  (hostSocket as any)._socket.pause();
  expect((await update).state.hostPlayerId).toBe(guest.id);
  hostSocket.terminate(); guestSocket.close();
  await new Promise<void>(resolve => guestSocket.once('close', resolve));
  await new Promise<void>(resolve => bridge.wss.close(() => resolve()));
  engine.dispose(); await new Promise<void>(resolve => server.close(() => resolve())); db.close();
});

test('kurze Gastgeber-Unterbrechung übergibt die Rolle nicht', async () => {
  const db = openDb(':memory:');
  const gameId = createGame(db, { pool: 'standard', depth: 1, timerSeconds: 0 }).id;
  const hostToken = generateToken();
  const guestToken = generateToken();
  const host = addPlayer(db, { gameId, name: 'Host', tokenHash: hashToken(hostToken) });
  addPlayer(db, { gameId, name: 'Gast', tokenHash: hashToken(guestToken) });
  setHost(db, gameId, host.id);
  const server = createServer();
  const engine = new GameEngine(db, () => {});
  const bridge = attachWebSocket(server, db, undefined,
    (id, player, online) => engine.hostDisconnected(id, player, online),
    (id, online) => engine.reconcileHost(id, online), { hostGraceMs: 80 });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  async function connect(token: string): Promise<WebSocket> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      socket.on('error', reject);
      socket.on('open', () => socket.send(JSON.stringify({ type: 'hello', gameId, token })));
      socket.once('message', () => resolve());
    });
    return socket;
  }
  const first = await connect(hostToken);
  const guest = await connect(guestToken);
  first.close();
  await new Promise<void>(resolve => first.once('close', resolve));
  const returned = await connect(hostToken);
  await new Promise(resolve => setTimeout(resolve, 120));
  expect(db.prepare('SELECT host_player_id AS id FROM games WHERE id = ?').get(gameId)).toEqual({ id: host.id });
  returned.terminate(); guest.terminate();
  await new Promise<void>(resolve => bridge.wss.close(() => resolve()));
  engine.dispose(); await new Promise<void>(resolve => server.close(() => resolve())); db.close();
});
