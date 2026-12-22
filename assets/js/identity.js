// Player identity on the client: the player token lives in the browser (localStorage),
// travels in the return link as URL fragment (#pt=...; fragments are never sent to the
// server, so they stay out of access logs and Referer headers) and is sent to the API in
// the X-Player-Token header. The token is a credential: never log it, never put it in a
// query string or a visible message.
const PlayerIdentity = (() => {
    const STORAGE_PREFIX = 'pyramid.playerToken.';
    const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

    function storageGet(key) {
        try { return window.localStorage.getItem(key); } catch (e) { return null; }
    }

    function storageSet(key, value) {
        try { window.localStorage.setItem(key, value); return true; } catch (e) { return false; }
    }

    function storageRemove(key) {
        try { window.localStorage.removeItem(key); } catch (e) { /* storage unavailable */ }
    }

    function isToken(value) {
        return typeof value === 'string' && TOKEN_PATTERN.test(value);
    }

    function fragmentToken() {
        const match = /(?:^#|&)pt=([^&]+)/.exec(window.location.hash || '');
        return match && isToken(match[1]) ? match[1] : null;
    }

    function stripFragment() {
        try {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
        } catch (e) { /* keep the fragment */ }
    }

    function store(teamId, token) {
        return isToken(token) && storageSet(STORAGE_PREFIX + teamId, token);
    }

    function forget(teamId) {
        storageRemove(STORAGE_PREFIX + teamId);
    }

    // Link first, then local storage; whichever is found is written to the other place.
    function get(teamId) {
        const fromLink = fragmentToken();
        if (fromLink) {
            if (store(teamId, fromLink)) stripFragment();
            return fromLink;
        }
        const stored = storageGet(STORAGE_PREFIX + teamId);
        return isToken(stored) ? stored : null;
    }

    function headers(teamId) {
        const token = get(teamId);
        return token ? { 'X-Player-Token': token } : {};
    }

    function returnLink(baseLink, teamId) {
        const token = get(teamId);
        return token ? `${baseLink}#pt=${token}` : baseLink;
    }

    // 'ok' = session restored, 'denied' = token not accepted, 'error' = no answer (network).
    function resume(teamId) {
        const form = new FormData();
        form.append('team_id', teamId);
        return fetch('api/resume.php', { method: 'POST', body: form, headers: headers(teamId) })
            .then(r => (r.ok ? 'ok' : (r.status === 403 ? 'denied' : 'error')))
            .catch(() => 'error');
    }

    // join.php: someone with a token (link or storage) does not need the form.
    function resumeFromJoinPage(teamId) {
        if (!get(teamId)) return;
        resume(teamId).then(result => {
            if (result === 'ok') {
                window.location.replace('lobby.php?team=' + encodeURIComponent(teamId));
            } else if (result === 'denied') {
                forget(teamId);
            }
        });
    }

    // lobby.php / pyramid.php without a session (see render_resume_page in includes/utils.php).
    function resumeFromPage() {
        const page = document.querySelector('[data-resume-team]');
        const statusEl = document.getElementById('resume-status');
        if (!page) return;
        const teamId = page.dataset.resumeTeam;
        const target = page.dataset.resumeTarget;
        const say = (text) => { if (statusEl) statusEl.textContent = text; };
        const guardKey = 'pyramid.resumeTried.' + teamId;
        let lastTry = 0;
        try { lastTry = Number(window.sessionStorage.getItem(guardKey) || 0); } catch (e) { /* ignore */ }
        if (Date.now() - lastTry < 10000) {
            say('Die Verbindung konnte nicht wiederhergestellt werden. Sind Cookies blockiert? Öffne bitte deinen Rückkehr-Link erneut.');
            return;
        }
        if (!get(teamId)) {
            window.location.replace('index.php');
            return;
        }
        const attempt = () => resume(teamId).then(result => {
            if (result === 'ok') {
                try { window.sessionStorage.setItem(guardKey, String(Date.now())); } catch (e) { /* ignore */ }
                window.location.replace(target);
            } else if (result === 'denied') {
                forget(teamId);
                window.location.replace('index.php');
            } else {
                say('Keine Verbindung. Neuer Versuch …');
                window.setTimeout(attempt, 3000);
            }
        });
        attempt();
    }

    return { get, store, forget, headers, returnLink, resume, resumeFromJoinPage, resumeFromPage };
})();
