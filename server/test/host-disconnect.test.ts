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
    (id, player) => engine.hostDisconnected(id, player));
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
