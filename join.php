<?php
require __DIR__ . '/includes/utils.php';
ensure_directories();
ensure_session();

$teamId = $_GET['team'] ?? '';
$token = $_GET['token'] ?? '';
$prefillPlayer = $_GET['player'] ?? '';
$team = $teamId ? load_team($teamId) : null; // load_team() refuses ids that are not plain identifiers
$teamIdentifier = '';
$tokenValid = $team && !empty($team['invite_token']) && $token === $team['invite_token'];
$needsInvite = !$teamId || !$team || !$tokenValid;
$name = '';
$playerChoice = $prefillPlayer ?: 'new';

$error = null;
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $teamId = $_POST['team_id'] ?? '';
    $teamIdentifier = trim($_POST['team_identifier'] ?? '');
    $teamIdentifier = mb_substr($teamIdentifier, 0, 60);
    $token = $_POST['token'] ?? '';
    $team = $teamId ? load_team($teamId) : null;
    if (!$team && $teamIdentifier) {
        $team = find_team_by_identifier($teamIdentifier);
        $teamId = $team['id'] ?? '';
    }
    $name = sanitize_player_name((string)($_POST['player_name'] ?? ''));
    $playerChoice = $_POST['player_choice'] ?? 'new';
    $password = $_POST['team_password'] ?? '';
    $tokenValid = $team && !empty($team['invite_token']) && $token === $team['invite_token'];
    if (!$team) {
        $error = 'Team nicht gefunden';
    } elseif (!password_verify($password, $team['password_hash'])) {
        $error = 'Passwort falsch';
    } elseif (empty($team['invite_token']) || !$tokenValid) {
        $error = 'Invite-Link ungültig';
    } else {
        // Read, check and write under one lock, on a fresh copy of the lobby, so that two
        // players joining at the same moment do not overwrite each other here.
        // Note: api/action.php writes the lobby without this lock.
        $choiceIsExisting = $playerChoice && $playerChoice !== 'new';
        $outcome = with_team_lock($teamId, function () use ($teamId, $name, $playerChoice, $choiceIsExisting) {
            $lobby = load_lobby($teamId);
            $existingPlayers = $lobby['players'] ?? [];
            if ($choiceIsExisting) {
                $existing = array_values(array_filter($existingPlayers, fn($p) => $p['player_id'] === $playerChoice));
                if (!$existing) {
                    return ['error' => 'Spieler nicht gefunden.'];
                }
                // A host who is still around can only come back with his own token (return link).
                // After 10 minutes without a sign of life the team password is enough.
                if (!rejoin_allowed($existing[0])) {
                    return ['error' => 'Der Gastgeber ist noch aktiv und kann nur mit seinem Rückkehr-Link zurückkehren. Ist er länger als 10 Minuten nicht gesehen worden, geht es hier mit dem Teampasswort.'];
                }
                $playerId = $existing[0]['player_id'];
            } else {
                $normalizedName = mb_strtolower($name);
                $matching = array_values(array_filter($existingPlayers, fn($p) => mb_strtolower($p['name']) === $normalizedName));
                if ($matching && $playerChoice === 'new') {
                    return ['error' => 'Dieser Name spielt bereits. Bitte wähle die bestehende Person aus.'];
                }
                if ($name === '') {
                    return ['error' => 'Bitte einen Spielernamen eingeben.'];
                }
                $playerId = random_id(6);
                $lobby['players'][] = [
                    'player_id' => $playerId,
                    'name' => $name,
                    'joined_at' => date('c'),
                    'is_host' => empty($existingPlayers),
                    'last_seen' => time(),
                ];
            }
            if ($choiceIsExisting) {
                // Rejoin by team password: earlier tokens and sessions of this player stop working,
                // and the lobby shows "<name> ist neu beigetreten" to everyone.
                $issued = rejoin_player($lobby, $playerId);
                $playerToken = $issued['token'];
                $epoch = $issued['epoch'];
            } else {
                $playerToken = add_player_token($lobby, $playerId);
                $epoch = 0;
            }
            save_lobby($lobby);
            return ['player_id' => $playerId, 'token' => $playerToken, 'epoch' => $epoch];
        });
        if (isset($outcome['error'])) {
            $error = $outcome['error'];
        } else {
            $_SESSION['player_id'] = $outcome['player_id'];
            $_SESSION['team_id'] = $teamId;
            $_SESSION['player_epoch'] = $outcome['epoch'];
            // One-shot hand-over of the plain token to the next page (lobby.php), which
            // stores it in the browser. It is not written anywhere else.
            $_SESSION['new_player_token'] = ['team' => $teamId, 'token' => $outcome['token']];
            header('Location: lobby.php?team=' . urlencode($teamId));
            exit;
        }
    }
}
$lobby = ($team && $tokenValid) ? load_lobby($teamId) : null;
$existingPlayers = $lobby['players'] ?? [];
foreach ($existingPlayers as $candidate) {
    if (!rejoin_allowed($candidate) && $playerChoice === $candidate['player_id']) {
        $playerChoice = 'new'; // an active host's seat is not selectable here
    }
}
?>
<!DOCTYPE html>
<html lang="de">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Team beitreten</title>
    <link rel="stylesheet" href="assets/css/main.css">
