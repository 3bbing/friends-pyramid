<?php
// Shared utilities for filesystem-backed storage and session handling.

function load_config(): array
{
    static $config;
    if ($config !== null) {
        return $config;
    }
    $base = __DIR__ . '/../config.sample.php';
    $config = require $base;
    $local = __DIR__ . '/../config.local.php';
    if (file_exists($local)) {
        $config = array_replace_recursive($config, require $local);
    }
    return $config;
}

function ensure_directories(): void
{
    $config = load_config();
    foreach ([
        $config['data_path'],
        $config['teams_path'],
        $config['lobbies_path'],
        $config['custom_questions_path'] ?? ($config['data_path'] . '/custom_questions'),
        $config['data_path'] . '/pools',
    ] as $dir) {
        if (!is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
    }
}

function system_status(): array
{
    $config = load_config();
    $pools = available_question_pools();
    $poolSummaries = [];
    foreach ($pools as $key => $meta) {
        $poolSummaries[] = [
            'label' => ($meta['label'] ?? $key),
            'key' => $key,
            'count' => count(read_json_file($meta['path']) ?? []),
            'path' => $meta['path'],
        ];
    }

    return [
        [
            'label' => 'PHP-Version ≥ 8.0',
            'ok' => PHP_VERSION_ID >= 80000,
            'detail' => PHP_VERSION,
        ],
        [
            'label' => 'Datenverzeichnis beschreibbar',
            'ok' => is_writable($config['data_path']),
            'detail' => $config['data_path'],
        ],
        [
            'label' => 'Teams-Storage beschreibbar',
            'ok' => is_writable($config['teams_path']),
            'detail' => $config['teams_path'],
        ],
        [
            'label' => 'Lobbies-Storage beschreibbar',
            'ok' => is_writable($config['lobbies_path']),
            'detail' => $config['lobbies_path'],
        ],
        [
            'label' => 'Pools-Verzeichnis beschreibbar',
            'ok' => is_writable($config['data_path'] . '/pools'),
            'detail' => $config['data_path'] . '/pools',
        ],
        [
            'label' => 'Custom-Fragen beschreibbar',
            'ok' => is_writable($config['custom_questions_path'] ?? ($config['data_path'] . '/custom_questions')),
            'detail' => $config['custom_questions_path'] ?? ($config['data_path'] . '/custom_questions'),
        ],
        [
            'label' => 'Fragenpools geladen',
            'ok' => !empty($poolSummaries),
            'detail' => implode(', ', array_map(fn($p) => $p['label'] . ' (' . $p['count'] . ')', $poolSummaries)),
        ],
        [
            'label' => 'OpenAI konfiguriert (optional)',
            'ok' => openai_enabled(),
            'detail' => openai_enabled() ? 'aktiv' : 'nicht gesetzt',
        ],
    ];
}

function random_id(int $length = 12): string
{
    return bin2hex(random_bytes($length));
}

function read_json_file(string $path): ?array
{
    if (!file_exists($path)) {
        return null;
    }
    $content = file_get_contents($path);
    $data = json_decode($content, true);
    return is_array($data) ? $data : null;
}

/**
 * Writes a JSON file atomically: into a temporary file in the same directory, then rename().
 * A concurrent reader sees either the old or the new content, never a half-written file.
 * (The previous version truncated the target and wrote into it, so a reader in between got
 * an empty file.) Callers that read-modify-write must hold a lock, see with_lock().
 */
function write_json_file(string $path, array $data): void
{
    $dir = dirname($path);
    if (!is_dir($dir)) {
        mkdir($dir, 0775, true);
    }
    $tmp = $dir . '/.' . basename($path) . '.' . bin2hex(random_bytes(6)) . '.tmp';
    $fp = fopen($tmp, 'xb');
    if (!$fp) {
        throw new RuntimeException('Cannot open ' . $path);
    }
    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    $ok = $json !== false && fwrite($fp, $json) === strlen($json) && fflush($fp);
    if ($ok && function_exists('fsync')) {
        fsync($fp);
    }
    fclose($fp);
    if (!$ok) {
        @unlink($tmp);
        throw new RuntimeException('Cannot write ' . $path);
    }
    @chmod($tmp, file_exists($path) ? (fileperms($path) & 0777) : 0664);
    if (!rename($tmp, $path)) {
        @unlink($tmp);
        throw new RuntimeException('Cannot replace ' . $path);
    }
}

/** Runs $fn while holding an exclusive lock on $lockFile. Re-entrant within one request. */
function with_lock(string $lockFile, callable $fn)
{
    $held = &lock_registry();
    if (isset($held[$lockFile])) {
        return $fn();
    }
    $fp = fopen($lockFile, 'c');
    if (!$fp) {
        throw new RuntimeException('Cannot open lock');
    }
    flock($fp, LOCK_EX);
    $held[$lockFile] = $fp;
    try {
        return $fn();
    } finally {
        unset($held[$lockFile]);
        flock($fp, LOCK_UN);
        fclose($fp);
    }
}

/** Locks taken in this request (path => handle). */
function &lock_registry(): array
{
    static $held = [];
    return $held;
}

function team_lock_path(string $teamId): string
{
    if (!is_valid_team_id($teamId)) {
        throw new InvalidArgumentException('Invalid team id');
    }
    return load_config()['lobbies_path'] . '/' . $teamId . '.lock';
}

/** Serialises every read-modify-write on one lobby. */
function with_team_lock(string $teamId, callable $fn)
{
    return with_lock(team_lock_path($teamId), $fn);
}

/**
 * Takes the lobby lock for the rest of the request (released when the script ends, also on
 * exit). api/action.php uses it so that load, change and save of a lobby are one step.
 */
function hold_team_lock(string $teamId): void
{
    $held = &lock_registry();
    $path = team_lock_path($teamId);
    if (isset($held[$path])) {
        return;
    }
    $fp = fopen($path, 'c');
    if (!$fp) {
        throw new RuntimeException('Cannot open lock');
    }
    flock($fp, LOCK_EX);
    $held[$path] = $fp;
}

function load_team(string $teamId): ?array
{
    if (!is_valid_team_id($teamId)) {
        return null; // the id becomes part of a file name
    }
    $config = load_config();
    $file = $config['teams_path'] . '/' . $teamId . '.json';
    return read_json_file($file);
}

function save_team(array $team): void
{
    $config = load_config();
    $file = $config['teams_path'] . '/' . $team['id'] . '.json';
    write_json_file($file, $team);
}

function find_team_by_identifier(string $identifier): ?array
{
    $team = load_team($identifier);
    if ($team) {
        return $team;
    }

    $config = load_config();
    $files = glob($config['teams_path'] . '/*.json');
    foreach ($files as $file) {
        $data = read_json_file($file);
        if ($data && isset($data['name']) && strcasecmp($data['name'], $identifier) === 0) {
            return $data;
        }
    }

    return null;
}

function load_lobby(string $teamId): array
{
    if (!is_valid_team_id($teamId)) {
        throw new InvalidArgumentException('Invalid team id');
    }
    $config = load_config();
    $file = $config['lobbies_path'] . '/' . $teamId . '.json';
    if (!file_exists($file)) {
        // Create under the lock and only if still missing, so two first requests cannot overwrite each other.
        with_team_lock($teamId, function () use ($file, $teamId) {
            if (!file_exists($file)) {
                write_json_file($file, [
                    'team_id' => $teamId,
                    'lobby_id' => $teamId,
                    'players' => [],
                    'round_history' => [],
                    'game_state' => [
                        'phase' => 'LOBBY_WAITING',
                        'round_index' => 0,
                        'active_player_id' => null,
                        'pyramid' => null,
                        'answers_by_player' => [],
                        'finished' => [],
                        'scores' => [],
                        'totals' => [],
                        'timer_seconds' => 0,
                        'started_at' => null,
                    ],
                ]);
            }
        });
    }
    $data = read_json_file($file);
    if ($data === null) {
        // The file exists but cannot be read. Never "repair" that by writing an empty lobby over it.
        throw new RuntimeException('Lobby file unreadable');
    }
    if (!isset($data['round_history']) || !is_array($data['round_history'])) {
        $data['round_history'] = [];
    }
    return $data;
}

function save_lobby(array $lobby): void
{
    $config = load_config();
    $file = $config['lobbies_path'] . '/' . $lobby['team_id'] . '.json';
    write_json_file($file, $lobby);
}

function pool_registry_path(): string
{
    $config = load_config();
    return $config['data_path'] . '/pools/registry.json';
}

function load_pool_registry(): array
{
    $path = pool_registry_path();
    $data = read_json_file($path);
    return is_array($data) ? $data : [];
}

function save_pool_registry(array $registry): void
{
    write_json_file(pool_registry_path(), $registry);
}

function available_question_pools(): array
{
    $config = load_config();
    $defaults = $config['question_pools'] ?? [
        'basic' => [
            'label' => 'Standard',
            'path' => __DIR__ . '/../questions/questions.json',
            'default' => true,
        ],
    ];
    $registry = load_pool_registry();
    return array_replace($defaults, $registry);
}

function load_custom_questions(?string $teamId = null): array
{
    $config = load_config();
    $dir = $config['custom_questions_path'] ?? ($config['data_path'] . '/custom_questions');
    $pool = [];
    $files = [];
    if (is_dir($dir)) {
        $files = glob($dir . '/*.json');
    }
    foreach ($files as $file) {
        $filename = basename($file);
        if ($filename === 'global.json' || ($teamId && $filename === $teamId . '.json')) {
            $data = read_json_file($file);
            if (is_array($data)) {
                $pool = array_merge($pool, $data);
            }
        }
    }
    return $pool;
}

function load_questions_pool(?array $poolKeys = null, ?string $teamId = null): array
{
    $pools = available_question_pools();
    if ($poolKeys === null || empty($poolKeys)) {
        $poolKeys = array_keys(array_filter($pools, fn($p) => !empty($p['default'])));
    }
    $cards = [];
    foreach ($poolKeys as $key) {
        if (!isset($pools[$key])) {
            continue;
        }
        $data = read_json_file($pools[$key]['path']) ?? [];
        if (is_array($data)) {
            $cards = array_merge($cards, $data);
        }
    }
    $cards = array_merge($cards, load_custom_questions($teamId));
    return array_values(array_filter($cards, function ($card) {
        return isset($card['question'], $card['optionA'], $card['optionB']);
    }));
}

function find_player(array $lobby, string $playerId): ?array
{
    foreach ($lobby['players'] as $p) {
        if ($p['player_id'] === $playerId) {
            return $p;
        }
    }
    return null;
}

function ensure_session(): void
{
    if (session_status() !== PHP_SESSION_ACTIVE) {
        session_start();
    }
}

// ---------------------------------------------------------------------------
// Player identity: session (convenient default) or player token (survives
// session expiry). A token is a credential: it is only ever stored as a hash,
// never logged, never echoed back in an error message.
// ---------------------------------------------------------------------------

const PLAYER_TOKEN_MAX_PER_PLAYER = 5;
// The host seat can be taken over with the team password only after the host has not been
// seen for this long (see join.php). "Seen" = any authenticated API request, noted at most once a minute.
const HOST_REJOIN_AFTER_SECONDS = 600;
const LAST_SEEN_RESOLUTION_SECONDS = 60;

function is_valid_team_id(string $teamId): bool
{
    // Also keeps path separators and "." out of the lobby file name.
    return (bool)preg_match('/^[A-Za-z0-9_-]{1,64}$/', $teamId);
}

function generate_player_token(): string
{
    // 32 random bytes, URL-safe base64 without padding (43 characters).
    return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
}

function is_well_formed_player_token(string $token): bool
{
    return (bool)preg_match('/^[A-Za-z0-9_-]{43}$/', $token);
}

function hash_player_token(string $token): string
{
    // The token is 256 bits of randomness, so a plain SHA-256 is sufficient.
    return hash('sha256', $token);
}

/** The token sent by the client: header only, so it never ends up in a URL or access log. */
function request_player_token(): ?string
{
    $token = $_SERVER['HTTP_X_PLAYER_TOKEN'] ?? '';
    return (is_string($token) && $token !== '') ? $token : null;
}

/** Token hashes of a player. Lobbies written before tokens existed have no such field. */
function player_token_hashes(array $player): array
{
    $hashes = $player['token_hashes'] ?? [];
    return is_array($hashes) ? array_values(array_filter($hashes, 'is_string')) : [];
}

/**
 * Finds the player a token belongs to. Walks all players and hashes without an
 * early exit and compares in constant time, so neither a wrong token nor an
 * unknown player can be told apart from the outside.
 */
function find_player_by_token(array $lobby, string $token): ?array
{
    if (!is_well_formed_player_token($token)) {
        return null;
    }
    $hash = hash_player_token($token);
    $found = null;
    foreach (($lobby['players'] ?? []) as $player) {
        foreach (player_token_hashes($player) as $stored) {
            if (hash_equals($stored, $hash) && $found === null) {
                $found = $player;
            }
        }
    }
    return $found;
}

/**
 * Issues an additional token for a player (one per device; the oldest drops out
 * after PLAYER_TOKEN_MAX_PER_PLAYER). Returns the plain token, which exists
 * nowhere else. Caller saves the lobby.
 */
function add_player_token(array &$lobby, string $playerId): ?string
{
    foreach ($lobby['players'] as &$player) {
        if (($player['player_id'] ?? null) === $playerId) {
            $token = generate_player_token();
            $hashes = player_token_hashes($player);
            $hashes[] = hash_player_token($token);
            $player['token_hashes'] = array_slice($hashes, -PLAYER_TOKEN_MAX_PER_PLAYER);
            return $token;
        }
    }
    return null;
}

/** Hands out a new token to a player who comes back by team password: all earlier tokens and sessions of that player stop working, and everyone sees a notice. Caller saves the lobby. */
function rejoin_player(array &$lobby, string $playerId): ?array
{
    foreach ($lobby['players'] as &$player) {
        if (($player['player_id'] ?? null) === $playerId) {
            $token = generate_player_token();
            $player['token_hashes'] = [hash_player_token($token)];
            $player['auth_epoch'] = player_epoch($player) + 1;
            $player['last_seen'] = time();
            $lobby['notices'][] = ['type' => 'rejoin', 'player_id' => $playerId, 'name' => $player['name'] ?? '', 'at' => time()];
            $lobby['notices'] = array_slice($lobby['notices'], -20);
            return ['token' => $token, 'epoch' => $player['auth_epoch']];
        }
    }
    return null;
}

function player_recently_seen(array $player): bool
{
    return time() - (int)($player['last_seen'] ?? 0) < HOST_REJOIN_AFTER_SECONDS;
}

/** Whether "Ich bin <player>" with the team password is allowed: always, except for a host who is still around. */
function rejoin_allowed(array $player): bool
{
    return empty($player['is_host']) || !player_recently_seen($player);
}

/** Notes that the player is around. A lobby write at most once per minute and player, not one per poll. */
function touch_player_seen(string $teamId, array $player): void
{
    if (time() - (int)($player['last_seen'] ?? 0) < LAST_SEEN_RESOLUTION_SECONDS) {
        return;
    }
    with_team_lock($teamId, function () use ($teamId, $player) {
        $lobby = load_lobby($teamId);
        foreach ($lobby['players'] as &$p) {
            if (($p['player_id'] ?? null) === $player['player_id']) {
                if (time() - (int)($p['last_seen'] ?? 0) >= LAST_SEEN_RESOLUTION_SECONDS) {
                    $p['last_seen'] = time();
                    save_lobby($lobby);
                }
                return;
            }
        }
    });
}

/** Counts how often the player's earlier logins were revoked; a session is only valid for the epoch it was created in. */
function player_epoch(array $player): int
{
    return (int)($player['auth_epoch'] ?? 0);
}

/** Lobby as sent to clients: without credentials (token hashes). */
function public_lobby(array $lobby): array
{
    foreach ($lobby['players'] ?? [] as $i => $player) {
        unset($lobby['players'][$i]['token_hashes'], $lobby['players'][$i]['last_seen']);
    }
    return $lobby;
}

/**
 * Resolves the calling player or returns null. Accepts a valid player token
 * (X-Player-Token header) or the session. Every failure looks the same to the
 * caller: unknown team, unknown player, wrong token, no credentials.
 * Never creates a lobby file.
 */
function authenticate_player(string $teamId): ?array
{
    if (!is_valid_team_id($teamId)) {
        return null;
    }
    $config = load_config();
    $lobby = read_json_file($config['lobbies_path'] . '/' . $teamId . '.json');
    if (!is_array($lobby)) {
        return null;
    }
    $token = request_player_token();
    if ($token !== null) {
        $player = find_player_by_token($lobby, $token);
        if ($player) {
            // Session is expendable but handy: bring it back.
            ensure_session();
            $_SESSION['player_id'] = $player['player_id'];
            $_SESSION['team_id'] = $teamId;
            $_SESSION['player_epoch'] = player_epoch($player);
            return $player;
        }
    }
    ensure_session();
    if (!empty($_SESSION['player_id']) && !empty($_SESSION['team_id']) && $_SESSION['team_id'] === $teamId) {
        $player = find_player($lobby, $_SESSION['player_id']);
        // A rejoin by team password revokes older sessions of that player.
        if ($player && (int)($_SESSION['player_epoch'] ?? 0) === player_epoch($player)) {
            return $player;
        }
    }
    return null;
}

function require_player(string $teamId): array
{
    $player = authenticate_player($teamId);
    if (!$player) {
        http_response_code(403);
        echo json_encode(['error' => 'Not joined']);
        exit;
    }
    touch_player_seen($teamId, $player);
    return $player;
}

/** Page shown when a page request has no session: tries to resume with the stored token. */
function render_resume_page(string $teamId, string $target): void
{
    ?><!DOCTYPE html>
<html lang="de">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Verbinde …</title>
    <link rel="stylesheet" href="assets/css/main.css">
</head>
<body>
<div class="page" data-resume-team="<?= htmlspecialchars($teamId); ?>" data-resume-target="<?= htmlspecialchars($target); ?>">
    <main class="card">
        <p id="resume-status">Verbinde dich wieder mit deinem Spiel …</p>
        <noscript><p class="error">Bitte JavaScript aktivieren.</p></noscript>
    </main>
</div>
<script src="assets/js/identity.js"></script>
<script>PlayerIdentity.resumeFromPage();</script>
</body>
</html>
<?php
}

function build_pyramid_from_cards(array $cards, int $depth): array
{
    $nodeCount = (int)(($depth * ($depth + 1)) / 2);
    if ($nodeCount > count($cards)) {
        throw new RuntimeException('Not enough cards for requested depth');
    }
    $selected = [];
    shuffle($cards);
    foreach ($cards as $card) {
        if (count($selected) >= $nodeCount) {
            break;
        }
        $card['id'] = count($selected);
        $selected[] = $card;
    }
    return $selected;
}

function max_depth_for_cards(array $cards, int $cap = 6): int
{
    $count = count($cards);
    $depth = 0;
    while ($depth < $cap && ((($depth + 1) * ($depth + 2)) / 2) <= $count) {
        $depth++;
    }
    return max(1, $depth);
}

function validate_path(array $path, int $depth): bool
{
    return count($path) === $depth && !array_diff($path, ['L', 'R']);
}

function compute_scores(array $lobby): array
{
    $state = $lobby['game_state'];
    $depth = $state['pyramid']['depth'] ?? load_config()['default_depth'];
    $truthPath = $state['answers_by_player'][$state['active_player_id']] ?? [];
    $scores = [];
    foreach ($lobby['players'] as $player) {
        $playerId = $player['player_id'];
        if ($playerId === $state['active_player_id']) {
            continue;
        }
        $path = $state['answers_by_player'][$playerId] ?? [];
        $matches = 0;
        for ($i = 0; $i < $depth; $i++) {
            if (($truthPath[$i] ?? null) === ($path[$i] ?? null)) {
                $matches++;
            }
        }
        $leafMatch = $truthPath === $path;
        $scores[$playerId] = [
            'matches' => $matches,
            'leaf' => $leafMatch,
            'points' => $matches + ($leafMatch ? $depth : 0),
        ];
    }
    return $scores;
}

function append_round_history(array &$lobby): void
{
    if (!isset($lobby['round_history']) || !is_array($lobby['round_history'])) {
        $lobby['round_history'] = [];
    }
    $state = $lobby['game_state'] ?? [];
    if (empty($state['pyramid'])) {
        return;
    }
    $roundIndex = $state['round_index'] ?? 0;
    $startedAt = $state['started_at'] ?? null;
    foreach ($lobby['round_history'] as $entry) {
        if (($entry['round_index'] ?? null) === $roundIndex && ($entry['started_at'] ?? null) === $startedAt) {
            return;
        }
    }
    $lobby['round_history'][] = [
        'round_index' => $roundIndex,
        'active_player_id' => $state['active_player_id'] ?? null,
        'pyramid' => $state['pyramid'] ?? null,
        'answers_by_player' => $state['answers_by_player'] ?? [],
        'finished' => $state['finished'] ?? [],
        'scores' => $state['scores'] ?? [],
        'phase' => 'ROUND_REVEAL',
        'started_at' => $startedAt,
        'finished_at' => time(),
    ];
}

function finalize_round(array &$lobby): void
{
    $lobby['game_state']['scores'] = compute_scores($lobby);
    if (!isset($lobby['game_state']['totals'])) {
        $lobby['game_state']['totals'] = [];
    }
    foreach ($lobby['game_state']['scores'] as $pid => $score) {
        $lobby['game_state']['totals'][$pid] = ($lobby['game_state']['totals'][$pid] ?? 0) + ($score['points'] ?? 0);
    }
    append_round_history($lobby);
    $lobby['game_state']['phase'] = 'ROUND_REVEAL';
}

function current_player_rotation(array $lobby): ?string
{
    $players = $lobby['players'];
    if (empty($players)) {
        return null;
    }
    $index = $lobby['game_state']['round_index'] % count($players);
    return $players[$index]['player_id'];
}

/**
 * Player names are plain text. Stored without control and format characters (including
 * invisible direction overrides), single-spaced, at most 40 characters. The pages show them
 * as text (textContent / htmlspecialchars); this limits what can be stored in the first place.
 */
function sanitize_player_name(string $name): string
{
    $name = mb_scrub($name, 'UTF-8');
    $name = preg_replace('/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/u', ' ', $name) ?? '';
    $name = preg_replace('/\s+/u', ' ', $name) ?? '';
    return mb_substr(trim($name), 0, 40);
}

function sanitize_text(string $value, int $max): string
{
    $value = trim($value);
    $value = mb_substr($value, 0, $max);
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function sanitize_pool_key(string $key): string
{
    $key = strtolower(trim($key));
    $key = preg_replace('/[^a-z0-9_-]/', '-', $key);
    $key = trim($key, '-_');
    return $key ?: ('pool-' . substr(random_id(3), 0, 6));
}

function round_timeout_due(array $lobby): bool
{
    $state = $lobby['game_state'] ?? [];
    if (($state['phase'] ?? '') !== 'ROUND_ACTIVE') {
        return false;
    }
    $timer = (int)($state['timer_seconds'] ?? 0);
    $startedAt = (int)($state['started_at'] ?? 0);
    return $timer > 0 && $startedAt > 0 && time() >= ($startedAt + $timer);
}

/** Ends the round if its timer ran out. Call it with the lobby lock held (it saves). */
function apply_round_timeout(array &$lobby): void
{
    if (round_timeout_due($lobby)) {
        finalize_round($lobby);
        save_lobby($lobby);
    }
}

function openai_enabled(): bool
{
    $config = load_config();
    return !empty($config['openai']['api_key']);
}

function generate_cards_with_openai(string $prompt, int $maxCards = 7): array
{
    if (!openai_enabled()) {
        throw new RuntimeException('OpenAI deaktiviert');
    }
    $config = load_config();
    $prompt = trim($prompt);
    if ($prompt === '') {
        throw new RuntimeException('Prompt fehlt');
    }
    $rateFile = $config['data_path'] . '/openai_rate.lock';
    $last = file_exists($rateFile) ? (int)file_get_contents($rateFile) : 0;
    if (time() - $last < ($config['openai']['rate_limit_seconds'] ?? 30)) {
        throw new RuntimeException('Bitte kurz warten, Rate-Limit aktiv');
    }
    file_put_contents($rateFile, (string) time());

    $systemPrompt = 'Du erzeugst JSON-Arrays für ein Entscheidungs-Spiel. '
        . 'Antwort ausschließlich mit JSON-Array von Objekten: [{"question":"","optionA":"","optionB":""}]. '
        . 'Jede Frage max. 80 Zeichen, Optionen max. 30 Zeichen, deutsch, alltagstauglich und neutral. '
        . 'Liefere höchstens ' . $maxCards . ' Einträge. Thema: ' . $prompt;

    $payload = [
        'model' => $config['openai']['model'],
        'messages' => [
            ['role' => 'system', 'content' => 'Du bist ein Generator für kurze Entscheidungsfragen.'],
            ['role' => 'user', 'content' => $systemPrompt],
        ],
        'temperature' => 0.7,
        'max_tokens' => 400,
    ];

    $ch = curl_init('https://api.openai.com/v1/chat/completions');
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_HTTPHEADER, [
        'Authorization: Bearer ' . $config['openai']['api_key'],
        'Content-Type: application/json',
    ]);
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload));
    $response = curl_exec($ch);
    if ($response === false) {
        throw new RuntimeException('OpenAI Request fehlgeschlagen');
    }
    $json = json_decode($response, true);
    $text = $json['choices'][0]['message']['content'] ?? '';
    $cards = json_decode($text, true);
    $valid = [];
    if (is_array($cards)) {
        foreach ($cards as $card) {
            if (isset($card['question'], $card['optionA'], $card['optionB'])) {
                $valid[] = [
                    'question' => sanitize_text($card['question'], 80),
                    'optionA' => sanitize_text($card['optionA'], 30),
                    'optionB' => sanitize_text($card['optionB'], 30),
                ];
            }
        }
    }
    if (empty($valid)) {
        throw new RuntimeException('Keine validen Karten generiert');
    }
    return array_slice($valid, 0, $maxCards);
}

