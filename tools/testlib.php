<?php
// Shared helpers for the tools/test_*.php scripts: temp copy of the app, `php -S`, a tiny
// cookie-keeping HTTP client and a check() that counts failures. Nothing here touches the
// repository's own data/ directory.

error_reporting(E_ALL);

const TEST_TMP_PREFIX = 'pyramid-test-';

$GLOBALS['test_checks'] = 0;
$GLOBALS['test_failures'] = [];

function check(bool $ok, string $label): void
{
    $GLOBALS['test_checks']++;
    echo ($ok ? '  ok    ' : '  FAIL  ') . $label . "\n";
    if (!$ok) {
        $GLOBALS['test_failures'][] = $label;
    }
}

/** Prints the verdict and exits with 0 (all ok) or 1. */
function finish(): void
{
    $failures = $GLOBALS['test_failures'];
    $code = $failures ? 1 : 0;
    echo "\n" . ($code === 0 ? 'ERGEBNIS: OK' : 'ERGEBNIS: FEHLGESCHLAGEN') . " ({$GLOBALS['test_checks']} Prüfungen, " . count($failures) . " Fehler)\n";
    foreach ($failures as $f) {
        echo " - $f\n";
    }
    echo "exit-code: $code\n";
    exit($code);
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
    if ($dir === '' || $dir === '/' || strpos($dir, sys_get_temp_dir() . '/' . TEST_TMP_PREFIX) !== 0 || !is_dir($dir)) {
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

/**
 * Copies the app (from $root) into a temp dir with its own data directory and, optionally,
 * starts `php -S` on a free port. Returns ['work','app','data','lobbies','port','base','log','proc'].
 */
function make_app(string $root, array $config = [], bool $serve = true, int $workers = 4): array
{
    $work = sys_get_temp_dir() . '/' . TEST_TMP_PREFIX . bin2hex(random_bytes(4));
    copy_tree($root, $work . '/app');
    mkdir($work . '/data', 0775, true);
    $config += [
        'data_path' => $work . '/data',
        'teams_path' => $work . '/data/teams',
        'lobbies_path' => $work . '/data/lobbies',
        'custom_questions_path' => $work . '/data/custom',
    ];
    file_put_contents($work . '/app/config.local.php', '<?php return ' . var_export($config, true) . ';');
    $app = ['work' => $work, 'app' => $work . '/app', 'data' => $work . '/data', 'lobbies' => $work . '/data/lobbies',
        'log' => $work . '.server.log', 'proc' => null, 'port' => 0, 'base' => ''];
    if ($serve) {
        $sock = stream_socket_server('tcp://127.0.0.1:0');
        $app['port'] = (int)explode(':', stream_socket_get_name($sock, false))[1];
        fclose($sock);
        $app['proc'] = proc_open(
            ['php', '-S', '127.0.0.1:' . $app['port'], '-t', $work . '/app'],
            [0 => ['file', '/dev/null', 'r'], 1 => ['file', $app['log'], 'w'], 2 => ['file', $app['log'], 'a']],
            $pipes,
            null,
            ['PHP_CLI_SERVER_WORKERS' => (string)$workers, 'PATH' => getenv('PATH')]
        );
        for ($i = 0; $i < 50; $i++) {
            $c = @fsockopen('127.0.0.1', $app['port'], $en, $es, 0.2);
            if ($c) {
                fclose($c);
                break;
            }
            usleep(100000);
        }
        $app['base'] = 'http://127.0.0.1:' . $app['port'];
    }
    return $app;
}

function stop_app(array $app): void
{
    if ($app['proc']) {
        proc_terminate($app['proc']);
        proc_close($app['proc']);
    }
    remove_tree($app['work']);
    @unlink($app['log']);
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
        $opts = ['method' => $method, 'ignore_errors' => true, 'follow_location' => 0, 'timeout' => 20];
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

    /** Sends several POSTs at the very same time on separate sockets; returns their status lines/bodies. */
    public static function parallelPosts(string $base, array $jobs): array
    {
        $parts = parse_url($base);
        $socks = [];
        foreach ($jobs as $i => ['path' => $path, 'form' => $form, 'browser' => $browser]) {
            $body = http_build_query($form);
            $cookie = $browser && $browser->cookies ? "Cookie: " . implode('; ', array_map(fn($k, $v) => "$k=$v", array_keys($browser->cookies), $browser->cookies)) . "\r\n" : '';
            $s = stream_socket_client('tcp://' . $parts['host'] . ':' . $parts['port'], $en, $es, 5);
            fwrite($s, "POST $path HTTP/1.1\r\nHost: x\r\nConnection: close\r\n$cookie" . "Content-Type: application/x-www-form-urlencoded\r\nContent-Length: " . strlen($body) . "\r\n\r\n$body");
            $socks[$i] = $s;
        }
        $out = [];
        foreach ($socks as $i => $s) {
            $raw = stream_get_contents($s);
            fclose($s);
            [$head, $body] = array_pad(explode("\r\n\r\n", $raw, 2), 2, '');
            preg_match('#^HTTP/\S+ (\d+)#', $head, $m);
            $out[$i] = ['status' => (int)($m[1] ?? 0), 'body' => $body];
        }
        return $out;
    }
}
