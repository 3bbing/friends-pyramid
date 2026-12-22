import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type Database from 'better-sqlite3';
import { openDb, createGame, addPlayer, addCards, setHost, loadGameState } from '../src/db';
import { GameEngine } from '../src/game';

let db: Database.Database;
let engine: GameEngine;
let gameId: string;
let cardIds: string[];
let hostId: string;
let guestId: string;
const state = () => loadGameState(db, gameId)!;
beforeEach(() => {
  db = openDb(':memory:');
  gameId = createGame(db, { pool: 'standard', depth: 2, timerSeconds: 0 }).id;
  cardIds = addCards(db, gameId, [1, 2, 3].map(n => ({ question: `Frage ${n}`, optionA: 'A', optionB: 'B' }))).map(c => c.id);
  hostId = addPlayer(db, { gameId, name: 'Host', tokenHash: 'a'.repeat(64) }).id;
  guestId = addPlayer(db, { gameId, name: 'Gast', tokenHash: 'b'.repeat(64) }).id;
  setHost(db, gameId, hostId);
  engine = new GameEngine(db, () => {});
});
afterEach(() => { engine.dispose(); db.close(); vi.useRealTimers(); });

test('zwei gleichzeitige Antworten zählen beide und decken sofort auf', async () => {
  engine.handleIntent(gameId, hostId, { action: 'start' });
  await Promise.all([
    Promise.resolve().then(() => engine.handleIntent(gameId, hostId, { action: 'answer', cardId: cardIds[0], choice: 'A' })),
    Promise.resolve().then(() => engine.handleIntent(gameId, guestId, { action: 'answer', cardId: cardIds[0], choice: 'B' })),
  ]);
  expect(state().phase).toBe('ROUND_REVEAL');
  expect(state().answers).toEqual(expect.arrayContaining([
    { cardId: cardIds[0], playerId: hostId, choice: 'A' },
    { cardId: cardIds[0], playerId: guestId, choice: 'B' },
  ]));
  expect(state().answers).toHaveLength(2);
});

test('Antworten in falscher Phase oder für eine andere Karte werden abgewiesen', () => {
  expect(() => engine.handleIntent(gameId, hostId, { action: 'answer', cardId: cardIds[0], choice: 'A' })).toThrow();
  engine.handleIntent(gameId, hostId, { action: 'start' });
  expect(() => engine.handleIntent(gameId, hostId, { action: 'answer', cardId: cardIds[1], choice: 'A' })).toThrow();
  engine.handleIntent(gameId, hostId, { action: 'answer', cardId: cardIds[0], choice: 'A' });
  engine.handleIntent(gameId, guestId, { action: 'answer', cardId: cardIds[0], choice: 'B' });
  expect(() => engine.handleIntent(gameId, hostId, { action: 'answer', cardId: cardIds[0], choice: 'B' })).toThrow();
});

test('nur der Gastgeber kann starten, aufdecken und die nächste Karte starten', () => {
  expect(() => engine.handleIntent(gameId, guestId, { action: 'start' })).toThrow();
  engine.handleIntent(gameId, hostId, { action: 'start' });
  expect(() => engine.handleIntent(gameId, guestId, { action: 'force_reveal' })).toThrow();
  engine.handleIntent(gameId, hostId, { action: 'force_reveal' });
  expect(() => engine.handleIntent(gameId, guestId, { action: 'next_round' })).toThrow();
  engine.handleIntent(gameId, hostId, { action: 'next_round' });
  expect(state().phase).toBe('ROUND_ACTIVE');
  expect(state().roundIndex).toBe(1);
});

test('Timer deckt auch ohne Gastgeberverbindung selbst auf', () => {
  vi.useFakeTimers();
  db.prepare('UPDATE games SET timer_seconds = 60 WHERE id = ?').run(gameId);
  engine.handleIntent(gameId, hostId, { action: 'start' });
  engine.hostDisconnected(gameId, hostId, new Set([guestId]));
  vi.advanceTimersByTime(60_000);
  expect(state().phase).toBe('ROUND_REVEAL');
});

test('ohne Timer übernimmt ein anderer Spieler, wenn der Gastgeber weg ist', () => {
  engine.hostDisconnected(gameId, hostId, new Set([guestId]));
  expect(state().hostPlayerId).toBe(guestId);
  engine.handleIntent(gameId, guestId, { action: 'start' });
  expect(state().phase).toBe('ROUND_ACTIVE');
});
