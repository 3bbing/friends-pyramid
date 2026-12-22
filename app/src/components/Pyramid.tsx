import type { PublicState } from '../../../shared/protocol';

export function Pyramid({ state }: { state: PublicState }) {
  let position = 0;
  return <div className="pyramid" aria-label="Pyramide">
    {Array.from({ length: state.depth }, (_, row) => {
      const rowCards = state.cards.slice(position, position + row + 1);
      position += row + 1;
      return <div className="pyramid-row" key={row}>{rowCards.map(card => {
        const current = card.position === state.roundIndex && state.phase !== 'GAME_FINISHED';
        const revealed = card.position < state.roundIndex || (current && state.phase === 'ROUND_REVEAL') || state.phase === 'GAME_FINISHED';
        return <div key={card.id} className={`pyramid-card ${current ? 'current' : ''} ${revealed ? 'revealed' : current ? '' : 'hidden'}`}
          aria-label={`Karte ${card.position + 1}: ${revealed ? 'aufgedeckt' : current ? 'aktuell' : 'verdeckt'}`}>
          {revealed ? card.position + 1 : current ? '●' : '?'}
        </div>;
      })}</div>;
    })}
  </div>;
}
