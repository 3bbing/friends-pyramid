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
  resumeTarget?: EventTarget;
}) {
  let socket: SocketLike | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let attempt = 0;
  const factory = options.socketFactory ?? (url => new WebSocket(url) as unknown as SocketLike);
  const endpoint = new URL('/ws', options.baseUrl);
  endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
  function clearWatchdog() {
    if (watchdog) clearTimeout(watchdog);
    watchdog = null;
  }
  function armWatchdog() {
    clearWatchdog();
    watchdog = setTimeout(() => reconnectNow(), 45_000);
  }
  function reconnectNow() {
    if (stopped) return;
    if (timer) { clearTimeout(timer); timer = null; }
    clearWatchdog();
    const old = socket;
    socket = null;
    old?.close();
    options.onStatus?.(false);
    open();
  }
  function open() {
    if (stopped) return;
    const ws = factory(endpoint.toString());
    socket = ws;
    ws.onopen = () => {
      if (socket !== ws) return;
      attempt = 0;
      options.onStatus?.(true);
      ws.send(JSON.stringify({ type: 'hello', gameId: options.gameId, token: options.token }));
      armWatchdog();
    };
    ws.onmessage = event => {
      if (socket !== ws) return;
      let value: unknown;
      try { value = JSON.parse(event.data); } catch { return; }
      const message = ServerMessageSchema.safeParse(value);
      if (!message.success) return;
      armWatchdog();
      if (message.data.type === 'state') options.onState(message.data.state, message.data.selfId);
      else if (message.data.type === 'error') options.onError?.(message.data.message);
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      clearWatchdog();
      options.onStatus?.(false);
      if (stopped || timer) return;
      timer = setTimeout(() => { timer = null; open(); }, nextReconnectDelay(attempt++));
    };
  }
  const resumeTarget = options.resumeTarget ?? (typeof window !== 'undefined' ? window : null);
  const resume = () => reconnectNow();
  const resumeWhenVisible = () => { if (!document.hidden) reconnectNow(); };
  resumeTarget?.addEventListener('resume', resume);
  if (!options.resumeTarget && typeof window !== 'undefined') {
    window.addEventListener('focus', resume);
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resumeWhenVisible);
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
      clearWatchdog();
      resumeTarget?.removeEventListener('resume', resume);
      if (!options.resumeTarget && typeof window !== 'undefined') {
        window.removeEventListener('focus', resume);
        window.removeEventListener('online', resume);
        document.removeEventListener('visibilitychange', resumeWhenVisible);
      }
      socket?.close();
    },
  };
}
