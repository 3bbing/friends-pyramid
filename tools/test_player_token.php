<?php
// Browser-free check of the player token flow.
//
//   docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/app:ro -w /app php:8.3-cli \
//       php tools/test_player_token.php; echo "exit=$?"
//
// Copies the app into a temp directory (own data dir, nothing in the repo is touched),
// starts `php -S` there and plays through: join, receive token, throw the session away,
// continue with the token, be refused with a wrong one. Exit code 0 = all checks passed.

error_reporting(E_ALL);
$root = dirname(__DIR__);
$work = sys_get_temp_dir() . '/pyramid-token-test-' . bin2hex(random_bytes(4));
$log = $work . '.server.log';

$checks = 0;
$failures = [];

function check(bool $ok, string $label): void
{
    global $checks, $failures;
    $checks++;
    echo ($ok ? '  ok    ' : '  FAIL  ') . $label . "\n";
    if (!$ok) {
        $failures[] = $label;
    }
}

function copy_tree(string $from, string $to): void
{
    mkdir($to, 0775, true);
    foreach (scandir($from) as $e) {
        if (in_array($e, ['.', '..', '.git', 'data', 'tools'], true)) {
            continue;
        }
        is_dir("$from/$e") ? copy_tree("$from/$e", "$to/$e") : copy("$from/$e", "$to/$e");
    }
}

function remove_tree(string $dir): void
{
    if ($dir === '' || $dir === '/' || strpos($dir, sys_get_temp_dir() . '/pyramid-token-test-') !== 0 || !is_dir($dir)) {
        return;
    }
    foreach (scandir($dir) as $e) {
        if ($e === '.' || $e === '..') {
            continue;
        }
        is_dir("$dir/$e") ? remove_tree("$dir/$e") : unlink("$dir/$e");
    }
    rmdir($dir);
}

/** Minimal HTTP client with its own cookie jar (= one "browser"). Does not follow redirects. */
class Browser
{
    public array $cookies = [];
    public function __construct(private string $base) {}

    public function request(string $method, string $path, array $form = [], array $headers = []): array
    {
        $h = $headers;
        if ($this->cookies) {
            $h[] = 'Cookie: ' . implode('; ', array_map(fn($k, $v) => "$k=$v", array_keys($this->cookies), $this->cookies));
        }
        $opts = ['method' => $method, 'ignore_errors' => true, 'follow_location' => 0, 'timeout' => 10];
        if ($method === 'POST') {
            $h[] = 'Content-Type: application/x-www-form-urlencoded';
            $opts['content'] = http_build_query($form);
        }
        $opts['header'] = implode("\r\n", $h);
        $body = file_get_contents($this->base . $path, false, stream_context_create(['http' => $opts]));
        $status = 0;
        $location = null;
        $setCookie = false;
        foreach ($http_response_header ?? [] as $line) {
            if (preg_match('#^HTTP/\S+ (\d+)#', $line, $m)) {
                $status = (int)$m[1];
            } elseif (stripos($line, 'Location:') === 0) {
                $location = trim(substr($line, 9));
            } elseif (stripos($line, 'Set-Cookie:') === 0) {
                $setCookie = true;
                [$kv] = explode(';', trim(substr($line, 11)), 2);
                [$k, $v] = explode('=', $kv, 2);
                $this->cookies[$k] = $v;
            }
        }
        return ['status' => $status, 'body' => (string)$body, 'location' => $location, 'set_cookie' => $setCookie];
    }

    public function forgetSession(): void
    {
        $this->cookies = [];
    }
}

function tree_contains(string $dir, string $needle): bool
{
    foreach (scandir($dir) as $e) {
        if ($e === '.' || $e === '..') {
            continue;
        }
        $p = "$dir/$e";
        if (is_dir($p) ? tree_contains($p, $needle) : strpos((string)file_get_contents($p), $needle) !== false) {
            return true;
        }
    }
    return false;
}

