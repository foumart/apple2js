<?php
/**
 * Shared checks for the uthernet-*.php scripts.
 *
 * Origin, Sec-Fetch-Site and Referer keep other websites from using these
 * scripts through their visitors' browsers. They are not authentication:
 * any non-browser client can send the same headers. What actually limits
 * abuse is the per-address rate limit, the public-address check, and
 * uthernet-fetch.php handing pages back as inert bytes.
 */

/**
 * Requests allowed per visitor each minute and each day, and for all
 * visitors together each minute. uthernet-net.php answers other machines
 * with null and does no work, so it has no limit.
 */
const UTHERNET_LIMITS = array(
    'dns' => array('minute' => 3, 'day' => 150, 'all' => 60),
    'fetch' => array('minute' => 6, 'day' => 300, 'all' => 120),
);

function uthernet_guard($bucket)
{
    // Marks a response as coming from a script that ran. A static server
    // that returns this file's source does not send it.
    header('X-Uthernet: 1');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    if (uthernet_local_origin()) {
        // A page on a localhost dev server using this host as its relay.
        header('Access-Control-Allow-Origin: ' . $_SERVER['HTTP_ORIGIN']);
        header('Access-Control-Expose-Headers: X-Uthernet, X-Uthernet-Type');
        header('Vary: Origin');
    } elseif (!uthernet_same_site()) {
        http_response_code(403);
        header('Content-Type: text/plain');
        echo 'refused';
        exit;
    }
    if (array_key_exists($bucket, UTHERNET_LIMITS) && !uthernet_local_machine()) {
        uthernet_rate_limit($bucket, UTHERNET_LIMITS[$bucket]);
    }
}

/** True when the browser and this server are the same machine, as with XAMPP. */
function uthernet_local_machine()
{
    $addr = isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '';
    $loopback = $addr === '::1' || preg_match('/^(::ffff:)?127\./', $addr);
    // A reverse proxy on this machine also connects from loopback, so the
    // Host header must name this machine too.
    $host = uthernet_request_host();
    return $loopback && ($host === 'localhost' || $host === '127.0.0.1' || $host === '[::1]');
}

function uthernet_local_origin()
{
    $origin = isset($_SERVER['HTTP_ORIGIN']) ? $_SERVER['HTTP_ORIGIN'] : '';
    return preg_match('#^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$#', $origin) === 1;
}

function uthernet_same_site()
{
    $host = uthernet_request_host();
    if ($host === '') {
        return false;
    }
    $site = isset($_SERVER['HTTP_SEC_FETCH_SITE']) ? strtolower($_SERVER['HTTP_SEC_FETCH_SITE']) : '';
    if ($site === 'cross-site') {
        return false;
    }
    if ($site === 'same-origin' || $site === 'same-site') {
        return true;
    }
    $origin = uthernet_origin_host();
    if ($origin !== '') {
        return $origin === $host;
    }
    $referer = isset($_SERVER['HTTP_REFERER']) ? $_SERVER['HTTP_REFERER'] : '';
    $parts = $referer !== '' ? parse_url($referer) : false;
    return is_array($parts) && !empty($parts['host']) && strtolower($parts['host']) === $host;
}

function uthernet_request_host()
{
    $host = isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : '';
    return strtolower(preg_replace('/:\d+$/', '', $host));
}

function uthernet_origin_host()
{
    $origin = isset($_SERVER['HTTP_ORIGIN']) ? $_SERVER['HTTP_ORIGIN'] : '';
    $parts = $origin !== '' ? parse_url($origin) : false;
    if (!is_array($parts) || empty($parts['host'])) {
        return '';
    }
    return strtolower($parts['host']);
}

function uthernet_rate_limit($bucket, $limits)
{
    $dir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'uthernet-rl';
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    if (mt_rand(1, 200) === 1) {
        uthernet_prune_limits($dir);
    }
    $client = uthernet_client_key();
    $allowed = uthernet_hit($dir, $bucket . '|' . $client, $limits['minute'], 60)
        && uthernet_hit($dir, $bucket . '|day|' . $client, $limits['day'], 86400)
        && uthernet_hit($dir, $bucket . '|all', $limits['all'], 60);
    if (!$allowed) {
        http_response_code(429);
        header('Content-Type: text/plain');
        echo 'busy';
        exit;
    }
}

