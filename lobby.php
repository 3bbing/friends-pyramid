<?php
require __DIR__ . '/includes/utils.php';
ensure_directories();
ensure_session();
$teamId = $_GET['team'] ?? ($_SESSION['team_id'] ?? '');
if (!$teamId || !is_valid_team_id($teamId)) {
    header('Location: index.php');
    exit;
}
$team = load_team($teamId);
if (!$team) {
    header('Location: index.php');
    exit;
}
$player = authenticate_player($teamId);
if (!$player) {
    // No valid session: the browser may still hold the player token.
    render_resume_page($teamId, 'lobby.php?team=' . urlencode($teamId));
    exit;
}
// Hand a freshly issued token to the browser once (it exists in plain text nowhere else).
// Players of lobbies created before tokens existed get their first token here.
$freshToken = null;
$flash = $_SESSION['new_player_token'] ?? null;
unset($_SESSION['new_player_token']);
if (is_array($flash) && ($flash['team'] ?? null) === $teamId && is_string($flash['token'] ?? null)) {
    $freshToken = $flash['token'];
} elseif (!player_token_hashes($player)) {
    $freshToken = with_team_lock($teamId, function () use ($teamId, $player) {
        $current = load_lobby($teamId);
        $token = add_player_token($current, $player['player_id']);
        if ($token !== null) {
            save_lobby($current);
        }
        return $token;
    });
}
$lobby = load_lobby($teamId);
$poolConfig = available_question_pools();
$defaultPools = array_keys(array_filter($poolConfig, fn($p) => !empty($p['default'])));
$allPools = array_keys($poolConfig);
$cards = load_questions_pool($allPools, $teamId);
$maxDepth = max_depth_for_cards($cards);
$config = load_config();
$defaultDepth = min(max(2, $config['default_depth']), $maxDepth);
$timerOptions = $config['round_timer_options'] ?? [0, 60, 120, 180];
$defaultTimer = $config['default_timer_seconds'] ?? 0;
$poolInfo = [];
foreach ($poolConfig as $key => $pool) {
    $count = count(read_json_file($pool['path']) ?? []);
    $poolInfo[] = [
        'key' => $key,
        'label' => $pool['label'] ?? $key,
        'count' => $count,
        'default' => !empty($pool['default']),
    ];
}
// REQUEST_SCHEME is only set by some web servers (not by php -S); without it the links start with "://".
$scheme = $_SERVER['REQUEST_SCHEME'] ?? ((!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http');
$baseUrl = dirname($scheme . '://' . $_SERVER['HTTP_HOST'] . $_SERVER['REQUEST_URI']);
$inviteLink = sprintf('%s/join.php?team=%s&token=%s', $baseUrl, urlencode($teamId), urlencode($team['invite_token']));
$returnLink = sprintf('%s/join.php?team=%s&token=%s&player=%s', $baseUrl, urlencode($teamId), urlencode($team['invite_token']), urlencode($player['player_id']));
?>
<!DOCTYPE html>
<html lang="de">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Lobby - <?= htmlspecialchars($team['name']); ?></title>
    <link rel="stylesheet" href="assets/css/main.css">
</head>
<body>
<div class="page" <?= $freshToken !== null ? 'data-new-token="' . htmlspecialchars($freshToken) . '"' : ''; ?> data-team="<?= htmlspecialchars($teamId); ?>" data-player="<?= htmlspecialchars($player['player_id']); ?>" data-default-depth="<?= $defaultDepth; ?>" data-max-depth="<?= $maxDepth; ?>" data-default-timer="<?= $defaultTimer; ?>" data-timers='<?= htmlspecialchars(json_encode($timerOptions), ENT_QUOTES); ?>' data-pools='<?= htmlspecialchars(json_encode($poolInfo), ENT_QUOTES); ?>'>
    <header>
        <h1><?= htmlspecialchars($team['name']); ?> – Lobby</h1>
        <p class="muted">Eingeloggt als: <strong><?= htmlspecialchars($player['name']); ?></strong></p>
        <div class="invite-row">
            <span>Invite-Link:</span>
            <code id="invite-link" data-link="<?= htmlspecialchars($inviteLink); ?>" data-visible="0">••••••••••</code>
            <button id="copy-invite" class="secondary icon-button" type="button" aria-label="Invite-Link kopieren">📋</button>
            <button id="toggle-invite" class="secondary icon-button" type="button" aria-label="Invite-Link anzeigen">👁️</button>
        </div>
        <div class="invite-row">
            <span>Return-Link:</span>
            <code id="return-link" data-link="<?= htmlspecialchars($returnLink); ?>" data-visible="0">••••••••••</code>
            <button id="copy-return" class="secondary icon-button" type="button" aria-label="Return-Link kopieren">📋</button>
            <button id="toggle-return" class="secondary icon-button" type="button" aria-label="Return-Link anzeigen">👁️</button>
        </div>
        <div class="invite-row">
            <button id="view-lobby" class="secondary" type="button">Lobby</button>
            <button id="view-round" class="primary" type="button">Aktuelle Runde</button>
        </div>
    </header>
    <div id="notices" class="stack"></div>
    <main class="card">
        <div id="lobby-view" class="view">
            <h2>Warten auf Start</h2>
            <div id="players"></div>
            <?php if ($player['is_host']): ?>
                <form id="start-form" class="stack inline">
                    <fieldset>
                        <legend>Fragenpools (mindestens einer)</legend>
                        <div class="pool-list">
                            <?php foreach ($poolInfo as $pool): ?>
                                <label><input type="checkbox" name="pools[]" value="<?= htmlspecialchars($pool['key']); ?>" <?= $pool['default'] ? 'checked' : ''; ?>> <?= htmlspecialchars($pool['label']); ?> (<?= $pool['count']; ?>)</label>
                            <?php endforeach; ?>
                        </div>
                        <p class="muted">Eigene und globale Custom-Fragen werden automatisch ergänzt.</p>
                    </fieldset>
                    <label>Tiefe auswählen (max <?= $maxDepth; ?>)
                        <select name="depth" id="depth-select">
                            <?php for ($i = 2; $i <= $maxDepth; $i++): ?>
                                <option value="<?= $i; ?>" <?= $i === $defaultDepth ? 'selected' : ''; ?>><?= $i; ?> Ebenen</option>
                            <?php endfor; ?>
                        </select>
                    </label>
                    <label>Runden-Timer
                        <select name="timer" id="timer-select">
                            <?php foreach ($timerOptions as $seconds): ?>
                                <option value="<?= $seconds; ?>" <?= $seconds === $defaultTimer ? 'selected' : ''; ?>><?= $seconds === 0 ? 'Kein Timer' : ($seconds . ' Sekunden'); ?></option>
                            <?php endforeach; ?>
                        </select>
                    </label>
                    <button id="start-game" class="primary" type="button">Spiel starten</button>
                </form>
                <p class="muted">Je tiefer die Pyramide, desto mehr Karten werden benötigt (<?= count($cards); ?> vorhanden).</p>
            <?php endif; ?>
            <p class="muted">Aktualisiert automatisch.</p>
        </div>
        <div id="round-view" class="view hidden">
            <div id="round-meta"></div>
            <div id="pyramid-form"></div>
            <div class="status" id="round-status"></div>
            <p><a class="button-link secondary" href="pyramid.php?team=<?= urlencode($teamId); ?>" target="_blank" rel="noopener">Gesamtpyramide in neuem Tab</a></p>
            <?php if ($player['is_host']): ?>
                <div class="actions">
                    <button id="force-reveal" class="secondary">Force Reveal</button>
                </div>
            <?php endif; ?>
        </div>
        <div id="reveal-view" class="view hidden">
            <div id="reveal-summary"></div>
            <p><a class="button-link secondary" href="pyramid.php?team=<?= urlencode($teamId); ?>" target="_blank" rel="noopener">Gesamtpyramide ansehen</a></p>
            <?php if ($player['is_host']): ?>
                <form id="next-form" class="stack inline">
                    <fieldset>
                        <legend>Fragenpools</legend>
                        <div class="pool-list">
                            <?php foreach ($poolInfo as $pool): ?>
                                <label><input type="checkbox" name="pools[]" value="<?= htmlspecialchars($pool['key']); ?>" <?= $pool['default'] ? 'checked' : ''; ?>> <?= htmlspecialchars($pool['label']); ?> (<?= $pool['count']; ?>)</label>
                            <?php endforeach; ?>
                        </div>
                    </fieldset>
                    <label>Nächste Tiefe
                        <select name="depth" id="next-depth">
                            <?php for ($i = 2; $i <= $maxDepth; $i++): ?>
                                <option value="<?= $i; ?>" <?= $i === $defaultDepth ? 'selected' : ''; ?>><?= $i; ?> Ebenen</option>
                            <?php endfor; ?>
                        </select>
                    </label>
                    <label>Nächster Runden-Timer
                        <select name="timer" id="next-timer">
                            <?php foreach ($timerOptions as $seconds): ?>
                                <option value="<?= $seconds; ?>" <?= $seconds === $defaultTimer ? 'selected' : ''; ?>><?= $seconds === 0 ? 'Kein Timer' : ($seconds . ' Sekunden'); ?></option>
                            <?php endforeach; ?>
                        </select>
                    </label>
                    <button id="next-round" class="primary" type="button">Nächste Runde</button>
                </form>
            <?php endif; ?>
        </div>
    </main>
    <section class="card">
        <h3>Zwischenstand</h3>
        <div id="scoreboard" class="scoreboard muted">Noch keine Punkte gesammelt.</div>
    </section>
    <section class="card">
        <h3>Rundenübersicht</h3>
        <div id="round-history" class="stack"></div>
    </section>
    <section class="card">
        <h3>Fragen hinzufügen</h3>
        <form id="add-question" class="stack">
            <label>Frage<input type="text" name="question" maxlength="80" required></label>
            <label>Option A<input type="text" name="optionA" maxlength="30" required></label>
            <label>Option B<input type="text" name="optionB" maxlength="30" required></label>
            <label><input type="checkbox" name="global" value="1"> Für alle Teams nutzen</label>
            <button type="submit" class="secondary">Frage speichern</button>
        </form>
    </section>
</div>
<script src="assets/js/identity.js"></script>
<script src="assets/js/text.js"></script>
<script src="assets/js/app.js"></script>
</body>
</html>
