const pageEl = document.querySelector('.page');
const teamId = pageEl?.dataset.team;
const playerId = pageEl?.dataset.player;
const defaultDepth = Number(pageEl?.dataset.defaultDepth || 3);
const maxDepth = Number(pageEl?.dataset.maxDepth || 3);
const defaultTimer = Number(pageEl?.dataset.defaultTimer || 0);
const timerOptions = pageEl?.dataset.timers ? JSON.parse(pageEl.dataset.timers) : [0];
const poolMeta = pageEl?.dataset.pools ? JSON.parse(pageEl.dataset.pools) : [];
const poolLabelMap = Object.fromEntries(poolMeta.map(p => [p.key, p.label]));
const roundHistoryEl = document.getElementById('round-history');
let pollTimer;
let lastServerNow = Math.floor(Date.now() / 1000);
let currentPath = [];
let currentPyramidKey = '';
let preferredView = 'round';
let redirectedToPyramid = false;
let autoNextTimer = null;
const colorPalette = ['#ef4444', '#22c55e', '#3b82f6', '#f97316', '#a855f7', '#14b8a6', '#f59e0b', '#e11d48'];

function colorForPlayer(id) {
    let hash = 0;
    for (let i = 0; i < id.length; i++) {
        hash = (hash << 5) - hash + id.charCodeAt(i);
        hash |= 0;
    }
    return colorPalette[Math.abs(hash) % colorPalette.length];
}

function apiPost(action, body = {}) {
    const form = new FormData();
    form.append('team_id', teamId);
    form.append('action', action);
    Object.entries(body).forEach(([k, v]) => {
        if (Array.isArray(v)) {
            v.forEach(item => form.append(k, item));
        } else {
            form.append(k, v);
        }
    });
    return fetch('api/action.php', { method: 'POST', body: form, headers: PlayerIdentity.headers(teamId) })
        .then(r => r.json());
}

function showConnectionProblem(text) {
    let el = document.getElementById('connection-problem');
    if (!el) {
        el = document.createElement('p');
        el.id = 'connection-problem';
        el.className = 'error';
        pageEl?.prepend(el);
    }
    el.textContent = text || '';
    el.classList.toggle('hidden', !text);
}

function fetchState() {
    if (!teamId) return;
    fetch(`api/state.php?team_id=${encodeURIComponent(teamId)}`, { headers: PlayerIdentity.headers(teamId) })
        .then(r => r.json())
        .then(data => {
            if (data.error) {
                showConnectionProblem('Du bist gerade nicht angemeldet. Öffne bitte deinen Rückkehr-Link erneut.');
                return;
            }
            showConnectionProblem('');
            lastServerNow = data.now || Math.floor(Date.now() / 1000);
            updateUi(data.lobby || {});
        })
        .catch(() => showConnectionProblem('Keine Verbindung zum Server. Es wird weiter versucht.'));
}

function levelPositionForIndex(idx) {
    let level = 0;
    let remaining = idx;
    while (remaining >= level + 1) {
        remaining -= (level + 1);
        level++;
    }
    return { level, position: remaining };
}

function possiblePaths(level, rights) {
    const results = [];
    const walk = (pos, r, path) => {
        const remaining = level - pos;
        if (remaining < rights - r) return;
        if (pos === level) {
            if (r === rights) results.push(path);
            return;
        }
        if (remaining - 1 >= rights - r) {
            walk(pos + 1, r, [...path, 'L']);
        }
        if (r < rights) {
            walk(pos + 1, r + 1, [...path, 'R']);
        }
    };
    walk(0, 0, []);
    return results;
}

function possiblePathsForIndex(idx) {
    const { level, position } = levelPositionForIndex(idx);
    return possiblePaths(level, position);
}

function pathLabelFromOptions(options, empty = '—') {
    if (!options.length) return empty;
    if (options.length === 1) return options[0].join(' / ');
    const labels = options.map(path => path.join(' / '));
    if (labels.length <= 2) return labels.join(' oder ');
    return `${labels.slice(0, 2).join(' oder ')} …`;
}

