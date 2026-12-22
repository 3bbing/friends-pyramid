export type PoolInfo = { id: string; label: string; count: number };
export type CreateInput = { name: string; pool: string; depth: number; timerSeconds: number };
export type Credentials = { gameId: string; playerId: string; token: string };
export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || window.location.origin;

async function json<T>(path: string, method?: 'POST', body?: unknown): Promise<T> {
  const response = await fetch(new URL(path, apiBaseUrl), {
    method: method ?? 'GET',
    headers: method ? { 'content-type': 'application/json' } : undefined,
    body: method ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Anfrage fehlgeschlagen');
  return data as T;
}
export const getPools = () => json<{ pools: PoolInfo[] }>('/api/pools');
export const createGame = (input: CreateInput) => json<Credentials>('/api/games', 'POST', input);
export const joinGame = (gameId: string, name: string) => json<Credentials>(`/api/games/${gameId}/join`, 'POST', { name });
