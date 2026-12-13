const main = document.querySelector('#screen');
const notice = document.querySelector('#notice');
const leave = document.querySelector('#leave');
const codeRe = /^[a-f0-9]{16}$/;
const $ = (tag, cls, ...children) => {
  const x = document.createElement(tag);
  if (cls) x.className = cls;
  x.append(...children.filter(c => c !== null && c !== undefined));
  return x;
};
const button = (text, fn, cls = '') => {
  const b = $('button', cls, text); b.type = 'button'; b.onclick = fn; return b;
};
const text = (tag, content, cls = '') => $(tag, cls, content);
const space = (k, value) => {
  try {
    if (value === undefined) return localStorage.getItem('fp:' + k);
    if (value === null) localStorage.removeItem('fp:' + k);
    else localStorage.setItem('fp:' + k, value);
  } catch { return null; }
};
let code = '', model = null, signature = '', pending = false, joinMode = false, tickBusy = false;
let path = '', roundKey = '', clockOffset = 0, confirmClose = false;
let settings = { depth: 3, timer: 0, pools: new Set(['basic']) };
let banner = '', generation = 0;
const labels = { basic:'Alltag',university:'Uni',couples:'Paare',spicy:'Frech' };
function status(value, network = false) { banner = network ? 'network' : ''; notice.textContent = value; }
async function request(url, data) {
  let res;
  try { res = await fetch(url, { cache: 'no-store', ...(data ? { method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify(data) } : {}), signal: AbortSignal.timeout(7000) }); }
  catch { throw Object.assign(new Error('Keine Verbindung. Dein Pfad bleibt auf diesem Gerät. Versuch es gleich noch einmal.'), { network:true }); }
  const reply = await res.json().catch(() => ({error:'Die Antwort des Servers war nicht lesbar.'}));
  if (!res.ok) throw Object.assign(new Error(reply.error || 'Das hat nicht geklappt.'), { status:res.status });
  return reply;
}
const base = () => '/api/rooms/' + code;
function heading(label, title, lead) {
  const a = $('div','heading',text('div',label,'eyebrow'),text('h1',title));
  if (lead) a.append(text('p',lead,'muted'));
  return a;
}
function input(label, name, placeholder, max) {
  const i = document.createElement('input'); Object.assign(i,{name,placeholder,required:true,maxLength:max,autocomplete:'off'});
  return $('label','',label,i);
}
function form(items, action, fn) {
  const f = $('form','stack',...items,text('button',action));
  f.onsubmit = e => { e.preventDefault(); if (!pending) fn(Object.fromEntries(new FormData(f))); };
  return f;
}
function focusHeading() { const target = main.querySelector('h1'); if (target) { target.tabIndex = -1; target.focus({preventScroll:true}); } }
function goHome(focus = true) {
  generation++;
  code=''; model=null; signature=''; roundKey=''; path=''; confirmClose=false; joinMode=false;
  history.replaceState(null,'','/'); status(''); render(); if(focus) focusHeading();
}
leave.onclick = () => goHome();
function joinForm() {
  return $('section','card stack',
    text('h2','Mitspielen'),text('p','Du hast einen Link? Öffne ihn direkt. Sonst gib den Raumcode ein.','muted'),
    form([input('Raumcode','code','z. B. 129c34bd567fa012',16)],'Weiter',({code:entered}) => {
      entered=entered.trim().toLowerCase();
      if (!codeRe.test(entered)) return status('Der Raumcode hat 16 Zeichen (0–9 und a–f).');
      navigate(entered);
    }));
}
function home() {
  const icon = document.createElement('img'); icon.src='/icons/icon.svg'; icon.alt='';
  const hero = $('section','hero',$('div','', text('div','Für 2–12 Freunde','eyebrow'), $('h1','','Wie gut kennt ',text('span','ihr euch?','accent')),
    text('p','Eine Person entscheidet. Alle anderen tippen ihren Weg durch die Pyramide. Am Ende seht ihr, wer sie am besten kennt.','muted')), $('div','hero-art',icon));
  const recent = space('recent');
  const create = $('section','card stack',text('h2','Raum eröffnen'),
    form([input('Dein Name','name','z. B. Tobi',24),input('Name des Raums','title','z. B. WG-Abend',40)],'Raum eröffnen',
      data => operate('/api/rooms',data,true)));
  if (recent && codeRe.test(recent)) create.append(button('Letzten Raum öffnen',()=>navigate(recent),'secondary'));
  return $('div','',hero,$('div','grid',create,joinForm()));
}
function inviteEntry() {
  return $('div','',heading('Einladung','Spiel beitreten','Ihr spielt im Browser. Kein Konto, kein Download.'),
    $('section','card stack',form([input('Dein Name','name','So sehen dich die anderen',24)],'Mitspielen',data=>operate(base()+'/join',data,true)),
    text('small','Der Einladungslink ist der Zugang zu diesem Raum.')));
}
function inviteUrl() { return new URL('/#raum=' + code, location.origin).href; }
async function share(copy = false) {
  const url = inviteUrl();
  try {
    if (!copy && navigator.share) await navigator.share({ title:'Friends Pyramid',text:'Spielst du mit?',url });
    else if (navigator.clipboard) { await navigator.clipboard.writeText(url); status('Einladungslink kopiert.'); }
    else throw new Error();
  } catch (e) {
    if (e.name === 'AbortError') return;
    const link = document.querySelector('#invite-link');
    link.hidden = false; link.focus(); link.select(); status('Den Link kannst du hier markieren und kopieren.');
  }
}
function roster() {
  const r = model.round;
  const players = r?.phase==='revealed' ? [...model.players].sort((a,b)=>b.total-a.total) : model.players;
  const roomPlayers = players.map(p =>
    $('li','row between',$('div','row',text('span',[...p.name][0].toLocaleUpperCase('de'),'badge'),
    $('span','name',p.name+(p.id===model.you?' (du)':''),p.id===r?.focus?' · Fokus':'')),
    text('span',r ? (r.phase==='playing' ? (p.ready?'✓ Fertig':'Offen') : p.total+' Pkt.') : 'Dabei','pill'+(p.ready?' live':''))));
  const card = $('aside','card stack',text('h2',r?.phase==='revealed'?'Zwischenstand':r?'Spielrunde':'Wer spielt mit?'),$('ul','roster',...roomPlayers));
  if (!r) {
    const link=document.createElement('input'); Object.assign(link,{id:'invite-link',value:inviteUrl(),readOnly:true,hidden:true}); link.setAttribute('aria-label','Einladungslink');
    card.append($('div','row',button('Einladen',()=>share()),button('Link kopieren',()=>share(true),'secondary')),
      link,text('small','Raumcode: '+code+' · Beitritt bis zum Start der ersten Runde.'));
  }
  return card;
}
function select(label, options, val, change) {
  const sel=$('select','',...options.map(([v,t])=>Object.assign(text('option',t),{value:v})));
  sel.value=val; sel.onchange=()=>change(Number(sel.value));
  return $('label','',label,sel);
}
function controls() {
  if (!model.isHost) return $('section','card stack',text('h2',model.round?'Kurze Pause':'Gleich geht’s los'),text('p','Der Host startet die nächste Runde.','muted'));
  const r=model.round;
  const enough=model.players.length>=2;
  const b=button(r?'Nächste Runde':'Runde starten',
    ()=>operate(base()+'/start',{round:r?.n??0,depth:settings.depth,timer:settings.timer,pools:[...settings.pools]}));
  b.disabled=!enough;
  const fields=$('fieldset','',text('legend','Fragenstapel'),$('div','row',...Object.entries(labels).map(([id,label])=>{
    const i=Object.assign(document.createElement('input'),{type:'checkbox',checked:settings.pools.has(id)});
    i.onchange=()=> i.checked ? settings.pools.add(id) : settings.pools.delete(id);
    return $('label','check',i,label);
  })));
  const custom=$('details','',text('summary','Eigene Frage hinzufügen ('+model.customCount+')'),
    form([input('Frage','question','z. B. Was würdest du mitnehmen?',100),input('Links','optionA','Eine Kamera',50),input('Rechts','optionB','Ein Fernglas',50)],
    'Frage für diesen Raum speichern',data=>operate(base()+'/question',data)));
  const okClose = confirmClose ?
    $('div','stack-sm',text('small','Löscht auch alle Namen, Antworten und Punkte dieses Raums.'),
      $('div','row',button('Endgültig schließen',()=>operate(base()+'/close',{}),'secondary danger'),
        button('Abbrechen',()=>{confirmClose=false;render();},'quiet'))) :
    $('div','row',button('Raum schließen',()=>{confirmClose=true;render();},'quiet danger'));
  return $('section','card stack',text('h2',r?'Nächste Runde':'Spiel vorbereiten'),
    $('div','settings',select('Ebenen',[2,3,4,5,6].map(v=>[v,String(v)]),settings.depth,v=>settings.depth=v),
      select('Timer',[[0,'Aus'],[30,'30 Sek.'],[60,'60 Sek.'],[90,'90 Sek.'],[120,'2 Min.']],settings.timer,v=>settings.timer=v)),
    fields,b,!enough?text('small','Sobald jemand beitritt, kannst du starten.'):null,custom,okClose);
}
function trace(p, depth) {
  let col=0;
  return Array.from({length:depth},(_,row)=>{const index=row*(row+1)/2+col;if(p[row]==='R') col++;return {index,col};});
}
function board(r, myPath, truth) {
  const mine=trace(myPath,r.depth).slice(0,Math.min(myPath.length+1,r.depth));
  const theirs=truth?trace(truth,r.depth):[];
  const output=$('div','board');output.setAttribute('aria-hidden','true');
  for(let row=0;row<r.depth;row++){
    const line=$('div','board-row');
    for(let col=0;col<=row;col++){
      const index=row*(row+1)/2+col, ours=mine[row]?.index===index;
      const isTruth=theirs[row]?.index===index;
      const cls=(ours?(row<myPath.length?' done':' current'):'')+(isTruth?' truth':'');
      line.append(text('span',isTruth?'◆':ours?(row<myPath.length?'✓':'●'):'·','tile'+cls));
    }
    output.append(line);
  }
  return output;
}
function timerText() {
  const el=document.querySelector('#clock'); if(!el||model?.round?.end==null) return;
  const t=Math.max(0,Math.ceil((model.round.end-Date.now()-clockOffset)/1000));
  el.textContent=t ? Math.floor(t/60)+':'+String(t%60).padStart(2,'0') : 'Zeit um';
}
function choose(c) {
  const r=model.round;
  if (pending || r.own || path.length>=r.depth) return;
  path+=c; space(roundKey,path); render();
  main.querySelector('.prompt, #lock')?.focus({preventScroll:true});
}
function playing() {
  const r=model.round, focus=model.players.find(p=>p.id===r.focus);
  const own=r.own??path;
  const stage=$('section','card stack');
  const caption = r.focus===model.you?'Du bist im Fokus. Antworte für dich.':'Was würde '+focus.name+' wählen?';
  stage.append($('div','row between',text('span',caption,'pill live'),r.end ? Object.assign(text('span','','pill clock'),{id:'clock'}):null),
    board(r,own,null));
  if (r.own) {
    stage.append(text('h2','Antwort eingeloggt'),text('p','Sobald alle fertig sind, wird aufgelöst. Du kannst diese Seite offen lassen.','muted'));
  } else if (path.length===r.depth) {
    const lock=button('Pfad einloggen',()=>operate(base()+'/submit',{round:r.n,path})); lock.id='lock';
    stage.append(text('h2','Pfad fertig'),text('p','Wenn du ihn einloggst, ist deine Antwort fest.','muted'),lock);
  } else {
    const card=r.cards[trace(path,r.depth)[path.length].index];
    const title=text('h2',card.question,'prompt');title.tabIndex=-1;
    const a=button('',()=>choose('L'),'choice'),b=button('',()=>choose('R'),'choice');
    a.append(text('span','Links'),document.createTextNode(card.optionA));
    b.append(text('span','Rechts'),document.createTextNode(card.optionB));
    stage.append(text('div','Ebene '+(path.length+1)+' / '+r.depth,'eyebrow'),title,$('div','choices',a,b));
  }
  if (!r.own && path) stage.append($('div','row',button('Letzte Wahl ändern',()=>{path=path.slice(0,-1);space(roundKey,path);render();main.querySelector('.prompt')?.focus({preventScroll:true});},'quiet')));
  if (model.isHost && model.players.some(p=>p.id===r.focus && p.ready) && model.players.some(p=>!p.ready)) {
    const details=$('details','',text('summary','Vorzeitig auflösen'),text('p','Fehlende Tipps zählen als 0 Punkte.','muted'),
      button('Jetzt auflösen',()=>operate(base()+'/reveal',{round:r.n}),'secondary'));
    stage.append(details);
  }
  return stage;
}
function revealed() {
  const r=model.round, result=r.result, focus=model.players.find(p=>p.id===r.focus);
  const stage=$('section','card stack',text('h2','Auflösung'),board(r,r.own??'',result.truth));
  if (result.truth) {
    const choices=trace(result.truth,r.depth).map(({index},i)=>{
      const card=r.cards[index];
      return $('li','',card.question+': ',text('strong',result.truth[i]==='L'?card.optionA:card.optionB));
    });
    stage.append(text('h3',focus.name+' hat gewählt'),$('ol','trace',...choices));
  } else stage.append(text('p','Die Person im Fokus hat keinen Pfad abgegeben. Diese Runde zählt nicht.','muted'));
  const rank=[...result.guesses].sort((a,b)=>b.points-a.points);
  stage.append(text('h3','Tipps dieser Runde'),$('ul','results',...rank.map(g=>{
    const p=model.players.find(v=>v.id===g.id);
    return $('li','row between',text('span',p.name+(p.id===model.you?' (du)':''),'name'),
      text('small',g.submitted ? (g.matches===null?'Keine Wertung':g.exact?'Genauer Pfad':g.matches+'/'+r.depth+' gleiche Richtungen'):'Nicht abgegeben'),
      text('strong',g.points+' Pkt.'));
  })));
  stage.append(text('small','Ein Punkt je gleicher Links-/Rechts-Wahl, plus so viele Bonuspunkte wie Ebenen bei exakt gleichem Pfad.'));
  return stage;
}
function render() {
  const r=model?.round;
  leave.hidden=!code;
  if (!code) main.replaceChildren(home());
  else if (!model) main.replaceChildren(joinMode ? inviteEntry() : heading('Friends Pyramid','Raum wird geladen'));
  else if (!r) main.replaceChildren(heading('Lobby',model.title),$('div','grid',roster(),controls()));
  else if(r.phase==='playing') main.replaceChildren(heading('Runde '+r.n,model.title),$('div','play-layout',playing(),roster()));
  else main.replaceChildren(heading('Runde '+r.n+' · Aufgelöst',model.title),$('div','play-layout',revealed(),$('div','stack',roster(),controls())));
  timerText();
}
function accept(state, force=false) {
  clockOffset=state.now-Date.now();
  const oldPhase=model?.round?.phase, oldRound=model?.round?.n;
  model=state;
  const newKey='path:'+code+':'+(model.round?.n??0);
  if (roundKey!==newKey) {
    if (roundKey) space(roundKey,null);
    roundKey=newKey; path=space(roundKey)??'';
    if (!/^[LR]*$/.test(path) || path.length>(model.round?.depth??0)) path='';
  }
  if (state.round?.own) {path=state.round.own;space(roundKey,null);}
  const next=JSON.stringify({...model,now:0});
  if (force||next!==signature) {
    const priorForm=force ? null : main.querySelector('details[open] form');
    const values=priorForm ? Object.fromEntries(new FormData(priorForm)) : null;
    signature=next;render();
    if(values){
      const f=main.querySelector('details form');
      if(f){f.closest('details').open=true;for(const [k,v] of Object.entries(values)) if(f.elements[k]) f.elements[k].value=v;}
    }
    if(oldPhase!==state.round?.phase||oldRound!==state.round?.n) focusHeading();
  }
}
async function operate(url,data,enter=false) {
  if (pending) return; pending=true;
  const revision=++generation;
  const focused=document.activeElement;
  const submitter=focused instanceof HTMLButtonElement ? focused : null;
  if (submitter) submitter.disabled=true;
  try {
    const state=await request(url,data);
    if(generation!==revision) return;
    status('');
    if(state.closed){space('recent',null);goHome();status('Der Raum wurde gelöscht.');return;}
    if(enter){ code=state.code; space('recent',code);history.replaceState(null,'','/#raum='+code);joinMode=false; }
    confirmClose=false;
    accept(state,true);
    if(enter)focusHeading();
  } catch(e) { if(generation===revision) status(e.message,e.network); }
  finally {pending=false;if(submitter?.isConnected)submitter.disabled=false;}
}
async function poll() {
  if(!code||pending||joinMode||tickBusy||document.visibilityState==='hidden')return;
  tickBusy=true;const revision=generation;
  try {
    const next=await request(base());
    if(generation!==revision||pending)return;
    if(banner==='network')status('');
    accept(next);
  } catch(e) {
    if(generation!==revision||pending)return;
    if(e.status===401){model=null; joinMode=true; render(); focusHeading();}
    else if(e.status===404){space('recent',null);goHome();status(e.message);}
    else status(e.message,e.network);
  } finally {tickBusy=false;}
}
function navigate(value) {
  generation++;
  code=value; model=null; signature=''; joinMode=false; confirmClose=false; path=''; roundKey='';
  settings={depth:3,timer:0,pools:new Set(['basic'])};
  history.replaceState(null,'','/#raum='+code); status(''); render(); poll();
}
function syncLocation() {
  const entered=new URLSearchParams(location.hash.slice(1)).get('raum');
  if(entered&&codeRe.test(entered))navigate(entered);else goHome(false);
}
window.addEventListener('hashchange',syncLocation);
window.addEventListener('online',poll);
document.addEventListener('visibilitychange',poll);
setInterval(poll,1300);
setInterval(timerText,250);
syncLocation();
if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});
