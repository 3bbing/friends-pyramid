CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  pool TEXT NOT NULL,
  depth INTEGER NOT NULL CHECK (depth > 0),
  timer_seconds INTEGER NOT NULL CHECK (timer_seconds IN (0, 60, 120, 180)),
  phase TEXT NOT NULL DEFAULT 'LOBBY_WAITING',
  round_index INTEGER NOT NULL DEFAULT 0,
  host_player_id TEXT,
  reveal_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  joined_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS players_game ON players(game_id);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  question TEXT NOT NULL,
  option_a TEXT NOT NULL,
  option_b TEXT NOT NULL,
  UNIQUE(game_id, position)
);
CREATE TABLE IF NOT EXISTS answers (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  choice TEXT NOT NULL CHECK (choice IN ('A', 'B')),
  PRIMARY KEY(game_id, card_id, player_id)
);