copy_tree($root, $work . '/app');
mkdir($work . '/data', 0775, true);
file_put_contents($work . '/app/config.local.php', "<?php\nreturn [\n"
    . "'data_path' => " . var_export($work . '/data', true) . ",\n"
    . "'teams_path' => " . var_export($work . '/data/teams', true) . ",\n"
    . "'lobbies_path' => " . var_export($work . '/data/lobbies', true) . ",\n"
    . "'custom_questions_path' => " . var_export($work . '/data/custom', true) . ",\n];\n");

$sock = stream_socket_server('tcp://127.0.0.1:0');
$port = (int)explode(':', stream_socket_get_name($sock, false))[1];
fclose($sock);
$proc = proc_open(
    ['php', '-S', "127.0.0.1:$port", '-t', $work . '/app'],
    [0 => ['file', '/dev/null', 'r'], 1 => ['file', $log, 'w'], 2 => ['file', $log, 'a']],
    $pipes,
    null,
    ['PHP_CLI_SERVER_WORKERS' => '4', 'PATH' => getenv('PATH')]
);
for ($i = 0; $i < 50; $i++) {
    $c = @fsockopen('127.0.0.1', $port, $en, $es, 0.2);
    if ($c) {
        fclose($c);
        break;
    }
    usleep(100000);
}

$base = "http://127.0.0.1:$port";
$lobbyDir = $work . '/data/lobbies';
$NOT_JOINED = '{"error":"Not joined"}';

