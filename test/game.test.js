import test from 'node:test';
import assert from 'node:assert/strict';
import { pathTrace, reveal, snapshot, start } from '../src/game.js';

const make = () => ({ code: '0123456789abcdef', title: 'Probe', host: 'a', custom: [], round: null,
  players: ['a','b','c'].map(id=>({id,name:id,credential:'private',total:0})) });
const begin = { depth:3, timer:30, pools:['basic'] };

test('Pyramidenzeilen laufen bei zwei Wegen auseinander', () => {
  assert.deepEqual(pathTrace('LLL',3),[0,1,3]);
  assert.deepEqual(pathTrace('RRR',3),[0,2,5]);
  assert.deepEqual(pathTrace('LRL',3),[0,1,4]);
});
test('Start erzeugt unterschiedliche Karten und rotiert den Fokus', () => {
  const x = make(); start(x,begin,1);
  assert.equal(x.round.cards.length,6);
  assert.equal(new Set(x.round.cards.map(c=>c.question)).size,6);
  assert.equal(x.round.end,30001);
  assert.equal(x.round.focus,'a');
  reveal(x); start(x,begin,30002);
  assert.equal(x.round.focus,'b');
});
test('Punkte, Bonus und kein doppeltes Zählen', () => {
  const x = make(); start(x,begin,0);
  x.round.answers={a:'LRL',b:'LRR',c:'LRL'};
  assert.equal(reveal(x),true);
  assert.deepEqual(x.players.map(p=>p.total),[0,2,6]);
  assert.equal(reveal(x),false);
  assert.deepEqual(x.players.map(p=>p.total),[0,2,6]);
});
test('Ohne Fokusantwort entfällt die Wertung, fehlende Tipps geben null', () => {
  const x = make(); start(x,begin,0); x.round.answers.b='LRL';
  reveal(x);
  assert.equal(x.round.result.truth,null);
  assert.ok(x.round.result.guesses.every(x=>x.points===0));
  assert.equal(x.round.result.guesses[1].submitted,false);
});
test('Vor Auflösung sind fremde Antworten und Anmeldedaten nicht im Spielstand', () => {
  const x = make(); start(x,begin,0); x.round.answers={a:'LRL',b:'RRR'};
  const s = snapshot(x,'b',10);
  assert.equal(s.round.own,'RRR'); assert.equal(s.round.result,null);
  assert.equal(s.players[0].ready,true);
  assert.ok(!JSON.stringify(s).includes('LRL'));
  assert.ok(!JSON.stringify(s).includes('private'));
});
test('Zu kleiner Fragenstapel und zu kleine Gruppe', () => {
  const x = make();
  assert.throws(()=>start(x,{...begin,depth:6,pools:['university']},0),/fehlen Fragen/);
  x.players.pop();x.players.pop();
  assert.throws(()=>start(x,begin,0),/mindestens zwei/);
});
