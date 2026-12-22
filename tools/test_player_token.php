<?php
// Browser-free check of the player token flow.
//
//   docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/app:ro -w /app php:8.3-cli \
//       php tools/test_player_token.php; echo "exit=$?"
//
// Copies the app into a temp directory (own data dir, nothing in the repo is touched),
// starts `php -S` there and plays through: join, receive token, throw the session away,
// continue with the token, be refused with a wrong one. Exit code 0 = all checks passed.

require __DIR__ . '/testlib.php';

$root = dirname(__DIR__);
$app = make_app($root, [], true, 4);
$work = $app['work'];
$log = $app['log'];
$port = $app['port'];

$base = $app['base'];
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

    echo "\nRejoin per Auswahl + Teampasswort (leerer Akku, geliehenes Gerät)\n";
    $ben = new Browser($base);
    $join($ben, ['player_name' => 'Ben']);
    $r = $ben->request('GET', '/lobby.php?team=' . $teamId);
    preg_match('/data-new-token="([^"]*)"/', $r['body'], $m);
    $benToken = $m[1] ?? '';
    $benId = json_decode(file_get_contents($lobbyFile), true)['players'][1]['player_id'] ?? '';
    $ben2 = new Browser($base);
    $ben2->request('GET', '/api/state.php?team_id=' . $teamId, [], ['X-Player-Token: ' . $benToken]); // Ben's first device is in
    $r = $ben->request('POST', '/api/action.php', ['team_id' => $teamId, 'action' => 'start_game', 'depth' => 2], ['X-Player-Token: ' . $benToken]);
    check($r['status'] === 200 && (json_decode($r['body'], true)['error'] ?? '') === 'Only host', 'Ben (nur Token) ist erkannt, aber nicht Host');

    $r = $join(new Browser($base), ['player_choice' => $annaId]);
    check($r['status'] === 200 && $r['location'] === null && strpos($r['body'], 'Rückkehr-Link') !== false, 'Rejoin des Gastgebers per Passwort wird abgelehnt (Hinweis auf Rückkehr-Link)');
    check(count(json_decode(file_get_contents($lobbyFile), true)['players'][0]['token_hashes']) === 1, 'Ablehnung hat die Token des Gastgebers nicht angefasst');
    $r = $stranger->request('GET', '/api/state.php?team_id=' . $teamId, [], ['X-Player-Token: ' . $annaToken]);
    check($r['status'] === 200, 'Gastgeber-Token gilt weiter');

    $benPhone = new Browser($base);
    $r = $join($benPhone, ['player_choice' => $benId]);
    check($r['status'] === 302, 'Rejoin eines normalen Spielers funktioniert');
    $r = $benPhone->request('GET', '/lobby.php?team=' . $teamId);
    preg_match('/data-new-token="([^"]*)"/', $r['body'], $m);
    $phoneToken = $m[1] ?? '';
    check($phoneToken !== '' && $phoneToken !== $benToken, 'Rejoin liefert ein neues Token');
    $r = (new Browser($base))->request('GET', '/api/state.php?team_id=' . $teamId, [], ['X-Player-Token: ' . $benToken]);
    check($r['status'] === 403 && $r['body'] === $NOT_JOINED, 'das alte Token ist entwertet');
    $r = $ben->request('GET', '/api/state.php?team_id=' . $teamId);
    check($r['status'] === 403 && $r['body'] === $NOT_JOINED, 'auch die alte Session des Spielers ist entwertet');
    $r = $ben2->request('GET', '/api/state.php?team_id=' . $teamId);
    check($r['status'] === 403, 'ebenso jede weitere alte Session');
    $r = (new Browser($base))->request('GET', '/api/state.php?team_id=' . $teamId, [], ['X-Player-Token: ' . $phoneToken]);
    $state = json_decode($r['body'], true);
    check($r['status'] === 200, 'das neue Token gilt');
    $notices = $state['lobby']['notices'] ?? [];
    check(count($notices) === 1 && $notices[0]['type'] === 'rejoin' && $notices[0]['name'] === 'Ben', 'Rejoin ist für alle sichtbar: Hinweis „Ben ist neu beigetreten“ in der Lobby');
    $r = $anna->request('GET', '/api/state.php?team_id=' . $teamId);
    check(strpos($r['body'], '"notices"') !== false && strpos($r['body'], $benToken) === false, 'andere Spieler sehen den Hinweis');
    $joinPage = (new Browser($base))->request('GET', '/join.php?team=' . $teamId . '&token=' . $invite);
    check(preg_match('/value="' . preg_quote($annaId, '/') . '"[^>]*disabled/', $joinPage['body']) === 1, 'Beitrittsformular: Gastgeber nicht auswählbar');

    echo "\nGastgeber-Notweg: erst nach 10 Minuten ohne Lebenszeichen\n";
    $setHostSeen = function (int $secondsAgo) use ($lobbyFile) {
        $l = json_decode(file_get_contents($lobbyFile), true);
        $l['players'][0]['last_seen'] = time() - $secondsAgo;
        file_put_contents($lobbyFile, json_encode($l));
    };
    $setHostSeen(9 * 60);
    $r = $join(new Browser($base), ['player_choice' => $annaId]);
    check($r['status'] === 200 && $r['location'] === null, 'Gastgeber vor 9 Minuten gesehen: Rejoin per Passwort wird abgelehnt');
    $setHostSeen(11 * 60);
    $joinPage = (new Browser($base))->request('GET', '/join.php?team=' . $teamId . '&token=' . $invite);
    check(preg_match('/value="' . preg_quote($annaId, '/') . '"[^>]*disabled/', $joinPage['body']) === 0, 'Beitrittsformular: nach 11 Minuten ist der Gastgeber wählbar');
    $annaNew = new Browser($base);
    $r = $join($annaNew, ['player_choice' => $annaId, 'team_password' => 'falsch']);
    check($r['status'] === 200 && $r['location'] === null, 'mit falschem Teampasswort auch dann nicht');
    $r = $join($annaNew, ['player_choice' => $annaId]);
    check($r['status'] === 302, 'Gastgeber vor 11 Minuten gesehen: Rejoin mit Teampasswort geht');
    $r = $annaNew->request('GET', '/lobby.php?team=' . $teamId);
    preg_match('/data-new-token="([^"]*)"/', $r['body'], $m);
    $annaToken2 = $m[1] ?? '';
    check($annaToken2 !== '' && $annaToken2 !== $annaToken, 'Gastgeber bekommt ein neues Token');
    $r = (new Browser($base))->request('GET', '/api/state.php?team_id=' . $teamId, [], ['X-Player-Token: ' . $annaToken]);
    check($r['status'] === 403, 'das alte Gastgeber-Token ist entwertet');
    $r = $anna->request('GET', '/api/state.php?team_id=' . $teamId);
    check($r['status'] === 403, 'die alte Gastgeber-Session ist entwertet');
    $r = (new Browser($base))->request('GET', '/api/state.php?team_id=' . $teamId, [], ['X-Player-Token: ' . $annaToken2]);
    $st = json_decode($r['body'], true);
    $names = array_column($st['lobby']['notices'] ?? [], 'name');
    check($r['status'] === 200 && in_array('Anna', $names, true), 'Ankündigung „Anna ist neu beigetreten“ steht in der Lobby');
    check(($st['lobby']['players'][0]['is_host'] ?? false) === true, 'Anna ist weiterhin Gastgeber');
    // being seen closes the seat again
    $annaNew->request('GET', '/api/state.php?team_id=' . $teamId);
    $r = $join(new Browser($base), ['player_choice' => $annaId]);
    check($r['status'] === 200 && $r['location'] === null, 'sobald der Gastgeber wieder auftaucht, ist sein Platz wieder zu');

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
    // A session exactly as the old code wrote it: player_id and team_id, no epoch.
    $sid = 'legacysession' . bin2hex(random_bytes(6));
    $dir = ini_get('session.save_path') ?: sys_get_temp_dir();
    file_put_contents("$dir/sess_$sid", 'player_id|s:11:"oldplayer01";team_id|s:' . strlen($legacyTeam) . ':"' . $legacyTeam . '";');
    $olga->cookies['PHPSESSID'] = $sid;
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

    echo "\nTeam-IDs und Admin\n";
    $r = (new Browser($base))->request('GET', '/join.php?team=' . urlencode('../teams/' . $teamId) . '&token=' . $invite);
    check(strpos($r['body'], 'Testteam') === false, 'join.php (GET): Team-ID mit Pfadanteilen liest keine Teamdatei');
    $r = (new Browser($base))->request('POST', '/join.php', ['team_id' => '../teams/' . $teamId, 'token' => $invite, 'team_password' => 'geheim1', 'player_choice' => 'new', 'player_name' => 'X']);
    check($r['status'] === 200 && strpos($r['body'], 'Team nicht gefunden') !== false, 'join.php (POST): Team-ID mit Pfadanteilen wird abgewiesen');
    $r = (new Browser($base))->request('POST', '/join.php', ['team_id' => '', 'team_identifier' => '../teams/' . $teamId, 'token' => $invite, 'team_password' => 'geheim1', 'player_choice' => 'new', 'player_name' => 'X']);
    check(strpos($r['body'], 'Testteam') === false, 'join.php (POST): auch über team_identifier kein Pfad');

    $admin = new Browser($base);
    $r = $admin->request('POST', '/admin.php', ['action' => 'login', 'admin_password' => 'change-me-admin']);
    check(strpos($r['body'], 'Admin-Login erfolgreich') === false && strpos($r['body'], 'Fragenkatalog') === false, 'Admin-Login mit dem Beispielpasswort „change-me-admin“ wird verweigert');
    check(strpos($r['body'], 'config.local.php') !== false, 'Hinweis nennt config.local.php');
    $app2 = make_app($root, ['admin_password' => 'ein-langes-eigenes-passwort'], true, 2);
    $admin2 = new Browser($app2['base']);
    $r = $admin2->request('POST', '/admin.php', ['action' => 'login', 'admin_password' => 'change-me-admin']);
    check(strpos($r['body'], 'Admin-Login erfolgreich') === false, 'mit eigenem Passwort: das Beispielpasswort geht nicht');
    $r = $admin2->request('POST', '/admin.php', ['action' => 'login', 'admin_password' => 'ein-langes-eigenes-passwort']);
    check(strpos($r['body'], 'Admin-Login erfolgreich') !== false, 'mit eigenem Passwort: Login geht');
    stop_app($app2);

    $ignore = file_exists($root . '/.gitignore') ? file($root . '/.gitignore', FILE_IGNORE_NEW_LINES) : [];
    check(in_array('data/', $ignore, true) && in_array('config.local.php', $ignore, true), '.gitignore schließt data/ und config.local.php aus');


    echo "\nSpielernamen sind Text\n";
    $namesBrowser = new Browser($app['base']);
    $joinT2 = fn(string $name) => $namesBrowser->request('POST', "/join.php?team=$t2&token=$inv2", ['team_id' => $t2, 'token' => $inv2,
        'team_password' => 'geheim1', 'player_choice' => 'new', 'player_name' => $name]);
    $joinT2("Ev\x00e\x07\u{202E}  x<b>");
    $joinT2(str_repeat('ä', 100));
    $joinT2("\x00\x01 \u{200B}");
    $stored = array_column(json_decode(file_get_contents("$lobbyDir/$t2.json"), true)['players'], 'name');
    check(in_array('Ev e x<b>', $stored, true), 'Steuer- und Formatzeichen (NUL, BEL, Richtungsumschalter) werden entfernt, Mehrfach-Leerzeichen zusammengefasst');
    check(in_array(str_repeat('ä', 40), $stored, true), 'Namen sind auf 40 Zeichen begrenzt (nicht Bytes)');
    check(count($stored) === 10, 'ein Name, der nur aus Steuerzeichen besteht, wird nicht angelegt');

    echo "\nGeheimhaltung\n";
    $allTokens = [$annaToken, $annaToken2, $phoneToken, $benToken, $wellFormedWrong];
    $leak = false;
    foreach (array_filter($allTokens) as $t) {
        $leak = $leak || tree_contains($work . '/data', $t) || strpos((string)file_get_contents($log), $t) !== false;
    }
    check(!$leak, 'kein Klartext-Token in Datendateien oder Server-Log');
    check(strpos((string)file_get_contents($log), 'Warning') === false && strpos((string)file_get_contents($log), 'Fatal') === false, 'keine PHP-Warnungen im Server-Log');
} finally {
    stop_app($app);
}

finish();
