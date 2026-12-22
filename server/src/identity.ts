import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type Database from 'better-sqlite3';

const dummyHash = Buffer.alloc(32);
export function generateToken(): string {
  return randomBytes(32).toString('base64url');
}
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
export function authenticate(db: Database.Database, input: { gameId: string; playerId: string; token: string }): boolean {
  const row = db.prepare('SELECT token_hash FROM players WHERE game_id = ? AND id = ?')
    .get(input.gameId, input.playerId) as { token_hash: string } | undefined;
  const expected = row ? Buffer.from(row.token_hash, 'hex') : dummyHash;
  const actual = Buffer.from(hashToken(input.token), 'hex');
  const valid = timingSafeEqual(actual, expected) && !!row;
  if (valid) db.prepare('UPDATE players SET last_seen = ? WHERE game_id = ? AND id = ?')
    .run(Date.now(), input.gameId, input.playerId);
  return valid;
}

export function authenticateByToken(db: Database.Database, gameId: string, token: string): string | null {
  const rows = db.prepare('SELECT id, token_hash FROM players WHERE game_id = ?')
    .all(gameId) as { id: string; token_hash: string }[];
  const actual = Buffer.from(hashToken(token), 'hex');
  let playerId: string | null = null;
  for (const row of rows) {
    if (timingSafeEqual(actual, Buffer.from(row.token_hash, 'hex'))) playerId = row.id;
  }
  if (playerId) db.prepare('UPDATE players SET last_seen = ? WHERE game_id = ? AND id = ?')
    .run(Date.now(), gameId, playerId);
  return playerId;
}
