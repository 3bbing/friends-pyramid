import { afterEach, expect, test } from 'vitest';
import type Database from 'better-sqlite3';
import { openDb, createGame, addPlayer, addCards, setAnswer, loadGameState } from '../src/db';

let db: Database.Database;
afterEach(() => db?.close());

test('Antwort eines Spielers wird bei erneutem Speichern ersetzt', () => {
  db = openDb(':memory:');
  const game = createGame(db, { pool: 'standard', depth: 1, timerSeconds: 0 });
  const [card] = addCards(db, game.id, [{ question: 'Wohin?', optionA: 'A', optionB: 'B' }]);
  const anna = addPlayer(db, { gameId: game.id, name: 'Anna', tokenHash: 'a'.repeat(64) });
  const ben = addPlayer(db, { gameId: game.id, name: 'Ben', tokenHash: 'b'.repeat(64) });
  setAnswer(db, { gameId: game.id, cardId: card.id, playerId: anna.id, choice: 'A' });
  setAnswer(db, { gameId: game.id, cardId: card.id, playerId: anna.id, choice: 'B' });
  setAnswer(db, { gameId: game.id, cardId: card.id, playerId: ben.id, choice: 'A' });
  const state = loadGameState(db, game.id);
  expect(state?.answers).toEqual(expect.arrayContaining([
    { cardId: card.id, playerId: anna.id, choice: 'B' },
    { cardId: card.id, playerId: ben.id, choice: 'A' },
  ]));
  expect(state?.answers).toHaveLength(2);
  expect(db.pragma('journal_mode', { simple: true })).toBe('memory');
});
