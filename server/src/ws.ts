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
  onDisconnect?: (gameId: string, playerId: string, onlinePlayerIds: ReadonlySet<string>) => void,
  onConnect?: (gameId: string, onlinePlayerIds: ReadonlySet<string>) => void,
  options: { heartbeatIntervalMs?: number; hostGraceMs?: number } = {}) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16_384 });
  const clients = new Set<Client>();
  const alive = new WeakMap<WebSocket, boolean>();
  const graceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const presenceKey = (gameId: string, playerId: string) => `${gameId}/${playerId}`;
  const onlinePlayers = (gameId: string) => new Set([...clients].filter(client => client.gameId === gameId).map(client => client.playerId));
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      if (!alive.get(socket)) { socket.terminate(); continue; }
      alive.set(socket, false);
      socket.ping();
      if ([...clients].some(client => client.socket === socket)) socket.send('{"type":"heartbeat"}');
    }
  }, options.heartbeatIntervalMs ?? 15_000);
  heartbeat.unref();
  wss.on('close', () => {
    clearInterval(heartbeat);
    for (const timer of graceTimers.values()) clearTimeout(timer);
    graceTimers.clear();
    for (const timer of disconnectTimers.values()) clearTimeout(timer);
    disconnectTimers.clear();
  });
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
    alive.set(socket, true);
    socket.on('pong', () => { alive.set(socket, true); });
    socket.on('error', () => socket.terminate());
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
        const key = presenceKey(client.gameId, client.playerId);
        const pendingDeparture = disconnectTimers.get(key);
        if (pendingDeparture) clearTimeout(pendingDeparture);
        disconnectTimers.delete(key);
        sendState(client);
        // Eine kurze Frist schützt den ursprünglichen Gastgeber beim ersten Verbindungsaufbau.
        const old = graceTimers.get(client.gameId);
        if (old) clearTimeout(old);
        const joinedGameId = client.gameId;
        graceTimers.set(joinedGameId, setTimeout(() => {
          graceTimers.delete(joinedGameId);
          onConnect?.(joinedGameId, onlinePlayers(joinedGameId));
        }, options.hostGraceMs ?? 3_000));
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
      const online = onlinePlayers(departed.gameId);
      if (!online.has(departed.playerId)) {
        // Ein kurzer Netzwechsel soll die Gastgeberrolle nicht sofort übertragen.
        const key = presenceKey(departed.gameId, departed.playerId);
        disconnectTimers.set(key, setTimeout(() => {
          disconnectTimers.delete(key);
          const currentOnline = onlinePlayers(departed.gameId);
          if (!currentOnline.has(departed.playerId)) onDisconnect?.(departed.gameId, departed.playerId, currentOnline);
        }, options.hostGraceMs ?? 3_000));
      }
    });
  });
  return { broadcast, wss };
}
