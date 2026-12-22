import type Database from 'better-sqlite3';
import type { Intent } from '../../shared/protocol';
import { loadGameState, setAnswer } from './db';

export class GameEngine {
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  constructor(private db: Database.Database, private broadcast: (gameId: string) => void) {}

  handleIntent(gameId: string, playerId: string, intent: Intent): void {
    const state = loadGameState(this.db, gameId);
    if (!state || !state.players.some(player => player.id === playerId)) throw new Error('Partie nicht gefunden');
    const isHost = state.hostPlayerId === playerId;
    if (intent.action === 'start') {
      if (!isHost) throw new Error('Nur der Gastgeber kann starten');
      if (state.phase !== 'LOBBY_WAITING') throw new Error('Die Partie läuft bereits');
      if (state.cards.length !== state.depth * (state.depth + 1) / 2) throw new Error('Pyramide unvollständig');
      this.activate(gameId, 0, state.timerSeconds);
      return;
    }
    if (intent.action === 'answer') {
      if (state.phase !== 'ROUND_ACTIVE') throw new Error('Diese Runde nimmt keine Antworten an');
      if (state.cards[state.roundIndex]?.id !== intent.cardId) throw new Error('Falsche Karte');
      this.db.transaction(() => {
        setAnswer(this.db, { gameId, cardId: intent.cardId, playerId, choice: intent.choice });
        const count = this.db.prepare('SELECT COUNT(*) AS count FROM answers WHERE game_id = ? AND card_id = ?')
          .get(gameId, intent.cardId) as { count: number };
        if (count.count >= state.players.length) this.revealInDb(gameId);
      })();
      if (loadGameState(this.db, gameId)?.phase === 'ROUND_REVEAL') this.clearTimer(gameId);
      this.broadcast(gameId);
      return;
    }
    if (intent.action === 'force_reveal') {
      if (!isHost) throw new Error('Nur der Gastgeber kann aufdecken');
      if (state.phase !== 'ROUND_ACTIVE') throw new Error('Keine aktive Runde');
      this.revealInDb(gameId);
      this.clearTimer(gameId);
      this.broadcast(gameId);
      return;
    }
    if (!isHost) throw new Error('Nur der Gastgeber kann fortfahren');
    if (state.phase !== 'ROUND_REVEAL') throw new Error('Noch nichts aufgedeckt');
    const next = state.roundIndex + 1;
    if (next >= state.cards.length) {
      this.db.prepare("UPDATE games SET phase = 'GAME_FINISHED', reveal_at = NULL WHERE id = ?").run(gameId);
      this.broadcast(gameId);
    } else this.activate(gameId, next, state.timerSeconds);
  }

  private activate(gameId: string, index: number, timerSeconds: number) {
    const deadline = timerSeconds ? Date.now() + timerSeconds * 1000 : null;
    this.db.prepare("UPDATE games SET phase = 'ROUND_ACTIVE', round_index = ?, reveal_at = ? WHERE id = ?")
      .run(index, deadline, gameId);
    this.scheduleTimer(gameId, deadline);
    this.broadcast(gameId);
  }

  private revealInDb(gameId: string) {
    this.db.prepare("UPDATE games SET phase = 'ROUND_REVEAL', reveal_at = NULL WHERE id = ? AND phase = 'ROUND_ACTIVE'")
      .run(gameId);
  }

  private scheduleTimer(gameId: string, deadline: number | null) {
    this.clearTimer(gameId);
    if (deadline === null) return;
    this.timers.set(gameId, setTimeout(() => {
      this.timers.delete(gameId);
      if (loadGameState(this.db, gameId)?.phase !== 'ROUND_ACTIVE') return;
      this.revealInDb(gameId);
      this.broadcast(gameId);
    }, Math.max(0, deadline - Date.now())));
  }

  resumeTimers() {
    const rows = this.db.prepare("SELECT id, reveal_at FROM games WHERE phase = 'ROUND_ACTIVE' AND reveal_at IS NOT NULL")
      .all() as { id: string; reveal_at: number }[];
    for (const row of rows) this.scheduleTimer(row.id, row.reveal_at);
  }

  hostDisconnected(gameId: string, playerId: string, onlinePlayerIds: ReadonlySet<string>) {
    const state = loadGameState(this.db, gameId);
    if (!state || state.hostPlayerId !== playerId) return;
    const successor = state.players.find(player => player.id !== playerId && onlinePlayerIds.has(player.id));
    if (!successor) return;
    this.db.prepare('UPDATE games SET host_player_id = ? WHERE id = ? AND host_player_id = ?')
      .run(successor.id, gameId, playerId);
    this.broadcast(gameId);
  }

  reconcileHost(gameId: string, onlinePlayerIds: ReadonlySet<string>) {
    const state = loadGameState(this.db, gameId);
    if (!state || (state.hostPlayerId && onlinePlayerIds.has(state.hostPlayerId))) return;
    const successor = state.players.find(player => onlinePlayerIds.has(player.id));
    if (!successor) return;
    this.db.prepare('UPDATE games SET host_player_id = ? WHERE id = ? AND host_player_id = ?')
      .run(successor.id, gameId, state.hostPlayerId);
    this.broadcast(gameId);
  }

  private clearTimer(gameId: string) {
    const timer = this.timers.get(gameId);
    if (timer) clearTimeout(timer);
    this.timers.delete(gameId);
  }
  dispose() {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}
