import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';

export type Choice = 'A' | 'B';
export type Phase = 'LOBBY_WAITING' | 'ROUND_ACTIVE' | 'ROUND_REVEAL' | 'GAME_FINISHED';
export type Question = { question: string; optionA: string; optionB: string };
export type Card = Question & { id: string; position: number };
export type Player = { id: string; name: string; joinedAt: number; lastSeen: number };
export type GameState = {
  id: string; pool: string; depth: number; timerSeconds: number; phase: Phase;
  roundIndex: number; hostPlayerId: string | null; revealAt: number | null;
  players: Player[]; cards: Card[]; answers: { cardId: string; playerId: string; choice: Choice }[];
};

type Db = Database.Database;

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  return db;
}

export function createGame(db: Db, input: { pool: string; depth: number; timerSeconds: number }) {
  const id = randomUUID();
  db.prepare('INSERT INTO games (id, pool, depth, timer_seconds, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, input.pool, input.depth, input.timerSeconds, Date.now());
  return { id };
}

export function addPlayer(db: Db, input: { gameId: string; name: string; tokenHash: string }) {
  const id = randomUUID();
  const now = Date.now();
  db.prepare('INSERT INTO players (id, game_id, name, token_hash, joined_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, input.gameId, input.name, input.tokenHash, now, now);
  return { id, name: input.name };
}

export function setHost(db: Db, gameId: string, playerId: string) {
  db.prepare('UPDATE games SET host_player_id = ? WHERE id = ?').run(playerId, gameId);
}

export function addCards(db: Db, gameId: string, questions: Question[]): Card[] {
  return db.transaction(() => questions.map((question, position) => {
    const card = { ...question, id: randomUUID(), position };
    db.prepare('INSERT INTO cards (id, game_id, position, question, option_a, option_b) VALUES (?, ?, ?, ?, ?, ?)')
      .run(card.id, gameId, position, card.question, card.optionA, card.optionB);
    return card;
  }))();
}

export function setAnswer(db: Db, input: { gameId: string; cardId: string; playerId: string; choice: Choice }) {
  db.prepare(`INSERT INTO answers (game_id, card_id, player_id, choice) VALUES (?, ?, ?, ?)
    ON CONFLICT(game_id, card_id, player_id) DO UPDATE SET choice = excluded.choice`)
    .run(input.gameId, input.cardId, input.playerId, input.choice);
}

export function loadGameState(db: Db, gameId: string): GameState | null {
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId) as Record<string, any> | undefined;
  if (!game) return null;
  const players = db.prepare('SELECT id, name, joined_at, last_seen FROM players WHERE game_id = ? ORDER BY joined_at, id')
    .all(gameId) as Record<string, any>[];
  const cards = db.prepare('SELECT id, position, question, option_a, option_b FROM cards WHERE game_id = ? ORDER BY position')
    .all(gameId) as Record<string, any>[];
  const answers = db.prepare('SELECT card_id, player_id, choice FROM answers WHERE game_id = ?')
    .all(gameId) as Record<string, any>[];
  return {
    id: game.id, pool: game.pool, depth: game.depth, timerSeconds: game.timer_seconds,
    phase: game.phase, roundIndex: game.round_index, hostPlayerId: game.host_player_id,
    revealAt: game.reveal_at,
    players: players.map(p => ({ id: p.id, name: p.name, joinedAt: p.joined_at, lastSeen: p.last_seen })),
    cards: cards.map(c => ({ id: c.id, position: c.position, question: c.question, optionA: c.option_a, optionB: c.option_b })),
    answers: answers.map(a => ({ cardId: a.card_id, playerId: a.player_id, choice: a.choice })),
  };
}