/**
 * Records one request under $key unless $max were already made in the
 * last $window seconds. A store that cannot be opened does not block.
 */
function uthernet_hit($dir, $key, $max, $window)
{
    $handle = @fopen($dir . DIRECTORY_SEPARATOR . hash('sha256', $key), 'c+');
    if ($handle === false) {
        return true;
    }
    flock($handle, LOCK_EX);
    $decoded = json_decode((string) stream_get_contents($handle), true);
    $now = time();
    $kept = array();
    foreach (is_array($decoded) ? $decoded : array() as $hit) {
        if ($hit > $now - $window) {
            $kept[] = $hit;
        }
    }
    $busy = count($kept) >= $max;
    if (!$busy) {
        $kept[] = $now;
        ftruncate($handle, 0);
        rewind($handle);
        fwrite($handle, json_encode($kept));
    }
    flock($handle, LOCK_UN);
    fclose($handle);
    return !$busy;
}

/** Every window is at most a day, so older files only hold expired hits. */
function uthernet_prune_limits($dir)
{
    $cutoff = time() - 2 * 86400;
    foreach (glob($dir . DIRECTORY_SEPARATOR . '*') ?: array() as $file) {
        if (@filemtime($file) < $cutoff) {
            @unlink($file);
        }
    }
}

/**
 * The visitor's address for the rate limits. One IPv6 connection usually
 * owns a whole /64, so those addresses count as one visitor.
 */
function uthernet_client_key()
{
    $addr = isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '0';
    $packed = @inet_pton($addr);
    if ($packed === false || strlen($packed) !== 16) {
        return $addr;
    }
    if (substr($packed, 0, 12) === str_repeat("\0", 10) . "\xff\xff") {
        return inet_ntop(substr($packed, 12));
    }
    return bin2hex(substr($packed, 0, 8)) . '::/64';
}

/** Sites on this server that Apple programs are meant to reach, such as GridLock's stage and score scripts. */
const UTHERNET_OWN_HOSTS_ALLOWED = array('a2.foumartgames.com');

/**
 * True when a fetch would come back to this server: a name under this
 * site's domain, or the address the server answers on. Such requests
 * would arrive from the server itself and get past any rule that trusts
 * its own address.
 */
function uthernet_own_target($host, $ip = null)
{
    $host = strtolower(rtrim($host, '.'));
    if (in_array($host, UTHERNET_OWN_HOSTS_ALLOWED, true)) {
        return false;
    }
    $site = preg_replace('/^www\./', '', uthernet_request_host());
    if ($site !== '' && ($host === $site || substr($host, -strlen($site) - 1) === '.' . $site)) {
        return true;
    }
    $own = isset($_SERVER['SERVER_ADDR']) ? $_SERVER['SERVER_ADDR'] : '';
    return $ip !== null && $own !== '' && $ip === $own;
}

/**
 * True for an IPv4 address on the public internet. Besides private and
 * loopback space this refuses carrier-grade NAT (100.64.0.0/10, also used
 * by Tailscale), benchmark and documentation ranges, and multicast, which
 * PHP before 8.2 lets through.
 */
function uthernet_public_ip($ip)
{
    $flags = FILTER_FLAG_IPV4 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE;
    if (defined('FILTER_FLAG_GLOBAL_RANGE')) {
        $flags |= FILTER_FLAG_GLOBAL_RANGE;
    }
    if (filter_var($ip, FILTER_VALIDATE_IP, $flags) === false) {
        return false;
    }
    $blocked = array(
        '0.0.0.0/8', '100.64.0.0/10', '192.0.0.0/24', '192.0.2.0/24',
        '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
    );
    $long = ip2long($ip);
    foreach ($blocked as $cidr) {
        list($net, $bits) = explode('/', $cidr);
        $mask = -1 << (32 - intval($bits));
        if (($long & $mask) === (ip2long($net) & $mask)) {
            return false;
        }
    }
    return true;
}