function list_custom_question_files(): array
{
    $config = load_config();
    $dir = $config['custom_questions_path'] ?? ($config['data_path'] . '/custom_questions');
    $files = [];
    if (!is_dir($dir)) {
        return $files;
    }
    foreach (glob($dir . '/*.json') as $file) {
        $files[] = $file;
    }
    return $files;
}

/** True only for files that list_custom_question_files() would show: the admin form must not read arbitrary paths. */
function is_custom_question_file(string $path): bool
{
    $real = realpath($path);
    if ($real === false) {
        return false;
    }
    foreach (list_custom_question_files() as $file) {
        if (realpath($file) === $real) {
            return true;
        }
    }
    return false;
}

function append_to_base_pool(array $cards): void
{
    $config = load_config();
    $basePath = $config['questions_path'];
    $base = read_json_file($basePath) ?? [];
    foreach ($cards as $card) {
        if (isset($card['question'], $card['optionA'], $card['optionB'])) {
            $base[] = $card;
        }
    }
    write_json_file($basePath, $base);
}

function save_question_pool(string $path, array $cards): void
{
    $clean = [];
    foreach ($cards as $card) {
        if (!isset($card['question'], $card['optionA'], $card['optionB'])) {
            continue;
        }
        $clean[] = [
            'question' => sanitize_text($card['question'], 80),
            'optionA' => sanitize_text($card['optionA'], 30),
            'optionB' => sanitize_text($card['optionB'], 30),
        ];
    }
    write_json_file($path, $clean);
}
