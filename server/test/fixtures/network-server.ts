import { createHttpServer } from '../../src/http';
import { openDb } from '../../src/db';
import { attachWebSocket } from '../../src/ws';

const db = openDb(':memory:');
const server = createHttpServer(db, { pools: new Map() });
attachWebSocket(server, db);
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`${(server.address() as { port: number }).port}\n`);
});
