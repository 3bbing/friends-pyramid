import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 3000);
const server = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  response.end('<!doctype html><html lang="de"><title>Friends Pyramid</title><body><h1>Friends Pyramid</h1></body></html>');
});
server.listen(port, '0.0.0.0', () => {
  console.log(`Friends Pyramid läuft auf Port ${port}`);
});
