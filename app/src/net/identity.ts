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
    try { local?.setItem(key(gameId), fromUrl); } catch { /* URL-Token reicht aus */ }
    return fromUrl;
  }
  try { return local?.getItem(key(gameId)) || null; } catch { return null; }
}

export function saveIdentity(gameId: string, token: string, storage?: StorageLike): void {
  try { availableStorage(storage)?.setItem(key(gameId), token); } catch { /* Rückkehr-Link bleibt nutzbar */ }
}

export function returnLink(origin: string, gameId: string, token: string): string {
  const url = new URL(`/game/${encodeURIComponent(gameId)}`, origin);
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}
