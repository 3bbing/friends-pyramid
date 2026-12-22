import { ServerMessageSchema, type Intent, type PublicState } from '../../../shared/protocol';

export interface SocketLike {
  readyState: number;
  onopen: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
  send(data: string): void;
  close(): void;
}

export function nextReconnectDelay(attempt: number): number {
  return Math.min(30_000, 1_000 * 2 ** Math.min(attempt, 5));
}

export function connectGame(options: {
  gameId: string; token: string; baseUrl: string;
  onState: (state: PublicState, selfId: string) => void;
  onError?: (message: string) => void;
  onStatus?: (connected: boolean) => void;
  socketFactory?: (url: string) => SocketLike;
}) {
  let socket: SocketLike | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let attempt = 0;
  const factory = options.socketFactory ?? (url => new WebSocket(url) as unknown as SocketLike);
  const endpoint = new URL('/ws', options.baseUrl);
  endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
  function open() {
    if (stopped) return;
    const ws = factory(endpoint.toString());
    socket = ws;
    ws.onopen = () => {
      attempt = 0;
      options.onStatus?.(true);
      ws.send(JSON.stringify({ type: 'hello', gameId: options.gameId, token: options.token }));
    };
    ws.onmessage = event => {
      let value: unknown;
      try { value = JSON.parse(event.data); } catch { return; }
      const message = ServerMessageSchema.safeParse(value);
      if (!message.success) return;
      if (message.data.type === 'state') options.onState(message.data.state, message.data.selfId);
      else options.onError?.(message.data.message);
    };
    ws.onclose = () => {
      options.onStatus?.(false);
      if (stopped || timer) return;
      timer = setTimeout(() => { timer = null; open(); }, nextReconnectDelay(attempt++));
    };
  }
  open();
  return {
    sendIntent(intent: Intent) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'intent', intent }));
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      socket?.close();
    },
  };
}
