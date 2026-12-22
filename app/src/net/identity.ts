const key = (gameId: string) => `friends-pyramid:${gameId}`;
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function availableStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  try { return window.localStorage; } catch { return undefined; }
}

export function readIdentity(gameId: string, hash: string, storage?: StorageLike): string | null {
  const fromUrl = new URLSearchParams(hash.replace(/^#/, '')).get('token');
  const local = availableStorage(storage);
  if (fromUrl) {
    saveIdentity(gameId, fromUrl, local);
    return fromUrl;
  }
  try { return local?.getItem(key(gameId)) || null; } catch { return null; }
}

export function saveIdentity(gameId: string, token: string, storage?: StorageLike): void {
  try {
    const local = availableStorage(storage);
    local?.setItem(key(gameId), token);
    local?.setItem('friends-pyramid:last-game', gameId);
  } catch { /* Rückkehr-Link bleibt nutzbar */ }
}

export function returnLink(origin: string, gameId: string, token: string): string {
  const url = new URL(`/game/${encodeURIComponent(gameId)}`, origin);
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}

export function readLastGameId(storage?: StorageLike): string | null {
  try {
    const id = availableStorage(storage)?.getItem('friends-pyramid:last-game');
    return id && /^[0-9a-f-]{36}$/.test(id) ? id : null;
  } catch { return null; }
}

export function clearLastGameId(storage?: StorageLike): void {
  try { availableStorage(storage)?.setItem('friends-pyramid:last-game', ''); }
  catch { /* Der Rückkehr-Link bleibt nutzbar. */ }
}
