import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db';
import { createHttpServer } from './http';
import { attachWebSocket } from './ws';
import { GameEngine } from './game';

const databasePath = resolve(process.env.DB_PATH || './data/games.sqlite');
mkdirSync(dirname(databasePath), { recursive: true });
const db = openDb(databasePath);
let broadcast = (_gameId: string) => {};
const engine = new GameEngine(db, gameId => broadcast(gameId));
const staticDir = fileURLToPath(new URL('../../app/dist/', import.meta.url));
const server = createHttpServer(db, { staticDir, onGameChange: gameId => broadcast(gameId) });
const bridge = attachWebSocket(server, db,
  (gameId, playerId, intent) => engine.handleIntent(gameId, playerId, intent),
  (gameId, playerId, online) => engine.hostDisconnected(gameId, playerId, online),
  (gameId, online) => engine.reconcileHost(gameId, online));
broadcast = bridge.broadcast;
engine.resumeTimers();
const port = Number(process.env.PORT ?? 3000);
server.listen(port, '0.0.0.0', () => {
  console.log(`Friends Pyramid läuft auf 0.0.0.0:${port}`);
});
