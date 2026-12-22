<?php
// Re-establishes the session from a player token (X-Player-Token header).
// Used by pages that found no valid session, e.g. after the session expired.
require __DIR__ . '/../includes/utils.php';
ensure_directories();
header('Content-Type: application/json');
header('Cache-Control: no-store');

$teamId = $_POST['team_id'] ?? '';
if (!is_string($teamId)) {
    $teamId = '';
}
require_player($teamId);
echo json_encode(['ok' => true]);
