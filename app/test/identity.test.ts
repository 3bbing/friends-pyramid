import { expect, test, vi } from 'vitest';
import { readIdentity, returnLink } from '../src/net/identity';
import { connectGame, nextReconnectDelay } from '../src/net/connection';

const gameId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const token = 'a'.repeat(43);
test('Token aus URL-Fragment wird gelesen und lokal gespeichert', () => {
  const storage = { getItem: vi.fn(() => null), setItem: vi.fn() };
  expect(readIdentity(gameId, `#token=${token}`, storage)).toBe(token);
  expect(storage.setItem).toHaveBeenCalledWith(`friends-pyramid:${gameId}`, token);
  expect(returnLink('https://example.test', gameId, token)).toBe(`https://example.test/game/${gameId}#token=${token}`);
});
test('ohne URL-Token wird der lokale Speicher verwendet', () => {
  const storage = { getItem: vi.fn(() => token), setItem: vi.fn() };
  expect(readIdentity(gameId, '', storage)).toBe(token);
});
test('wenn lokaler Speicher wirft, funktioniert das URL-Token weiter', () => {
  const storage = { getItem: () => { throw Error('gesperrt'); }, setItem: () => { throw Error('gesperrt'); } };
  expect(readIdentity(gameId, `#token=${token}`, storage)).toBe(token);
  expect(readIdentity(gameId, '', storage)).toBeNull();
});
test('nach Abbruch wird mit wachsendem Abstand unbegrenzt neu verbunden', () => {
  vi.useFakeTimers();
  const sockets: FakeSocket[] = [];
  class FakeSocket {
    readyState = 1;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    send = vi.fn();
    close = vi.fn();
    constructor(_url: string) { sockets.push(this); }
  }
  const connection = connectGame({ gameId, token, baseUrl: 'http://localhost:3000', onState: vi.fn(), socketFactory: url => new FakeSocket(url) });
  expect(sockets).toHaveLength(1);
  sockets[0].onclose?.();
  vi.advanceTimersByTime(999);
  expect(sockets).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(sockets).toHaveLength(2);
  sockets[1].onclose?.();
  vi.advanceTimersByTime(1_999);
  expect(sockets).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(sockets).toHaveLength(3);
  for (let n = 0; n < 100; n++) {
    sockets.at(-1)?.onclose?.();
    vi.advanceTimersByTime(30_000);
  }
  expect(sockets).toHaveLength(103);
  expect(nextReconnectDelay(100)).toBe(30_000);
  connection.stop();
  vi.useRealTimers();
});

test('native App findet nach Neustart die letzte Partie wieder', async () => {
  const { saveIdentity, readLastGameId } = await import('../src/net/identity');
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  saveIdentity(gameId, token, storage);
  expect(readLastGameId(storage)).toBe(gameId);
  expect(readIdentity(gameId, '', storage)).toBe(token);
});
