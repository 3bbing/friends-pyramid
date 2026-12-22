// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CreateLobby, Lobby, RecoveryLink } from '../src/screens/Lobby';
import { Join } from '../src/screens/Join';
import type { PublicState } from '../../shared/protocol';
afterEach(cleanup);

test('Partieerstellung bietet Pool, Tiefe und Timer an', () => {
  const onCreate = vi.fn();
  render(<CreateLobby pools={[{ id: 'standard', label: 'Standard', count: 87 }, { id: 'spicy', label: 'Spicy', count: 8 }]} onCreate={onCreate} />);
  fireEvent.change(screen.getByLabelText('Dein Name'), { target: { value: 'Tobi' } });
  fireEvent.change(screen.getByLabelText('Fragenpool'), { target: { value: 'spicy' } });
  fireEvent.change(screen.getByLabelText('Tiefe'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Rundentimer'), { target: { value: '60' } });
  fireEvent.click(screen.getByRole('button', { name: 'Partie erstellen' }));
  expect(onCreate).toHaveBeenCalledWith({ name: 'Tobi', pool: 'spicy', depth: 2, timerSeconds: 60 });
});

test('Beitreten verlangt nur einen Namen', () => {
  const onJoin = vi.fn();
  render(<Join onJoin={onJoin} />);
  fireEvent.change(screen.getByLabelText('Dein Name'), { target: { value: 'Anna' } });
  fireEvent.click(screen.getByRole('button', { name: 'Beitreten' }));
  expect(onJoin).toHaveBeenCalledWith('Anna');
  expect(screen.queryByLabelText(/Passwort/)).toBeNull();
});

test('Lobby zeigt Einladungslink, QR-Code und aktualisierte Spielerliste', () => {
  const state: PublicState = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', pool: 'standard', depth: 1, timerSeconds: 0,
    phase: 'LOBBY_WAITING', roundIndex: 0, hostPlayerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', revealAt: null,
    players: [{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Tobi', joinedAt: 1 }],
    cards: [], answers: [], answeredPlayerIds: [],
  };
  const inviteLink = 'http://example.test/game/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const { rerender, container } = render(<Lobby state={state} selfId={state.hostPlayerId!} inviteLink={inviteLink} onStart={vi.fn()} />);
  expect(screen.getByDisplayValue(inviteLink)).toBeTruthy();
  expect(container.querySelector('svg')).toBeTruthy();
  expect(screen.getByText('Tobi')).toBeTruthy();
  rerender(<Lobby state={{ ...state, players: [...state.players, { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Anna', joinedAt: 2 }] }} selfId={state.hostPlayerId!} inviteLink={inviteLink} onStart={vi.fn()} />);
  expect(screen.getByText('Anna')).toBeTruthy();
});

test('persönlicher Rückkehr-Link ist vom Einladungslink getrennt und nutzt die Serveradresse', () => {
  const personal = 'http://192.168.0.1:3000/game/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa#token=geheim';
  render(<RecoveryLink url={personal} />);
  expect(screen.getByLabelText('Dein persönlicher Rückkehr-Link')).toHaveProperty('value', personal);
  expect(screen.getByText(/Teile diesen Link nicht mit anderen/)).toBeTruthy();
});
