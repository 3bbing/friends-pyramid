import { useState, type FormEvent } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { PublicState } from '../../../shared/protocol';
import type { PoolInfo, CreateInput } from '../net/api';

export function CreateLobby({ pools, onCreate, error }: {
  pools: PoolInfo[]; onCreate: (input: CreateInput) => void; error?: string;
}) {
  const [name, setName] = useState('');
  const [pool, setPool] = useState('standard');
  const [depth, setDepth] = useState(3);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const selected = pools.find(item => item.id === pool) ?? pools[0];
  const maxDepth = Math.max(1, Math.min(12, Math.floor((Math.sqrt(8 * (selected?.count ?? 1) + 1) - 1) / 2)));
  function submit(event: FormEvent) {
    event.preventDefault();
    onCreate({ name: name.trim(), pool: selected?.id ?? pool, depth: Math.min(depth, maxDepth), timerSeconds });
  }
  return <section className="panel">
    <p className="eyebrow">Ein Abend. Viele Entscheidungen.</p>
    <h1>Friends Pyramid</h1>
    <p className="lead">Erstelle eine Partie und lade Deine Runde ein.</p>
    <form onSubmit={submit} className="form-stack">
      <label>Dein Name<input required maxLength={40} value={name} onChange={event => setName(event.target.value)} placeholder="Wie heißt Du?" /></label>
      <label>Fragenpool<select value={selected?.id ?? 'standard'} onChange={event => { setPool(event.target.value); setDepth(3); }}>
        {pools.map(item => <option key={item.id} value={item.id}>{item.label} ({item.count} Fragen)</option>)}
      </select></label>
      <label>Tiefe<select value={Math.min(depth, maxDepth)} onChange={event => setDepth(Number(event.target.value))}>
        {Array.from({ length: maxDepth }, (_, index) => index + 1).map(value =>
          <option key={value} value={value}>{value} Stufen, {value * (value + 1) / 2} Karten</option>)}</select></label>
      <label>Rundentimer<select value={timerSeconds} onChange={event => setTimerSeconds(Number(event.target.value))}>
        <option value={0}>Ohne Timer</option><option value={60}>60 Sekunden</option>
        <option value={120}>120 Sekunden</option><option value={180}>180 Sekunden</option>
      </select></label>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="primary" type="submit" disabled={!selected}>Partie erstellen</button>
    </form>
  </section>;
}

export function Lobby({ state, selfId, inviteLink, onStart }: {
  state: PublicState; selfId: string; inviteLink: string; onStart: () => void;
}) {
  const isHost = state.hostPlayerId === selfId;
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(inviteLink); setCopied(true); }
    catch { setCopied(false); }
  }
  return <section className="panel">
    <p className="eyebrow">Lobby</p><h1>Alle an Bord?</h1>
    <p className="lead">Teile den Link oder lass den Code scannen.</p>
    <div className="qr-box"><QRCodeSVG value={inviteLink} size={172} title="Einladungslink als QR-Code" /></div>
    <label>Einladungslink<input readOnly value={inviteLink} onFocus={event => event.currentTarget.select()} /></label>
    <button className="secondary" type="button" onClick={copy}>{copied ? 'Link kopiert' : 'Link kopieren'}</button>
    <h2>Mitspieler ({state.players.length})</h2>
    <ul className="player-list">{state.players.map(player => <li key={player.id}>
      <span>{player.name}</span>{player.id === state.hostPlayerId && <span className="tag">Gastgeber</span>}
    </li>)}</ul>
    {isHost ? <button className="primary" onClick={onStart}>Spiel starten</button>
      : <p className="hint">Der Gastgeber startet gleich das Spiel.</p>}
  </section>;
}

export function RecoveryLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch { setCopied(false); }
  }
  return <section className="panel recovery-panel">
    <h2>Dein Rückkehr-Link</h2>
    <p>Mit diesem Link kannst Du auf einem anderen Gerät als derselbe Spieler weitermachen. Teile diesen Link nicht mit anderen.</p>
    <label>Dein persönlicher Rückkehr-Link<input readOnly value={url} onFocus={event => event.currentTarget.select()} /></label>
    <button className="secondary" type="button" onClick={copy}>{copied ? 'Link kopiert' : 'Rückkehr-Link kopieren'}</button>
  </section>;
}
