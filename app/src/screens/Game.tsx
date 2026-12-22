import { useEffect, useState } from 'react';
import type { Choice, PublicState } from '../../../shared/protocol';
import { Pyramid } from '../components/Pyramid';

export function Game({ state, selfId, onAnswer, onForceReveal, onNextRound, onNewGame }: {
  state: PublicState; selfId: string; onAnswer: (cardId: string, choice: Choice) => void;
  onForceReveal?: () => void; onNextRound?: () => void; onNewGame?: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (state.phase !== 'ROUND_ACTIVE' || !state.revealAt) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(interval);
  }, [state.phase, state.revealAt]);
  const isHost = state.hostPlayerId === selfId;
  const card = state.cards[state.roundIndex];
  const answered = state.answeredPlayerIds.includes(selfId);
  const missing = state.players.filter(player => !state.answeredPlayerIds.includes(player.id));
  const currentAnswers = state.answers.filter(answer => answer.cardId === card?.id);
  return <section className="panel game-panel">
    <p className="eyebrow">{state.phase === 'GAME_FINISHED' ? 'Geschafft' : `Karte ${state.roundIndex + 1} von ${state.cards.length}`}</p>
    <Pyramid state={state} />
    {state.phase === 'ROUND_ACTIVE' && state.revealAt && <p className="timer" role="timer">{Math.max(0, Math.ceil((state.revealAt - now) / 1_000))} Sekunden</p>}
    {state.phase === 'GAME_FINISHED' ? <><h1>Die Pyramide ist fertig</h1><p className="lead">Danke fürs Mitspielen.</p>
      {onNewGame && <button className="primary" type="button" onClick={onNewGame}>Neue Partie</button>}</> : <>
      <h1 className="question">{card?.question ?? 'Frage wird geladen'}</h1>
      {state.phase === 'ROUND_ACTIVE' ? <>
        {answered ? <p className="answer-wait">Du hast geantwortet. Warte auf die anderen.</p>
          : <div className="choices">
            <button type="button" className="choice choice-a" onClick={() => card && onAnswer(card.id, 'A')}>
              <span>A</span><strong>{card?.optionA}</strong>
            </button>
            <button type="button" className="choice choice-b" onClick={() => card && onAnswer(card.id, 'B')}>
              <span>B</span><strong>{card?.optionB}</strong>
            </button>
          </div>}
        <div className="answer-progress"><h2>Antworten</h2>
          <p>{state.answeredPlayerIds.length} von {state.players.length} haben geantwortet.</p>
          {missing.length > 0 && <p>{missing.map(player => player.name).join(', ')} {missing.length === 1 ? 'fehlt' : 'fehlen'} noch.</p>}
        </div>
        {isHost && onForceReveal && <button className="secondary host-action" onClick={onForceReveal}>Jetzt aufdecken</button>}
      </> : <div className="reveal"><h2>So habt Ihr gewählt</h2><ul className="player-list">
        {state.players.map(player => {
          const answer = currentAnswers.find(item => item.playerId === player.id);
          const choice = answer?.choice === 'A' ? card?.optionA : answer?.choice === 'B' ? card?.optionB : 'Keine Antwort';
          return <li key={player.id}>{player.name}: {choice}</li>;
        })}
      </ul>{isHost && onNextRound && <button className="primary host-action" onClick={onNextRound}>Nächste Karte</button>}</div>}
    </>}
  </section>;
}
