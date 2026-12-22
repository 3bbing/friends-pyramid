<?php
require __DIR__ . '/../includes/utils.php';
ensure_directories();
header('Content-Type: application/json');

$teamId = $_GET['team_id'] ?? '';
if ($teamId === '') {
    echo json_encode(['error' => 'team_id missing']);
    exit;
}
ensure_session();
require_player($teamId);
$lobby = load_lobby($teamId);
if (round_timeout_due($lobby)) {
    // Only one of the many polling players may end the round; re-read under the lock.
    with_team_lock($teamId, function () use ($teamId) {
        $current = load_lobby($teamId);
        apply_round_timeout($current);
    });
    $lobby = load_lobby($teamId);
}
echo json_encode([
    'lobby' => public_lobby($lobby),
    'now' => time(),
]);
