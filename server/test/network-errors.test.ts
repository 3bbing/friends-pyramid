import { afterEach, expect, test } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const children: ChildProcess[] = [];
afterEach(() => { for (const child of children) child.kill(); children.length = 0; });

async function childServer(): Promise<number> {
  const file = fileURLToPath(new URL('./fixtures/network-server.ts', import.meta.url));
  const child = spawn(process.execPath, ['--import', 'tsx', file], { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  return await new Promise<number>((resolve, reject) => {
    let output = '';
    const timeout = setTimeout(() => reject(new Error('Testserver startete nicht')), 5_000);
    child.stdout!.on('data', chunk => {
      output += chunk.toString();
      const match = /^(\d+)\n/.exec(output);
      if (match) { clearTimeout(timeout); resolve(Number(match[1])); }
    });
    child.on('exit', code => { clearTimeout(timeout); reject(new Error(`Testserver beendet: ${code}`)); });
  });
}

test('ungültiger HTTP-Pfad beendet den Server nicht', async () => {
  const port = await childServer();
  await new Promise<void>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: '//[' }, response => {
      expect(response.statusCode).toBe(400);
      response.resume(); response.on('end', resolve);
    });
    req.on('error', reject);
    req.end();
  });
  const response = await fetch(`http://127.0.0.1:${port}/api/health`);
  expect(response.status).toBe(200);
});

test('ungültiger WebSocket-Frame beendet den Server nicht', async () => {
  const port = await childServer();
  await new Promise<void>((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    socket.on('error', () => resolve());
    socket.on('open', () => socket.send('test', { mask: false }));
    socket.on('close', () => resolve());
    setTimeout(() => { socket.terminate(); reject(new Error('Socket blieb offen')); }, 1_000).unref();
  });
  const response = await fetch(`http://127.0.0.1:${port}/api/health`);
  expect(response.status).toBe(200);
});
