import { test, expect } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db';
import { createHttpServer } from '../src/http';

test('Server liefert gebauten Client und Spiel-Link im LAN aus', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'friends-client-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html lang="de"><title>Friends Pyramid</title></html>');
  writeFileSync(join(dir, 'assets', 'app.js'), 'console.log("bereit")');
  const db = openDb(':memory:');
  const server = createHttpServer(db, { staticDir: dir });
  await new Promise<void>(resolve => server.listen(0, '0.0.0.0', resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    expect(await (await fetch(base)).text()).toContain('Friends Pyramid');
    expect(await (await fetch(`${base}/game/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`)).text()).toContain('Friends Pyramid');
    const asset = await fetch(`${base}/assets/app.js`);
    expect(asset.headers.get('content-type')).toContain('javascript');
    expect(await asset.text()).toContain('bereit');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    db.close(); rmSync(dir, { recursive: true, force: true });
  }
});