</head>
<body>
<div class="page">
    <header>
        <h1>Team beitreten</h1>
        <p>Gib deinen Namen und das Team-Passwort ein.</p>
    </header>
    <main class="card">
        <?php if ($needsInvite && !$error): ?>
            <p class="error">Bitte öffne den Invite-Link des Teams, um beitreten zu können.</p>
        <?php endif; ?>
        <?php if ($team): ?>
            <p><strong>Team:</strong> <?= htmlspecialchars($team['name']); ?> (ID: <?= htmlspecialchars($team['id']); ?>)</p>
        <?php elseif ($teamId): ?>
            <p class="error">Team nicht gefunden.</p>
        <?php endif; ?>
        <?php if ($error): ?>
            <p class="error"><?= htmlspecialchars($error); ?></p>
        <?php endif; ?>
        <?php if ($team && $tokenValid): ?>
            <form method="post" class="stack">
                <input type="hidden" name="team_id" value="<?= htmlspecialchars($teamId); ?>">
                <input type="hidden" name="token" value="<?= htmlspecialchars($token); ?>">
                <?php if ($existingPlayers): ?>
                    <fieldset>
                        <legend>Wer bist du?</legend>
                        <label>
                            <input type="radio" name="player_choice" value="new" <?= $playerChoice === 'new' ? 'checked' : ''; ?>>
                            Ich bin neu
                        </label>
                        <?php foreach ($existingPlayers as $existing): ?>
                            <label>
                                <input type="radio" name="player_choice" value="<?= htmlspecialchars($existing['player_id']); ?>" <?= $playerChoice === $existing['player_id'] ? 'checked' : ''; ?><?= !rejoin_allowed($existing) ? ' disabled' : ''; ?>>
                                Ich bin <?= htmlspecialchars($existing['name']); ?><?= !rejoin_allowed($existing) ? ' (Gastgeber ist aktiv: nur per Rückkehr-Link)' : ''; ?>
                            </label>
                        <?php endforeach; ?>
                    </fieldset>
                <?php else: ?>
                    <input type="hidden" name="player_choice" value="new">
                <?php endif; ?>
                <label>Dein Name (nur für neue Spieler)<input type="text" name="player_name" maxlength="40" value="<?= htmlspecialchars($name); ?>"></label>
                <label>Team-Passwort<input type="password" name="team_password" required></label>
                <button type="submit" class="primary">Beitreten</button>
            </form>
        <?php endif; ?>
    </main>
    <footer><a href="index.php">Zurück</a></footer>
</div>
<?php if ($teamId && is_valid_team_id($teamId)): ?>
<script src="assets/js/identity.js"></script>
<script>PlayerIdentity.resumeFromJoinPage(<?= json_encode($teamId, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT); ?>);</script>
<?php endif; ?>
</body>
</html>
