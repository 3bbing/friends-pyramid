import type { Server } from 'node:http';
import type Database from 'better-sqlite3';
import WebSocket, { WebSocketServer } from 'ws';
import { ClientMessageSchema, type Intent, type PublicState } from '../../shared/protocol';
import { loadGameState, type GameState } from './db';
import { authenticateByToken } from './identity';

export function projectState(state: GameState): PublicState {
  const visibleThrough = state.phase === 'LOBBY_WAITING' ? -1 : state.roundIndex;
  const revealedThrough = state.phase === 'ROUND_REVEAL' || state.phase === 'GAME_FINISHED'
    ? state.roundIndex : state.roundIndex - 1;
  return {
    ...state,
    players: state.players.map(({ id, name, joinedAt }) => ({ id, name, joinedAt })),
    cards: state.cards.map(card => card.position <= visibleThrough ? card : { id: card.id, position: card.position }),
    answers: state.answers.filter(answer => {
      const card = state.cards.find(item => item.id === answer.cardId);
      return card !== undefined && card.position <= revealedThrough;
    }),
    answeredPlayerIds: state.answers.filter(answer => answer.cardId === state.cards[state.roundIndex]?.id)
      .map(answer => answer.playerId),
  };
}

type Client = { socket: WebSocket; gameId: string; playerId: string };
export function attachWebSocket(server: Server, db: Database.Database, onIntent?: (gameId: string, playerId: string, intent: Intent) => void,
  onDisconnect?: (gameId: string, playerId: string) => void) {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clients = new Set<Client>();
  const sendState = (client: Client) => {
    const state = loadGameState(db, client.gameId);
    if (state && client.socket.readyState === WebSocket.OPEN) {
      client.socket.send(JSON.stringify({ type: 'state', selfId: client.playerId, state: projectState(state) }));
    }
  };
  const broadcast = (gameId: string) => {
    for (const client of clients) if (client.gameId === gameId) sendState(client);
  };
  wss.on('connection', socket => {
    let client: Client | null = null;
    socket.on('message', raw => {
      let input: unknown;
      try { input = JSON.parse(raw.toString()); } catch { socket.close(1008); return; }
      const parsed = ClientMessageSchema.safeParse(input);
      if (!parsed.success) { socket.close(1008); return; }
      if (!client) {
        if (parsed.data.type !== 'hello') { socket.close(1008); return; }
        const playerId = authenticateByToken(db, parsed.data.gameId, parsed.data.token);
        if (!playerId) { socket.close(1008); return; }
        client = { socket, gameId: parsed.data.gameId, playerId };
        clients.add(client);
        sendState(client);
        return;
      }
      if (parsed.data.type !== 'intent') { socket.close(1008); return; }
      try { onIntent?.(client.gameId, client.playerId, parsed.data.intent); }
      catch (error) {
        socket.send(JSON.stringify({ type: 'error', message: error instanceof Error ? error.message : 'Aktion fehlgeschlagen' }));
      }
    });
    socket.on('close', () => {
      if (!client) return;
      clients.delete(client);
      const departed = client;
      if (![...clients].some(other => other.gameId === departed.gameId && other.playerId === departed.playerId)) {
        onDisconnect?.(departed.gameId, departed.playerId);
      }
    });
  });
  return { broadcast, wss };
}
