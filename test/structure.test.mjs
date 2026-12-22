import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('beide Arbeitsbereiche und der gemeinsame Testbefehl sind eingerichtet', async () => {
  const { default: root } = await import('../package.json', { with: { type: 'json' } });
  assert.deepEqual(root.workspaces, ['app', 'server']);
  assert.match(root.scripts.test, /workspaces/);
  assert.ok(existsSync('app/src/App.tsx'));
  assert.ok(existsSync('server/src/index.ts'));
});

test('Android-Debug-Build erlaubt LAN-HTTP im tatsächlichen Debug-Manifest', () => {
  const manifest = readFileSync('app/android/app/src/debug/AndroidManifest.xml', 'utf8');
  assert.match(manifest, /android:usesCleartextTraffic="true"/);
});
