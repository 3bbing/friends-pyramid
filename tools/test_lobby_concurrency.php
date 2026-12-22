<?php
// Lobby storage under concurrent access: no torn reads, no lost updates.
//
//   docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/app:ro -w /app php:8.3-cli \
//       php tools/test_lobby_concurrency.php; echo "exit=$?"
//
// Part 1 (storage): one process writes a large lobby in a tight loop through save_lobby(),
//   this process reads it through load_lobby(). A reader that ever sees a half-written file
//   gets null; the old load_lobby() then replaces the whole lobby with an empty one.
// Part 2 (HTTP): players answer in the same moment (api/action.php), round after round.
//   Every answer has to survive.
// Part 3 (HTTP): many state.php polls while answers are written must always see all players.
// Exit code 0 = all passed.

require __DIR__ . '/testlib.php';

$root = dirname(__DIR__);

// ---------- child process of part 1: the writer ----------
if (($argv[1] ?? '') === 'writer') {
    require $argv[2] . '/includes/utils.php';
    ensure_directories();
    $lobby = json_decode(file_get_contents($argv[3]), true);
    for ($i = 0; $i < 3000; $i++) {
        $lobby['game_state']['round_index'] = $i;
        save_lobby($lobby);
    }
    exit(0);
}

echo "Teil 1: Lesen und Schreiben derselben Lobby-Datei (Speicher)\n";
$app = make_app($root, [], false);
require $app['app'] . '/includes/utils.php';
ensure_directories();
$players = [];
for ($i = 0; $i < 40; $i++) {
    $players[] = ['player_id' => "p$i", 'name' => str_repeat('n', 40), 'is_host' => $i === 0];
}
$big = ['team_id' => 'stress', 'lobby_id' => 'stress', 'players' => $players,
    'round_history' => array_fill(0, 200, ['a' => str_repeat('b', 200)]),
    'game_state' => ['phase' => 'LOBBY_WAITING', 'round_index' => 0]];
save_lobby($big);
$seed = $app['work'] . '/seed.json';
file_put_contents($seed, json_encode($big));
$proc = proc_open(['php', __FILE__, 'writer', $app['app'], $seed], [], $pipes);
$reads = 0;
$blank = 0;
$wrongPlayers = 0;
while (proc_get_status($proc)['running']) {
    $reads++;
    $l = load_lobby('stress');
    if (count($l['players'] ?? []) !== 40) {
        $blank++;
    }
}
proc_close($proc);
$after = load_lobby('stress');
echo "  Lesevorgänge: $reads, davon mit fehlenden Spielern (leere Lobby): $blank\n";
check($blank === 0, 'kein Lesevorgang sieht eine halbe oder leere Lobby');
check(count($after['players']) === 40, 'am Ende sind alle 40 Spieler noch da');
check(glob($app['lobbies'] . '/*.tmp') === [], 'keine Temp-Dateien übrig');
remove_tree($app['work']);

echo "\nTeil 2: gleichzeitige Antworten (HTTP, 8 Spieler, 12 Runden)\n";
$app = make_app($root, [], true, 8);
$base = $app['base'];
$host = new Browser($base);
$r = $host->request('POST', '/create_team.php', ['team_name' => 'Race', 'team_password' => 'geheim1']);
preg_match('#join\.php\?team=([A-Za-z0-9]+)&token=([A-Za-z0-9]+)#', (string)$r['location'], $m);
[, $teamId, $invite] = $m;
$browsers = [];
for ($i = 0; $i < 8; $i++) {
    $b = $i === 0 ? $host : new Browser($base);
    $b->request('POST', "/join.php?team=$teamId&token=$invite", ['team_id' => $teamId, 'token' => $invite,
        'team_password' => 'geheim1', 'player_choice' => 'new', 'player_name' => "S$i"]);
    $browsers[] = $b;
}
$r = $host->request('POST', '/api/action.php', ['team_id' => $teamId, 'action' => 'start_game', 'depth' => 2, 'timer' => 0]);
check((json_decode($r['body'], true)['ok'] ?? false) === true, 'Spiel gestartet');
$lost = 0;
$stuck = 0;
$badPolls = 0;
$polls = 0;
for ($round = 0; $round < 12; $round++) {
    $jobs = [];
    foreach ($browsers as $i => $b) {
        $jobs[] = ['path' => '/api/action.php', 'browser' => $b, 'form' => ['team_id' => $teamId, 'action' => 'submit_answers', 'path' => $i % 2 ? 'LR' : 'RL']];
        // pollers hitting the same lobby in the same moment
        $jobs[] = ['path' => '/api/state.php?team_id=' . $teamId, 'browser' => $b, 'form' => []];
    }
    // state.php is requested with POST here (it only looks at the query string), so one helper serves both.
    $res = Browser::parallelPosts($base, $jobs);
    foreach ($res as $i => $one) {
        if (str_contains($jobs[$i]['path'], 'state.php')) {
            $polls++;
            $d = json_decode($one['body'], true);
            if (!is_array($d) || count($d['lobby']['players'] ?? []) !== 8) {
                $badPolls++;
            }
        }
    }
    $state = json_decode($host->request('GET', '/api/state.php?team_id=' . $teamId)['body'], true)['lobby']['game_state'] ?? [];
    $answers = count($state['answers_by_player'] ?? []);
    if ($answers !== 8) {
        $lost += 8 - $answers;
    }
    if (($state['phase'] ?? '') !== 'ROUND_REVEAL') {
        $stuck++;
        $host->request('POST', '/api/action.php', ['team_id' => $teamId, 'action' => 'force_reveal']);
    }
    $host->request('POST', '/api/action.php', ['team_id' => $teamId, 'action' => 'next_round', 'depth' => 2, 'timer' => 0]);
}
echo "  verlorene Antworten: $lost, hängende Runden: $stuck, Polls mit fehlenden Spielern: $badPolls von $polls\n";
check($lost === 0, 'keine Antwort geht verloren (96 gleichzeitige Antworten)');
check($stuck === 0, 'jede Runde löst auf, sobald alle geantwortet haben');
check($badPolls === 0, 'gleichzeitige Polls sehen immer alle 8 Spieler');
$final = json_decode(file_get_contents($app['lobbies'] . "/$teamId.json"), true);
check(count($final['players']) === 8, 'am Ende stehen alle 8 Spieler in der Lobby-Datei');
stop_app($app);

finish();
