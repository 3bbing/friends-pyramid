import { Capacitor } from '@capacitor/core';
import { useEffect, useRef, useState } from 'react';
import type { Intent, PublicState } from '../../shared/protocol';
import { apiBaseUrl, createGame, getPools, joinGame, type Credentials, type CreateInput, type PoolInfo } from './net/api';
import { connectGame } from './net/connection';
import { clearLastGameId, readIdentity, readLastGameId, returnLink, saveIdentity } from './net/identity';
import { CreateLobby, Lobby, RecoveryLink } from './screens/Lobby';
import { Join } from './screens/Join';
import { Game } from './screens/Game';
import './App.css';

const initialGameId = /^\/game\/([0-9a-f-]{36})$/.exec(window.location.pathname)?.[1]
  ?? (Capacitor.isNativePlatform() ? readLastGameId() : null);

export default function App() {
  const [gameId, setGameId] = useState<string | null>(initialGameId);
  const [token, setToken] = useState<string | null>(() => initialGameId ? readIdentity(initialGameId, window.location.hash) : null);
  const [state, setState] = useState<PublicState | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [pools, setPools] = useState<PoolInfo[]>([]);
  const [error, setError] = useState('');
  const connection = useRef<ReturnType<typeof connectGame> | null>(null);
  useEffect(() => {
    if (gameId) return;
    getPools().then(data => setPools(data.pools)).catch(cause => setError(cause.message));
  }, [gameId]);
  useEffect(() => {
    if (!gameId || !token) return;
    setState(null);
    const active = connectGame({ gameId, token, baseUrl: apiBaseUrl,
      onState: (next, id) => { setState(next); setSelfId(id); },
      onError: setError, onStatus: setConnected,
    });
    connection.current = active;
    return () => { active.stop(); connection.current = null; };
  }, [gameId, token]);
  function accept(credentials: Credentials) {
    saveIdentity(credentials.gameId, credentials.token);
    const link = returnLink(window.location.origin, credentials.gameId, credentials.token);
    window.history.replaceState(null, '', new URL(link).pathname + new URL(link).hash);
    setError(''); setGameId(credentials.gameId); setToken(credentials.token);
  }
  async function create(input: CreateInput) {
    try { accept(await createGame(input)); } catch (cause) { setError((cause as Error).message); }
  }
  async function join(name: string) {
    if (!gameId) return;
    try { accept(await joinGame(gameId, name)); } catch (cause) { setError((cause as Error).message); }
  }
  function newGame() {
    clearLastGameId();
    window.history.replaceState(null, '', '/');
    setGameId(null); setToken(null); setState(null); setSelfId(null); setConnected(false); setError('');
  }
  const send = (intent: Intent) => connection.current?.sendIntent(intent);
  const inviteLink = gameId ? new URL(`/game/${gameId}`, apiBaseUrl).toString() : '';
  const personalLink = gameId && token ? returnLink(apiBaseUrl, gameId, token) : '';
  return <main className="shell">
    {gameId === null ? <CreateLobby pools={pools} onCreate={create} error={error} />
      : !token ? <Join onJoin={join} error={error} />
      : state && selfId ? state.phase === 'LOBBY_WAITING'
        ? <Lobby state={state} selfId={selfId} inviteLink={inviteLink} onStart={() => send({ action: 'start' })} />
        : <Game state={state} selfId={selfId} onAnswer={(cardId, choice) => send({ action: 'answer', cardId, choice })} onForceReveal={() => send({ action: 'force_reveal' })} onNextRound={() => send({ action: 'next_round' })} onNewGame={newGame} />
      : <section className="panel"><h1>Verbindung wird aufgebaut</h1><p>Du bleibst in Deiner Partie.</p></section>}
    {personalLink && <RecoveryLink url={personalLink} />}
    {gameId && token && !connected && <p className="connection-note">Verbindung unterbrochen. Wir versuchen es erneut.</p>}
    {error && gameId && token && <p role="alert" className="error">{error}</p>}
  </main>;
}
