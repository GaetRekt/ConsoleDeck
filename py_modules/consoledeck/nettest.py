"""The connection test: on a press of its button only, never on its own.

- DNS: the time to resolve store.steampowered.com.
- Latency: the time of a TCP connection (three tries, the middle one kept) to store.steampowered.com:443 and to the local
  gateway (read from /proc/net/route). A gateway that refuses the port has still answered: its refusal comes back in one
  round trip, and that is what is measured (ports 53, 80, 443 tried in turn). No ICMP, nothing run.
- Download, when asked: at most 10 MB of a file of Steam's own client update server (client-update.steamstatic.com),
  the server every Steam client downloads its updates from. Its public list of files (steam_client_ubuntu12) names them;
  the biggest is read, cut at 10 MB, and thrown away. HTTPS only, no redirection to another host.
"""
import errno
import re
import socket
import ssl
import statistics
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

STORE = ('store.steampowered.com', 443)
CDN_HOST = 'client-update.steamstatic.com'
MANIFEST = f'https://{CDN_HOST}/steam_client_ubuntu12'
LIMIT = 10 * 1024 * 1024
GATEWAY_PORTS = (53, 80, 443)
_FILE = re.compile(r'"file"\s+"([^"/\\]+)"\s+"size"\s+"(\d+)"', re.S)


def gateway(route='/proc/net/route'):
    """The IPv4 address of the default gateway, '' when there is none."""
    try:
        lines = Path(route).read_text().splitlines()[1:]
    except OSError:
        return ''
    for line in lines:
        parts = line.split()
        if len(parts) > 3 and parts[1] == '00000000' and int(parts[3], 16) & 2:   # destination 0.0.0.0, RTF_GATEWAY
            try:
                return socket.inet_ntoa(int(parts[2], 16).to_bytes(4, 'little'))
            except (ValueError, OverflowError):
                continue
    return ''


def resolve(host, getaddrinfo=socket.getaddrinfo, clock=time.perf_counter):
    """(milliseconds, first IPv4 address) or (None, '') when the name does not resolve."""
    start = clock()
    try:
        infos = getaddrinfo(host, 443, socket.AF_INET, socket.SOCK_STREAM)
    except OSError:
        return None, ''
    return round((clock() - start) * 1000, 1), (infos[0][4][0] if infos else '')


def connect_once(ip, port, timeout=2.0, clock=time.perf_counter):
    """Milliseconds until the other side answered (accepted or refused); None on a timeout or no route."""
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(timeout)
    start = clock()
    try:
        code = s.connect_ex((ip, port))
    except OSError:
        code = -1
    finally:
        took = clock() - start
        s.close()
    if code in (0, errno.ECONNREFUSED):
        return round(took * 1000, 1)
    return None


def latency(ip, port, tries=3, once=connect_once):
    """The middle time of `tries` connections; None when none answered."""
    times = [t for t in (once(ip, port) for _ in range(tries)) if t is not None]
    return round(statistics.median(times), 1) if times else None


def gateway_latency(ip, once=connect_once):
    """(milliseconds, port) of the first port of the gateway that answers; (None, 0) when none does."""
    for port in GATEWAY_PORTS:
        ms = latency(ip, port, once=once)
        if ms is not None:
            return ms, port
    return None, 0


def biggest_file(manifest):
    """The name of the biggest file the client manifest lists; '' when it lists none."""
    rows = [(int(size), name) for name, size in _FILE.findall(manifest or '')]
    return max(rows)[1] if rows else ''


def _same_host(url):
    parts = urllib.parse.urlsplit(url)
    return parts.scheme == 'https' and parts.hostname == CDN_HOST


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not _same_host(newurl):
            raise urllib.error.URLError('redirect to another host')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _opener():
    return urllib.request.build_opener(_NoRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))


def download(limit=LIMIT, opener=None, clock=time.perf_counter, timeout=20):
    """{ok, bytes, seconds, mbps} of a download cut at `limit` bytes; {ok: False, error} otherwise."""
    opener = opener or _opener()
    headers = {'User-Agent': 'ConsoleDeck connection test'}
    try:
        with opener.open(urllib.request.Request(MANIFEST, headers=headers), timeout=timeout) as r:
            manifest = r.read(256 * 1024).decode('utf-8', 'replace')
        name = biggest_file(manifest)
        if not name:
            return {'ok': False, 'error': 'manifest'}
        url = f'https://{CDN_HOST}/{urllib.parse.quote(name)}'
        got, start = 0, clock()
        with opener.open(urllib.request.Request(url, headers=headers), timeout=timeout) as r:
            if not _same_host(r.geturl()):
                return {'ok': False, 'error': 'redirect'}
            while got < limit:
                chunk = r.read(min(256 * 1024, limit - got))
                if not chunk:
                    break
                got += len(chunk)
                if clock() - start > timeout:
                    break
        seconds = max(clock() - start, 1e-6)
    except (OSError, ValueError) as exc:
        return {'ok': False, 'error': type(exc).__name__}
    return {'ok': got > 0, 'bytes': got, 'seconds': round(seconds, 2), 'mbps': round(got * 8 / seconds / 1e6, 1)}


def run(with_download=False, resolve_fn=resolve, latency_fn=latency, gateway_fn=gateway, gateway_latency_fn=gateway_latency,
        download_fn=download):
    """The whole test, in the order the panel shows it."""
    dns_ms, ip = resolve_fn(STORE[0])
    gw = gateway_fn()
    gw_ms, gw_port = gateway_latency_fn(gw) if gw else (None, 0)
    out = {'dns_ms': dns_ms, 'store_ms': latency_fn(ip, STORE[1]) if ip else None, 'store_ip': ip,
           'gateway': gw, 'gateway_ms': gw_ms, 'gateway_port': gw_port, 'at': int(time.time())}
    if with_download:
        out['download'] = download_fn() if ip else {'ok': False, 'error': 'dns'}
    return out


__all__ = ['CDN_HOST', 'LIMIT', 'MANIFEST', 'biggest_file', 'connect_once', 'download', 'gateway', 'gateway_latency',
           'latency', 'resolve', 'run']