function nodeIndex(path) {
    const level = path.length;
    const rights = path.filter(step => step === 'R').length;
    return ((level * (level + 1)) / 2) + rights;
}

function pathLabel(path, empty = '—') {
    return path && path.length ? path.join(' / ') : empty;
}

function groupByLevel(pyramid) {
    const levels = [];
    const depth = pyramid.depth || 0;
    const nodes = pyramid.nodes || [];
    for (let level = 0; level < depth; level++) {
        const start = (level * (level + 1)) / 2;
        const count = level + 1;
        levels.push(nodes.slice(start, start + count));
    }
    return levels;
}

function buildPyramidGrid(pyramid) {
    const levels = groupByLevel(pyramid);
    return levels.map((levelNodes, idx) => {
        const level = idx + 1;
        const cards = levelNodes.map(node => `<div class="pyramid-card" data-node-id="${node.id}">` +
            `<div class="muted">Pfad ${pathLabelFromOptions(possiblePathsForIndex(node.id || 0))}</div>` +
            `<div class="question">${node.question || ''}</div>` +
            '<div class="option-row">' +
            `<div class="option left"><small>Links</small>${node.optionA || ''}</div>` +
            `<div class="option right"><small>Rechts</small>${node.optionB || ''}</div>` +
            '</div></div>').join('');
        return `<div class="pyramid-row" data-level="${level}" style="--columns:${levelNodes.length}">${cards}</div>`;
    }).join('');
}

function anchorPoints(cardEl, containerRect) {
    const rect = cardEl.getBoundingClientRect();
    const left = { x: rect.left + rect.width * 0.25 - containerRect.left, y: rect.bottom - containerRect.top - rect.height * 0.15 };
    const right = { x: rect.left + rect.width * 0.75 - containerRect.left, y: rect.bottom - containerRect.top - rect.height * 0.15 };
    const top = { x: rect.left + rect.width / 2 - containerRect.left, y: rect.top - containerRect.top - 6 };
    return { left, right, top };
}