try {
    echo "Team und Beitritt\n";
    $anna = new Browser($base);
    $r = $anna->request('POST', '/create_team.php', ['team_name' => 'Testteam', 'team_password' => 'geheim1']);
    preg_match('#join\.php\?team=([A-Za-z0-9]+)&token=([A-Za-z0-9]+)#', (string)$r['location'], $m);
    [, $teamId, $invite] = $m + [null, '', ''];
    check($teamId !== '', 'Team angelegt');

    $join = fn(Browser $b, array $extra) => $b->request('POST', '/join.php?team=' . $teamId . '&token=' . $invite, $extra + [
        'team_id' => $teamId, 'token' => $invite, 'team_password' => 'geheim1', 'player_choice' => 'new', 'player_name' => '',
    ]);

    $r = $join($anna, ['player_name' => 'Anna']);
    check($r['status'] === 302 && str_starts_with((string)$r['location'], 'lobby.php'), 'Beitritt leitet zur Lobby weiter');
    $r = $anna->request('GET', '/lobby.php?team=' . $teamId);
    check($r['status'] === 200 && strpos($r['body'], 'Eingeloggt als') !== false, 'Lobby-Seite lädt mit Session');
    preg_match('/data-new-token="([^"]*)"/', $r['body'], $m);
    $annaToken = $m[1] ?? '';
    check(preg_match('/^[A-Za-z0-9_-]{43}$/', $annaToken) === 1, 'Token ausgeliefert: 43 Zeichen URL-sicher (= 32 Byte)');
    $r2 = $anna->request('GET', '/lobby.php?team=' . $teamId);
    check(strpos($r2['body'], 'data-new-token') === false, 'Token wird nur einmal ausgeliefert');

    $lobbyFile = "$lobbyDir/$teamId.json";
    $lobbyRaw = (string)file_get_contents($lobbyFile);
    $lobbyJson = json_decode($lobbyRaw, true);
    check(strpos($lobbyRaw, $annaToken) === false, 'Lobby-Datei enthält das Token nicht im Klartext');
    check(($lobbyJson['players'][0]['token_hashes'][0] ?? '') === hash('sha256', $annaToken), 'Lobby-Datei enthält nur den SHA-256-Hash');
    $annaId = $lobbyJson['players'][0]['player_id'] ?? '';

    echo "\nMit Session\n";
    $r = $anna->request('GET', '/api/state.php?team_id=' . $teamId);
    check($r['status'] === 200 && isset(json_decode($r['body'], true)['lobby']), 'state.php mit Session ohne Token');
    check(strpos($r['body'], 'token_hashes') === false && strpos($r['body'], hash('sha256', $annaToken)) === false, 'state.php gibt keine Token-Hashes heraus');

    echo "\nSession weggeworfen, Token vorhanden\n";
    $anna->forgetSession();
    $r = $anna->request('GET', '/api/state.php?team_id=' . $teamId);
    check($r['status'] === 403 && $r['body'] === $NOT_JOINED, 'ohne Session und ohne Token: 403');
    $anna->forgetSession(); // the refusal above handed out an empty session cookie
    $r = $anna->request('GET', '/api/state.php?team_id=' . $teamId, [], ['X-Player-Token: ' . $annaToken]);
    check($r['status'] === 200 && isset(json_decode($r['body'], true)['lobby']), 'mit Token: 200');
    check($r['set_cookie'], 'Token stellt die Session wieder her (neues Cookie)');
    $r = $anna->request('GET', '/api/state.php?team_id=' . $teamId);
    check($r['status'] === 200, 'danach geht es auch wieder ohne Token (Session)');

    $anna->forgetSession();
    $r = $anna->request('POST', '/api/action.php', ['team_id' => $teamId, 'action' => 'start_game', 'depth' => 2, 'timer' => 0], ['X-Player-Token: ' . $annaToken]);
    $res = json_decode($r['body'], true);
    check(($res['ok'] ?? false) === true && ($res['lobby']['game_state']['phase'] ?? '') === 'ROUND_ACTIVE', 'Host startet das Spiel nur mit Token (action.php)');
    check(strpos($r['body'], 'token_hashes') === false, 'action.php gibt keine Token-Hashes heraus');

    $anna = new Browser($base);
    $r = $anna->request('GET', '/lobby.php?team=' . $teamId);
    check($r['status'] === 200 && strpos($r['body'], 'data-resume-team') !== false && strpos($r['body'], 'Eingeloggt als') === false, 'Seite ohne Session: Wiederverbinden-Seite statt Weiterleitung');
    $anna = new Browser($base);
    $r = $anna->request('POST', '/api/resume.php', ['team_id' => $teamId], ['X-Player-Token: ' . $annaToken]);
    check($r['status'] === 200 && $r['set_cookie'], 'resume.php mit Token: Session zurück');
    $r = $anna->request('GET', '/lobby.php?team=' . $teamId);
    check(strpos($r['body'], 'Eingeloggt als') !== false, 'danach lädt die Lobby wieder');

    echo "\nFalsches Token, unbekannter Spieler: gleiche Antwort\n";
    $stranger = new Browser($base);
    $wellFormedWrong = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    $cases = [
        'falsches Token (wohlgeformt)' => [$teamId, $wellFormedWrong],
        'zu kurzes Token' => [$teamId, 'abc'],
        'Token mit Sonderzeichen' => [$teamId, str_repeat('../', 15)],
        'kein Token' => [$teamId, null],
        'unbekanntes Team, richtiges Token' => ['0000000000000000', $annaToken],
        'Team-ID mit Pfadanteilen' => ['../../x', $annaToken],
    ];
    $answers = [];
    foreach ($cases as $label => [$tid, $tok]) {
        $r = $stranger->request('GET', '/api/state.php?team_id=' . urlencode($tid), [], $tok === null ? [] : ['X-Player-Token: ' . $tok]);
        $answers[$label] = $r['status'] . ' ' . $r['body'];
        check($answers[$label] === '403 ' . $NOT_JOINED, "$label -> 403 Not joined");
        $r = $stranger->request('POST', '/api/action.php', ['team_id' => $tid, 'action' => 'add_question', 'question' => 'x', 'optionA' => 'a', 'optionB' => 'b'], $tok === null ? [] : ['X-Player-Token: ' . $tok]);
        check($r['status'] === 403 && $r['body'] === $NOT_JOINED, "$label -> action.php 403 Not joined");
    }
    check(count(array_unique($answers)) === 1, 'alle Fehlerfälle liefern byte-gleiche Antworten');
    check(!file_exists($lobbyDir . '/0000000000000000.json'), 'unbekanntes Team: keine Lobby-Datei angelegt');
    $r = $stranger->request('POST', '/api/resume.php', ['team_id' => $teamId], ['X-Player-Token: ' . $wellFormedWrong]);
    check($r['status'] === 403 && $r['body'] === $NOT_JOINED && !$r['set_cookie'], 'resume.php mit falschem Token: 403, keine Session');
    check(!str_contains($r['body'], $wellFormedWrong), 'Fehlermeldung enthält das übergebene Token nicht');

    echo "\nZweites Gerät (bestehender Spieler per Passwort), zweiter Spieler\n";
    $annaPhone = new Browser($base);
    $r = $join($annaPhone, ['player_choice' => $annaId]);
    check($r['status'] === 302, 'Rejoin per Auswahl + Teampasswort funktioniert weiter');
    $r = $annaPhone->request('GET', '/lobby.php?team=' . $teamId);
    preg_match('/data-new-token="([^"]*)"/', $r['body'], $m);
    $phoneToken = $m[1] ?? '';
    check($phoneToken !== '' && $phoneToken !== $annaToken, 'Rejoin liefert ein eigenes, neues Token');
    $r = $stranger->request('GET', '/api/state.php?team_id=' . $teamId, [], ['X-Player-Token: ' . $annaToken]);
    check($r['status'] === 200, 'altes Token (erstes Gerät) bleibt gültig');
    $r = (new Browser($base))->request('GET', '/api/state.php?team_id=' . $teamId, [], ['X-Player-Token: ' . $phoneToken]);
    check($r['status'] === 200, 'neues Token gültig');

    $ben = new Browser($base);
    $join($ben, ['player_name' => 'Ben']);
    $r = $ben->request('GET', '/lobby.php?team=' . $teamId);
    preg_match('/data-new-token="([^"]*)"/', $r['body'], $m);
    $benToken = $m[1] ?? '';
    $ben->forgetSession();
    $r = $ben->request('POST', '/api/action.php', ['team_id' => $teamId, 'action' => 'start_game', 'depth' => 2], ['X-Player-Token: ' . $benToken]);
    check(($r['status'] === 200) && (json_decode($r['body'], true)['error'] ?? '') === 'Only host', 'Ben (nur Token) ist erkannt, aber nicht Host');

    echo "\nAlte Lobby ohne Token-Feld\n";
    $legacyTeam = '1111222233334444';
    file_put_contents($work . "/data/teams/$legacyTeam.json", json_encode([
        'id' => $legacyTeam, 'name' => 'Altteam', 'password_hash' => password_hash('altes', PASSWORD_DEFAULT), 'invite_token' => 'abc123',
    ]));
    file_put_contents("$lobbyDir/$legacyTeam.json", json_encode([
        'team_id' => $legacyTeam, 'lobby_id' => $legacyTeam,
        'players' => [['player_id' => 'oldplayer01', 'name' => 'Olga', 'joined_at' => '2026-01-01T00:00:00+00:00', 'is_host' => true]],
        'round_history' => [], 'game_state' => ['phase' => 'LOBBY_WAITING', 'round_index' => 0, 'active_player_id' => null, 'pyramid' => null,
            'answers_by_player' => [], 'finished' => [], 'scores' => [], 'totals' => [], 'timer_seconds' => 0, 'started_at' => null],
    ]));
    $olga = new Browser($base);
    // A session as an old deployment would have created it: join by choice, open the lobby once
    // (this consumes the one-shot token hand-over), then remove the token fields again.
    $olga->request('POST', '/join.php?team=' . $legacyTeam . '&token=abc123', [
        'team_id' => $legacyTeam, 'token' => 'abc123', 'team_password' => 'altes', 'player_choice' => 'oldplayer01', 'player_name' => '']);
    $olga->request('GET', '/lobby.php?team=' . $legacyTeam);
    $legacy = json_decode(file_get_contents("$lobbyDir/$legacyTeam.json"), true);
    unset($legacy['players'][0]['token_hashes']);
    file_put_contents("$lobbyDir/$legacyTeam.json", json_encode($legacy));
    $r = $olga->request('GET', '/api/state.php?team_id=' . $legacyTeam);
    check($r['status'] === 200 && is_array(json_decode($r['body'], true)), 'Lobby ohne token_hashes: state.php per Session ohne Fehler/Warnung');
    $r = $stranger->request('GET', '/api/state.php?team_id=' . $legacyTeam, [], ['X-Player-Token: ' . $annaToken]);
    check($r['status'] === 403 && $r['body'] === $NOT_JOINED, 'Lobby ohne token_hashes: fremdes Token wird abgewiesen, kein Fehler');
    $r = $olga->request('GET', '/lobby.php?team=' . $legacyTeam);
    preg_match('/data-new-token="([^"]*)"/', $r['body'], $m);
    $legacyBody = $r['body'];
    check(($m[1] ?? '') !== '' && strpos($legacyBody, 'Warning') === false && strpos($legacyBody, 'Notice') === false, 'Lobby-Seite lädt, Spieler ohne Token bekommt sein erstes Token');
    $olga->forgetSession();
    $r = $olga->request('GET', '/api/state.php?team_id=' . $legacyTeam, [], ['X-Player-Token: ' . ($m[1] ?? 'x')]);
    check($r['status'] === 200, 'altes Spielerkonto läuft danach auch ohne Session');

    echo "\nGleichzeitiger Beitritt (8 Spieler auf einmal)\n";
    $team2 = new Browser($base);
    $r = $team2->request('POST', '/create_team.php', ['team_name' => 'Parallel', 'team_password' => 'geheim1']);
    preg_match('#join\.php\?team=([A-Za-z0-9]+)&token=([A-Za-z0-9]+)#', (string)$r['location'], $m);
    [, $t2, $inv2] = $m;
    $socks = [];
    for ($i = 0; $i < 8; $i++) {
        $body = http_build_query(['team_id' => $t2, 'token' => $inv2, 'team_password' => 'geheim1', 'player_choice' => 'new', 'player_name' => "P$i"]);
        $s = stream_socket_client("tcp://127.0.0.1:$port", $en, $es, 5);
        fwrite($s, "POST /join.php?team=$t2&token=$inv2 HTTP/1.1\r\nHost: x\r\nConnection: close\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: " . strlen($body) . "\r\n\r\n$body");
        $socks[] = $s;
    }
    foreach ($socks as $s) {
        stream_get_contents($s);
        fclose($s);
    }
    $par = json_decode(file_get_contents("$lobbyDir/$t2.json"), true);
    $names = array_column($par['players'], 'name');
    // Note: this passed 3/3 even with the join lock removed, so it documents the behaviour but does not prove the lock.
    check(count($par['players']) === 8, 'alle 8 gleichzeitigen Beitritte stehen in der Lobby (' . count($par['players']) . ')');
    check(count(array_filter($par['players'], fn($p) => !empty($p['is_host']))) === 1, 'genau ein Host');
    check(count(array_filter($par['players'], fn($p) => count($p['token_hashes'] ?? []) === 1)) === count($par['players']), 'jeder Spieler hat genau ein Token');

    echo "\nGeheimhaltung\n";
    $allTokens = [$annaToken, $phoneToken, $benToken, $wellFormedWrong];
    $leak = false;
    foreach ($allTokens as $t) {
        $leak = $leak || tree_contains($work . '/data', $t) || strpos((string)file_get_contents($log), $t) !== false;
    }
    check(!$leak, 'kein Klartext-Token in Datendateien oder Server-Log');
    check(strpos((string)file_get_contents($log), 'Warning') === false && strpos((string)file_get_contents($log), 'Fatal') === false, 'keine PHP-Warnungen im Server-Log');
} finally {
    proc_terminate($proc);
    proc_close($proc);
    remove_tree($work);
    @unlink($log);
}

$code = $failures ? 1 : 0;
echo "\n" . ($code === 0 ? "ERGEBNIS: OK" : "ERGEBNIS: FEHLGESCHLAGEN") . " ($checks Prüfungen, " . count($failures) . " Fehler)\n";
foreach ($failures as $f) {
    echo " - $f\n";
}
echo "exit-code: $code\n";
exit($code);
