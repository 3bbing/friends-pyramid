import type { Choice, PublicState } from '../../../shared/protocol';
import { Pyramid } from '../components/Pyramid';

export function Game({ state, selfId, onAnswer }: {
  state: PublicState; selfId: string; onAnswer: (cardId: string, choice: Choice) => void;
}) {
  const card = state.cards[state.roundIndex];
  const answered = state.answeredPlayerIds.includes(selfId);
  const missing = state.players.filter(player => !state.answeredPlayerIds.includes(player.id));
  const currentAnswers = state.answers.filter(answer => answer.cardId === card?.id);
  return <section className="panel game-panel">
    <p className="eyebrow">{state.phase === 'GAME_FINISHED' ? 'Geschafft' : `Karte ${state.roundIndex + 1} von ${state.cards.length}`}</p>
    <Pyramid state={state} />
    {state.phase === 'GAME_FINISHED' ? <><h1>Die Pyramide ist fertig</h1><p className="lead">Danke fürs Mitspielen.</p></> : <>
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
      </> : <div className="reveal"><h2>So habt Ihr gewählt</h2><ul className="player-list">
        {state.players.map(player => {
          const answer = currentAnswers.find(item => item.playerId === player.id);
          const choice = answer?.choice === 'A' ? card?.optionA : answer?.choice === 'B' ? card?.optionB : 'Keine Antwort';
          return <li key={player.id}>{player.name}: {choice}</li>;
        })}
      </ul></div>}
    </>}
  </section>;
}