function drawPathLines(container, pyramid, answersByPlayer, highlightPlayerId = null) {
    const svg = container.querySelector('.pyramid-lines');
    const grid = container.querySelector('.pyramid-grid');
    if (!svg || !grid) return;
    const containerRect = grid.getBoundingClientRect();
    svg.setAttribute('width', containerRect.width);
    svg.setAttribute('height', containerRect.height);
    svg.setAttribute('viewBox', `0 0 ${containerRect.width} ${containerRect.height}`);
    const nodeEls = {};
    grid.querySelectorAll('.pyramid-card').forEach(card => {
        const id = Number(card.dataset.nodeId);
        nodeEls[id] = card;
    });
    const paths = Object.entries(answersByPlayer || {});
    const lines = paths.map(([pid, path]) => {
        if (!Array.isArray(path) || !path.length) return '';
        let idx = 0;
        let currentCard = nodeEls[idx];
        if (!currentCard) return '';
        const points = [];
        for (let i = 0; i < path.length; i++) {
            const choice = path[i];
            const anchors = anchorPoints(currentCard, containerRect);
            const from = choice === 'L' ? anchors.left : anchors.right;
            points.push(from);
            const { level, position } = levelPositionForIndex(idx);
            const childLevel = level + 1;
            const childPos = position + (choice === 'R' ? 1 : 0);
            const childIdx = ((childLevel * (childLevel + 1)) / 2) + childPos;
            const childCard = nodeEls[childIdx];
            if (!childCard || i === path.length - 1) {
                points.push({ x: from.x, y: from.y + 14 });
                break;
            }
            const childAnchors = anchorPoints(childCard, containerRect);
            points.push(childAnchors.top);
            idx = childIdx;
            currentCard = childCard;
        }
        if (!points.length) return '';
        const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
        const color = pid === highlightPlayerId ? 'var(--accent)' : colorForPlayer(pid);
        const strokeWidth = pid === highlightPlayerId ? 3 : 2;
        return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="0.95" />`;
    }).join('');
    svg.innerHTML = lines;
}

function legendHtml(players = [], answersByPlayer = {}, highlightPlayerId = null) {
    if (!players.length) return '';
    return `<div class="pyramid-legend">${players.map(p => {
        const color = p.player_id === highlightPlayerId ? 'var(--accent)' : colorForPlayer(p.player_id);
        const choiceLabel = pathLabel(answersByPlayer[p.player_id] || []);
        const tag = p.player_id === highlightPlayerId ? ' (Wahrheit)' : '';
        return `<div class="legend-item"><span class="legend-dot" style="background:${color}"></span><strong>${SafeText.nameSlot(p.player_id)}${tag}</strong><span class="muted">${choiceLabel}</span></div>`;
    }).join('')}</div>`;
}

function renderPyramidForm(pyramid, activePlayerId, existingPath = [], players = []) {
    const container = document.getElementById('pyramid-form');
    if (!pyramid) { container.innerHTML = '<p>Keine Pyramide geladen.</p>'; return; }
    const depth = pyramid.depth;
    const nodes = pyramid.nodes;
    const pyramidKey = `${depth}:${nodes.map(n => `${n.question}|${n.optionA}|${n.optionB}`).join('|')}`;
    if (pyramidKey !== currentPyramidKey) {
        currentPyramidKey = pyramidKey;
        currentPath = [];
    }
    const submittedPath = existingPath.length ? [...existingPath] : [];
    let path = submittedPath.length ? [...submittedPath] : [...currentPath];

    function render() {
        const targetName = activePlayerId ? SafeText.nameSlot(activePlayerId) : 'die aktive Person';
        let html = `<p class="pill info answering-for">Du antwortest gerade für ${targetName}.</p>`;
        html += `<p class="muted">Tippe dich durch die Ebenen und denke an die Antwort der aktiven Person – und antworte so wie du denkst, dass ${targetName} antworten wird.</p>`;
        for (let level = 0; level < depth; level++) {
            if (level > path.length) break;
            const idx = nodeIndex(path.slice(0, level));
            const card = nodes[idx];
            if (!card) continue;
            const choice = path[level];
            html += `<div class="card level"><div class="question">${card.question}</div>`;
            html += `<div class="options">`;
            html += `<button type="button" data-level="${level}" data-val="L" class="choice ${choice === 'L' ? 'active' : ''}" ${submittedPath.length ? 'disabled' : ''}>${card.optionA}</button>`;
            html += `<button type="button" data-level="${level}" data-val="R" class="choice ${choice === 'R' ? 'active' : ''}" ${submittedPath.length ? 'disabled' : ''}>${card.optionB}</button>`;
            html += `</div></div>`;
        }
        const pathLabel = path.length ? `Aktueller Pfad: ${path.join(' / ')}` : 'Noch keine Auswahl';
        container.innerHTML = html + `<div class="status muted">${pathLabel}</div><button id="submit-path" class="primary full">Antworten abschicken</button>`;
        SafeText.fillNames(container, players);
        if (!submittedPath.length) {
            container.querySelectorAll('.choice').forEach(btn => {
                btn.addEventListener('click', () => {
                    const lvl = Number(btn.dataset.level);
                    const val = btn.dataset.val;
                    path[lvl] = val;
                    path = path.slice(0, lvl + 1);
                    currentPath = [...path];
                    render();
                });
            });
            container.querySelector('#submit-path').addEventListener('click', () => {
                if (path.length !== depth) {
                    alert('Bitte jede Ebene beantworten.');
                    return;
                }
                currentPath = [...path];
                apiPost('submit_answers', { path: path.join('') }).then(fetchState);
            });
        } else {
            container.querySelector('#submit-path').setAttribute('disabled', 'disabled');
        }
    }
    render();
}

function renderReveal(lobby) {
    const wrap = document.getElementById('reveal-summary');
    const state = lobby.game_state;
    const depth = state.pyramid?.depth || 0;
    const truth = state.answers_by_player[state.active_player_id] || [];
    const pyramid = state.pyramid || {};
    const players = lobby.players || [];
    const answers = state.answers_by_player || {};
    const grid = buildPyramidGrid(pyramid);
    let html = `<h2>Auflösung</h2>`;
    html += `<p>Aktive Person: ${SafeText.nameSlot(state.active_player_id)}</p>`;
    html += `<p class="muted">Wahrheitspfad: ${pathLabel(truth, 'keine Angabe')} (${truth.length}/${depth})</p>`;
    html += `<div class="pyramid-visual"><div class="pyramid-grid">${grid}</div><svg class="pyramid-lines"></svg></div>`;
    html += legendHtml(players, answers, state.active_player_id);
    html += '<div class="levels">';
    for (let level = 0; level < depth; level++) {
        const idx = nodeIndex(truth.slice(0, level));
        const card = pyramid.nodes?.[idx] || {};
        const truthChoice = truth[level];
        const truthLabel = truthChoice === 'L' ? card.optionA : truthChoice === 'R' ? card.optionB : 'Keine Angabe';
        html += `<div class="level-block"><div class="question">Frage ${level + 1}: ${card.question || ''}</div>`;
        html += `<div class="truth">Aktive Person: <strong>${truthLabel}</strong></div>`;
        html += '<div class="guesses">';
        lobby.players.filter(p => p.player_id !== state.active_player_id).forEach(p => {
            const path = answers[p.player_id] || [];
            const choice = path[level];
            const label = choice === 'L' ? card.optionA : choice === 'R' ? card.optionB : 'Offen';
            const same = choice === truthChoice;
            html += `<div class="pill guess ${same ? 'match' : 'miss'}">${SafeText.nameSlot(p.player_id)}: ${label || '—'}</div>`;
        });
        html += '</div></div>';
    }
    html += '</div>';
    html += '<div class="scores">';
    Object.entries(state.scores || {}).forEach(([pid, score]) => {
        html += `<div class="score-card"><div>${SafeText.nameSlot(pid)}</div>`;
        const path = answers[pid] || [];
        html += `<div>Pfad: ${pathLabel(path)}</div>`;
        html += `<div>Übereinstimmungen: ${score.matches} / ${depth}</div>`;
        html += `<div>${score.leaf ? 'Endblatt getroffen' : 'Anderes Blatt'}</div>`;
        html += `<strong>Punkte: ${score.points}</strong></div>`;
    });
    html += '</div>';
    wrap.innerHTML = html;
    SafeText.fillNames(wrap, players);
    requestAnimationFrame(() => drawPathLines(wrap.querySelector('.pyramid-visual'), pyramid, answers, state.active_player_id));
}

function renderScoreboard(lobby) {
    const wrap = document.getElementById('scoreboard');
    if (!wrap) return;
    const totals = lobby.game_state?.totals || {};
    if (!Object.keys(totals).length) {
        wrap.textContent = 'Noch keine Punkte gesammelt.';
        wrap.classList.add('muted');
        return;
    }
    wrap.classList.remove('muted');
    const rows = Object.entries(totals)
        .map(([pid, points]) => ({ pid, points }))
        .sort((a, b) => b.points - a.points);
    wrap.innerHTML = rows.map(r => `<div class="score-row"><span>${SafeText.nameSlot(r.pid)}</span><strong>${r.points} Punkte</strong></div>`).join('');
    SafeText.fillNames(wrap, lobby.players);
}

function buildRoundHistory(lobby) {
    const history = (lobby.round_history || []).map((round, idx) => ({
        ...round,
        round_index: round.round_index ?? idx,
        phase: round.phase || 'ROUND_REVEAL',
    }));
    const current = lobby.game_state || {};
    if (current.pyramid) {
        const matchIdx = history.findIndex(r => (r.round_index === (current.round_index ?? 0)) && (r.started_at === (current.started_at ?? null)));
        const merged = {
            ...current,
            round_index: current.round_index ?? 0,
            phase: current.phase || 'ROUND_ACTIVE',
        };
        if (matchIdx >= 0) {
            history[matchIdx] = { ...history[matchIdx], ...merged };
        } else {
            history.unshift(merged);
        }
    }
    return history.sort((a, b) => (b.started_at || 0) - (a.started_at || 0));
}

function roundPhaseLabel(round) {
    if (round.phase === 'ROUND_ACTIVE') return 'Läuft';
    if (round.phase === 'ROUND_REVEAL') return 'Auflösung';
    return 'Abgeschlossen';
}

function renderRoundHistory(lobby) {
    if (!roundHistoryEl) return;
    const rounds = buildRoundHistory(lobby);
    if (!rounds.length) {
        roundHistoryEl.innerHTML = `<p class="muted">Noch keine Runde gespielt.</p><p><a class="button-link secondary" href="pyramid.php?team=${encodeURIComponent(teamId)}">Archiv & Pyramide öffnen</a></p>`;
        return;
    }
    const activeRound = rounds.find(r => r.phase === 'ROUND_ACTIVE');
    const latestFinished = rounds.find(r => r.phase !== 'ROUND_ACTIVE');
    const introParts = [];
    if (activeRound) {
        introParts.push(`Aktive Runde: ${activeRound.round_index + 1}`);
    } else {
        introParts.push('Keine aktive Runde.');
    }
    if (latestFinished) {
        introParts.push(`Letzte Ergebnisse: Runde ${latestFinished.round_index + 1}`);
    }
    const items = rounds.map(round => {
        const status = roundPhaseLabel(round);
        return `<div class="history-row ${round.phase === 'ROUND_ACTIVE' ? 'ongoing' : ''}">
            <div>
                <strong>Runde ${round.round_index + 1}</strong>
                <div class="muted">${status}${round.active_player_id ? ' · Aktiv: ' + SafeText.nameSlot(round.active_player_id) : ''}</div>
            </div>
            <div class="actions">
                <a class="button-link secondary" href="pyramid.php?team=${encodeURIComponent(teamId)}&round=${round.round_index}">Ansehen</a>
            </div>
        </div>`;
    }).join('');
    roundHistoryEl.innerHTML = `<p class="muted">${introParts.join(' ')}</p>${items}<p><a class="button-link secondary" href="pyramid.php?team=${encodeURIComponent(teamId)}">Gesamtpyramide öffnen</a></p>`;
    SafeText.fillNames(roundHistoryEl, lobby.players);
}

function selectedPoolLabels(pools) {
    if (!pools || !pools.length) return 'Standard';
    return pools.map(k => poolLabelMap[k] || k).join(', ');
}

// Someone who comes back with the team password (e.g. on a borrowed phone) is announced to
// everybody for a while, so a takeover cannot go unnoticed. Names are set as text, not HTML.
const NOTICE_SECONDS = 15 * 60;

function renderNotices(lobby) {
    const el = document.getElementById('notices');
    if (!el) return;
    const recent = (lobby.notices || []).filter(n => n.type === 'rejoin' && lastServerNow - n.at < NOTICE_SECONDS);
    el.replaceChildren(...recent.map(n => {
        const p = document.createElement('p');
        p.className = 'pill';
        p.textContent = `${n.name} ist neu beigetreten`;
        return p;
    }));
}

function updateUi(lobby) {
    if (!lobby || !lobby.game_state) return;
    renderNotices(lobby);
    const phase = lobby.game_state.phase;
    const forceLobby = phase === 'LOBBY_WAITING';
    const lobbyVisible = forceLobby || preferredView === 'lobby';
    document.getElementById('lobby-view').classList.toggle('hidden', !lobbyVisible);
    document.getElementById('round-view').classList.toggle('hidden', lobbyVisible || phase !== 'ROUND_ACTIVE');
    document.getElementById('reveal-view').classList.toggle('hidden', lobbyVisible || phase !== 'ROUND_REVEAL');

    const lobbyButton = document.getElementById('view-lobby');
    const roundButton = document.getElementById('view-round');
    if (lobbyButton) {
        lobbyButton.classList.toggle('nav-active', lobbyVisible);
    }
    if (roundButton) {
        const roundVisible = !lobbyVisible && (phase === 'ROUND_ACTIVE' || phase === 'ROUND_REVEAL');
        roundButton.classList.toggle('nav-active', roundVisible);
        roundButton.disabled = forceLobby;
    }

    const playerList = document.getElementById('players');
    playerList.innerHTML = lobby.players.map(p => `<div class="pill ${p.is_host ? 'host' : ''}">${SafeText.nameSlot(p.player_id)}</div>`).join('');
    SafeText.fillNames(playerList, lobby.players);

    if (phase === 'ROUND_ACTIVE') {
        const meta = document.getElementById('round-meta');
        const timer = Number(lobby.game_state.timer_seconds || 0);
        const startedAt = Number(lobby.game_state.started_at || 0);
        const remaining = timer ? Math.max(0, timer - (lastServerNow - startedAt)) : null;
        const timerLabel = timer ? `${remaining}s verbleibend` : 'Kein Timer aktiv';
        const activeId = lobby.game_state.active_player_id;
        meta.innerHTML = `<h2>Runde ${lobby.game_state.round_index + 1}</h2><p>Aktiv: ${SafeText.nameSlot(activeId)}</p><p class="muted">Alle tippen gleichzeitig, niemand sieht die anderen bis zur Auflösung.</p><p class="muted">Pools: ${selectedPoolLabels(lobby.game_state.selected_pools)}</p><p class="pill timer">${timerLabel}</p>`;
        SafeText.fillNames(meta, lobby.players);
        const existingPath = lobby.game_state.answers_by_player[playerId] || [];
        renderPyramidForm(lobby.game_state.pyramid, activeId, existingPath, lobby.players);
        const finishedIds = Object.keys(lobby.game_state.finished || {});
        const waiting = lobby.players.filter(p => !finishedIds.includes(p.player_id)).map(p => p.name);
        const finished = finishedIds.length;
        const statusText = `${finished} / ${lobby.players.length} fertig${waiting.length ? ' – wartet auf: ' + waiting.join(', ') : ''}`;
        document.getElementById('round-status').innerText = statusText;
    }
    if (phase !== 'ROUND_REVEAL' && autoNextTimer) {
        clearTimeout(autoNextTimer);
        autoNextTimer = null;
    }
    if (phase === 'ROUND_REVEAL') {
        renderReveal(lobby);
        const allFinished = Object.keys(lobby.game_state.finished || {}).length === lobby.players.length;
        if (playerId && lobby.players.find(p => p.player_id === playerId)?.is_host && allFinished && !autoNextTimer) {
            autoNextTimer = setTimeout(() => {
                startNextRound();
            }, 15000);
        }
    }
    renderScoreboard(lobby);
    renderRoundHistory(lobby);
}

function startNextRound() {
    if (autoNextTimer) {
        clearTimeout(autoNextTimer);
        autoNextTimer = null;
    }
    const depth = Number(document.getElementById('next-depth')?.value || defaultDepth);
    const timer = Number(document.getElementById('next-timer')?.value || defaultTimer);
    const pools = Array.from(document.querySelectorAll('#next-form input[name="pools[]"]:checked')).map(el => el.value);
    apiPost('next_round', { depth, timer, 'pools[]': pools }).then(resp => {
        if (resp.error) alert(resp.error);
        fetchState();
    });
}

function wireButtons() {
    const getSelectedPools = (form) => {
        if (!form) return [];
        return Array.from(form.querySelectorAll('input[name="pools[]"]:checked')).map(el => el.value);
    };
    const wireLinkControls = (linkId, copyId, toggleId) => {
        const linkEl = document.getElementById(linkId);
        const copyBtn = document.getElementById(copyId);
        const toggleBtn = document.getElementById(toggleId);
        if (copyBtn && linkEl) {
            copyBtn.addEventListener('click', async () => {
                const linkText = linkEl.dataset.link || linkEl.textContent || '';
                if (!linkText) return;
                try {
                    if (navigator.clipboard?.writeText && window.isSecureContext) {
                        await navigator.clipboard.writeText(linkText);
                    } else {
                        const helper = document.createElement('textarea');
                        helper.value = linkText;
                        helper.setAttribute('readonly', 'readonly');
                        helper.style.position = 'absolute';
                        helper.style.left = '-9999px';
                        document.body.appendChild(helper);
                        helper.focus();
                        helper.select();
                        helper.setSelectionRange(0, helper.value.length);
                        const success = document.execCommand('copy');
                        document.body.removeChild(helper);
                        if (!success) throw new Error('copy-failed');
                    }
                    const original = copyBtn.textContent;
                    copyBtn.textContent = '✓';
                    setTimeout(() => {
                        copyBtn.textContent = original;
                    }, 1200);
                } catch (err) {
                    alert('Konnte den Link nicht kopieren.');
                }
            });
        }
        if (toggleBtn && linkEl) {
            toggleBtn.addEventListener('click', () => {
                const visible = linkEl.dataset.visible === '1';
                linkEl.dataset.visible = visible ? '0' : '1';
                linkEl.textContent = visible ? '••••••••••' : (linkEl.dataset.link || '');
                toggleBtn.textContent = visible ? '👁️' : '🙈';
            });
        }
    };
    wireLinkControls('invite-link', 'copy-invite', 'toggle-invite');
    wireLinkControls('return-link', 'copy-return', 'toggle-return');
    const start = document.getElementById('start-game');
    if (start) start.addEventListener('click', () => {
        const depth = Number(document.getElementById('depth-select')?.value || defaultDepth);
        const timer = Number(document.getElementById('timer-select')?.value || defaultTimer);
        const pools = getSelectedPools(document.getElementById('start-form'));
        apiPost('start_game', { depth, timer, 'pools[]': pools }).then(resp => {
            if (resp.error) alert(resp.error);
            fetchState();
        });
    });
    const next = document.getElementById('next-round');
    if (next) next.addEventListener('click', () => {
        if (autoNextTimer) {
            clearTimeout(autoNextTimer);
            autoNextTimer = null;
        }
        startNextRound();
    });
    const force = document.getElementById('force-reveal');
    if (force) force.addEventListener('click', () => apiPost('force_reveal').then(fetchState));

    const lobbyViewBtn = document.getElementById('view-lobby');
    if (lobbyViewBtn) {
        lobbyViewBtn.addEventListener('click', () => {
            preferredView = 'lobby';
            fetchState();
        });
    }
    const roundViewBtn = document.getElementById('view-round');
    if (roundViewBtn) {
        roundViewBtn.addEventListener('click', () => {
            preferredView = 'round';
            fetchState();
        });
    }

    const addQuestion = document.getElementById('add-question');
    if (addQuestion) addQuestion.addEventListener('submit', (e) => {
        e.preventDefault();
        const data = new FormData(addQuestion);
        apiPost('add_question', Object.fromEntries(data.entries())).then(resp => {
            if (resp.error) alert(resp.error); else alert('Gespeichert');
        });
    });

}

function setupPlayerIdentity() {
    // A token handed over by the server (first join, rejoin, first token of an old lobby).
    const fresh = pageEl?.dataset.newToken;
    if (fresh) {
        PlayerIdentity.store(teamId, fresh);
        pageEl.removeAttribute('data-new-token');
    }
    // The return link carries the token as fragment; it is built here because the server
    // only keeps a hash.
    const returnEl = document.getElementById('return-link');
    if (returnEl && teamId) {
        returnEl.dataset.link = PlayerIdentity.returnLink(returnEl.dataset.link || '', teamId);
    }
}

window.addEventListener('load', () => {
    setupPlayerIdentity();
    wireButtons();
    fetchState();
    pollTimer = setInterval(fetchState, 2000);
});
