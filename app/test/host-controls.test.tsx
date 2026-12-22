// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Game } from '../src/screens/Game';
import type { PublicState } from '../../shared/protocol';
afterEach(() => { cleanup(); vi.useRealTimers(); });
const hostId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const guestId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function state(phase: PublicState['phase']): PublicState {
  return { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', pool: 'standard', depth: 1,
    timerSeconds: 60, phase, roundIndex: 0, hostPlayerId: hostId,
    revealAt: phase === 'ROUND_ACTIVE' ? Date.now() + 60_000 : null,
    players: [{ id: hostId, name: 'Tobi', joinedAt: 1 }, { id: guestId, name: 'Anna', joinedAt: 2 }],
    cards: [{ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', position: 0, question: 'Frage', optionA: 'A', optionB: 'B' }],
    answers: [], answeredPlayerIds: [], };
}

test('nur der Gastgeber kann vorzeitig aufdecken', () => {
  const onForceReveal = vi.fn();
  const active = state('ROUND_ACTIVE');
  const { rerender } = render(<Game state={active} selfId={guestId} onAnswer={vi.fn()} onForceReveal={onForceReveal} onNextRound={vi.fn()} />);
  expect(screen.queryByRole('button', { name: 'Jetzt aufdecken' })).toBeNull();
  rerender(<Game state={active} selfId={hostId} onAnswer={vi.fn()} onForceReveal={onForceReveal} onNextRound={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Jetzt aufdecken' }));
  expect(onForceReveal).toHaveBeenCalledOnce();
});

test('nur der Gastgeber startet nach Aufdeckung die nächste Karte', () => {
  const onNextRound = vi.fn();
  const revealed = state('ROUND_REVEAL');
  const { rerender } = render(<Game state={revealed} selfId={guestId} onAnswer={vi.fn()} onForceReveal={vi.fn()} onNextRound={onNextRound} />);
  expect(screen.queryByRole('button', { name: 'Nächste Karte' })).toBeNull();
  rerender(<Game state={revealed} selfId={hostId} onAnswer={vi.fn()} onForceReveal={vi.fn()} onNextRound={onNextRound} />);
  fireEvent.click(screen.getByRole('button', { name: 'Nächste Karte' }));
  expect(onNextRound).toHaveBeenCalledOnce();
});

test('Rundentimer zeigt die verbleibenden Sekunden', () => {
  vi.useFakeTimers();
  render(<Game state={state('ROUND_ACTIVE')} selfId={guestId} onAnswer={vi.fn()} />);
  expect(screen.getByText('60 Sekunden')).toBeTruthy();
  act(() => vi.advanceTimersByTime(10_000));
  expect(screen.getByText('50 Sekunden')).toBeTruthy();
});
