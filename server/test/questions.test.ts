import { afterEach, expect, test } from 'vitest';
import { mkdtempSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db';
import { createHttpServer } from '../src/http';
import { loadPools, drawCards, NotEnoughQuestionsError } from '../src/questions';

const realDirectory = new URL('../../questions/', import.meta.url).pathname;
test('jede vorhandene JSON-Datei lädt mit den drei geforderten Feldern', () => {
  const pools = loadPools(realDirectory);
  const files = readdirSync(realDirectory).filter(file => file.endsWith('.json'));
  expect(pools.size).toBe(files.length);
  expect([...pools.keys()]).toEqual(expect.arrayContaining(['couples', 'spicy', 'standard', 'university']));
  for (const questions of pools.values()) {
    expect(questions.length).toBeGreaterThan(0);
    for (const question of questions) expect(question).toEqual({
      question: expect.any(String), optionA: expect.any(String), optionB: expect.any(String),
    });
  }
});

test('zu kurzer Pool wird beim Anlegen mit benanntem Fehler abgewiesen', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'friends-questions-'));
  writeFileSync(join(dir, 'tiny.json'), JSON.stringify([{ question: 'Frage', optionA: 'A', optionB: 'B' }]));
  const pools = loadPools(dir);
  const db = openDb(':memory:');
  const server = createHttpServer(db, { pools });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/games`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Host', pool: 'tiny', depth: 2, timerSeconds: 0 }),
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: 'NOT_ENOUGH_QUESTIONS' });
    expect(db.prepare('SELECT COUNT(*) AS count FROM games').get()).toEqual({ count: 0 });
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    db.close(); rmSync(dir, { recursive: true, force: true });
  }
});

test('gezogene Karten sind gemischt und ohne Wiederholung', () => {
  const questions = Array.from({ length: 10 }, (_, n) => ({ question: `${n}`, optionA: 'A', optionB: 'B' }));
  const drawn = drawCards(questions, 3, () => 0);
  expect(drawn).toHaveLength(6);
  expect(new Set(drawn.map(q => q.question)).size).toBe(6);
  expect(drawn.map(q => q.question)).not.toEqual(['0', '1', '2', '3', '4', '5']);
  expect(() => drawCards(questions, 5)).toThrow(NotEnoughQuestionsError);
});
