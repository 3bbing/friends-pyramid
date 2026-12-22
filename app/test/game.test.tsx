// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Game } from '../src/screens/Game';
import { Pyramid } from '../src/components/Pyramid';
import type { PublicState } from '../../shared/protocol';
afterEach(cleanup);
const hostId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const guestId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const cards = [0, 1, 2].map(n => ({ id: `cccccccc-cccc-4ccc-8ccc-ccccccccccc${n}`, position: n,
  ...(n === 0 ? { question: 'Getränk am Abend', optionA: 'Bier', optionB: 'Wein' } : {}) }));
function state(phase: PublicState['phase'] = 'ROUND_ACTIVE'): PublicState {
  return { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', pool: 'standard', depth: 2, timerSeconds: 0,
    phase, roundIndex: 0, hostPlayerId: hostId, revealAt: null,
    players: [{ id: hostId, name: 'Tobi', joinedAt: 1 }, { id: guestId, name: 'Anna', joinedAt: 2 }],
    cards, answers: [], answeredPlayerIds: [], };
}

test('Pyramide unterscheidet aktuelle und verdeckte Karten', () => {
  const { container } = render(<Pyramid state={state()} />);
  expect(container.querySelectorAll('.pyramid-card')).toHaveLength(3);
  expect(container.querySelectorAll('.pyramid-card.current')).toHaveLength(1);
  expect(container.querySelectorAll('.pyramid-card.hidden')).toHaveLength(2);
});

test('aktive Frage hat zwei große Antwort-Schaltflächen', () => {
  const onAnswer = vi.fn();
  render(<Game state={state()} selfId={hostId} onAnswer={onAnswer} />);
  expect(screen.getByText('Getränk am Abend')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Bier/ }));
  expect(onAnswer).toHaveBeenCalledWith(cards[0].id, 'A');
  expect(screen.getByRole('button', { name: /Wein/ }).className).toContain('choice');
});

test('Wartezustand zeigt Antwortstatus ohne die Wahl anderer zu verraten', () => {
  const active = { ...state(), answeredPlayerIds: [hostId], answers: [{ cardId: cards[0].id, playerId: hostId, choice: 'B' as const }] };
  render(<Game state={active} selfId={hostId} onAnswer={vi.fn()} />);
  expect(screen.getByText(/Du hast geantwortet/)).toBeTruthy();
  expect(screen.getByText(/Anna fehlt noch/)).toBeTruthy();
  expect(screen.queryByText(/Tobi: Wein/)).toBeNull();
});

test('nach dem Aufdecken sieht jeder, wer was gewählt hat', () => {
  const revealed = { ...state('ROUND_REVEAL'), answeredPlayerIds: [hostId, guestId],
    answers: [{ cardId: cards[0].id, playerId: hostId, choice: 'A' as const },
      { cardId: cards[0].id, playerId: guestId, choice: 'B' as const }] };
  render(<Game state={revealed} selfId={guestId} onAnswer={vi.fn()} />);
  expect(screen.getByText('Tobi: Bier')).toBeTruthy();
  expect(screen.getByText('Anna: Wein')).toBeTruthy();
});

test('nach Spielende kann eine neue Partie begonnen werden', () => {
  const onNewGame = vi.fn();
  render(<Game state={state('GAME_FINISHED')} selfId={hostId} onAnswer={vi.fn()} onNewGame={onNewGame} />);
  fireEvent.click(screen.getByRole('button', { name: 'Neue Partie' }));
  expect(onNewGame).toHaveBeenCalledOnce();
});
