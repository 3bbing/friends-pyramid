<?php
require __DIR__ . '/includes/utils.php';
ensure_directories();
ensure_session();

$teamId = $_GET['team'] ?? '';
$token = $_GET['token'] ?? '';
$prefillPlayer = $_GET['player'] ?? '';
$team = $teamId ? load_team($teamId) : null;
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
    $name = trim($_POST['player_name'] ?? '');
    $name = mb_substr($name, 0, 40);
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
        $lobby = load_lobby($teamId);
        $existingPlayers = $lobby['players'] ?? [];
        $choiceIsExisting = $playerChoice && $playerChoice !== 'new';
        if ($choiceIsExisting) {
            $existing = array_values(array_filter($existingPlayers, fn($p) => $p['player_id'] === $playerChoice));
            if (!$existing) {
                $error = 'Spieler nicht gefunden.';
            } else {
                $_SESSION['player_id'] = $existing[0]['player_id'];
                $_SESSION['team_id'] = $teamId;
                header('Location: lobby.php?team=' . urlencode($teamId));
                exit;
            }
        } else {
            $normalizedName = mb_strtolower($name);
            $matching = array_values(array_filter($existingPlayers, fn($p) => mb_strtolower($p['name']) === $normalizedName));
            if ($matching && $playerChoice === 'new') {
                $error = 'Dieser Name spielt bereits. Bitte wähle die bestehende Person aus.';
            } elseif ($name === '') {
                $error = 'Bitte einen Spielernamen eingeben.';
            } else {
                $playerId = random_id(6);
                $isHost = empty($existingPlayers);
                $player = [
                    'player_id' => $playerId,
                    'name' => $name,
                    'joined_at' => date('c'),
                    'is_host' => $isHost,
                ];
                $lobby['players'][] = $player;
                save_lobby($lobby);
                $_SESSION['player_id'] = $playerId;
                $_SESSION['team_id'] = $teamId;
                header('Location: lobby.php?team=' . urlencode($teamId));
                exit;
            }
        }
    }
}
$lobby = ($team && $tokenValid) ? load_lobby($teamId) : null;
$existingPlayers = $lobby['players'] ?? [];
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
                                <input type="radio" name="player_choice" value="<?= htmlspecialchars($existing['player_id']); ?>" <?= $playerChoice === $existing['player_id'] ? 'checked' : ''; ?>>
                                Ich bin <?= htmlspecialchars($existing['name']); ?>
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
</body>
</html>
