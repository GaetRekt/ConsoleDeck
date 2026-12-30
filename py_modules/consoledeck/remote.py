"""The web remote: a small page on the local network that drives the console from a phone.

It listens only while its setting is on (`remote_enabled`, off by default), on one TCP port (`remote_port`), and answers
only addresses of the local network (private IPv4 ranges, loopback, link-local, IPv6 ULA and link-local): anything else
gets 403 before a byte of the request is read further. The `Host` header must be an address or a local name, so a page
of the Internet cannot reach it through a name it controls (DNS rebinding). « Réseau local seulement » (on by
default): the address must also be in the sub-network of a physical interface, ethernet or wifi (lan.py) — a VPN's
private range (10/8, 100.64/10, 172.16/12 through wg, tun, NetBird…) is refused.

Pairing: only while « Associer un téléphone » is open on the TV, PAIR_OPEN_S at most (the panel opens and closes it); the
rest of the time no code exists that could be tried. The console shows a code of six digits (and its QR code), a new one
each time the pairing opens and after each phone paired. The phone sends it once and gets a token, kept in the phone's
own browser; the console keeps the SHA-256 digest of it and the day of its last use, never the token itself, so a phone
stays paired across restarts (its icon on the home screen). A phone unused for 30 days is forgotten; « Oublier les
téléphones », « Oublier ce téléphone » on the phone and turning the remote off forget at once. Five wrong codes in a row
draw a new code and lock the pairing for 30 s.

What HTTP does not protect: nothing here is encrypted. On a Wi-Fi network someone else can listen to, the code, the
token and what is typed can be read, and the token used until the phone is forgotten. The panel and the README say so.

What one device can take: 8 connections at once, 32 for all of them (`MAX_PER_PEER`, `MAX_CONNECTIONS`; a browser opens
six); one more is closed at once. The head of a request is read within 5 s, the whole of it within 10 s, and an answer
nobody reads is dropped after 10 s. What goes wrong in here is answered 500, without a trace.

Requests are small JSON (2 KiB at most) — but one: a VPN profile sent from the phone (`/api/vpn-file`,
the VPN page), a .conf or .ovpn of 64 KiB at most, base64 in JSON, whose longer body is read only once its token is
known; every command needs the token in `Authorization: Bearer`, so
a form of another site cannot send one (no cookie is ever set). Nothing is fetched from outside: the page is one file,
its script and style inline, served from here.

The phone portal: this page is also the one address of everything a phone does with the console. The other
plugins list their own pages for the phone in a small registry (phoneportal.py); `/api/portal` gives them to a paired
phone, which opens each on its own port of the same host. Nothing is relayed: each page keeps its own server and checks.

Standard library only (asyncio): Decky's own aiohttp is not something a plugin can count on.
"""
import asyncio
import base64
import binascii
import hashlib
import hmac
import ipaddress
import json
import secrets
import socket
import time
from pathlib import Path

LAN_NETWORKS = tuple(ipaddress.ip_network(n) for n in (
    '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8', '169.254.0.0/16',
    '::1/128', 'fc00::/7', 'fe80::/10'))
LOCAL_SUFFIXES = ('.local', '.lan', '.home.arpa', '.internal')
DEFAULT_PORT = 8795
CODE_DIGITS = 6
MAX_FAILURES = 5
LOCK_S = 30
TOKEN_TTL_S = 30 * 24 * 3600     # a phone unused for 30 days is forgotten
NOTE_USE_S = 3600                # the last use of a phone is saved once an hour at most
PAIR_OPEN_S = 300                # how long « Associer un téléphone » accepts a phone
MAX_TOKENS = 8
MAX_BODY = 2048
MAX_FILE = 64 * 1024             # a VPN profile from the phone
MAX_UPLOAD_BODY = MAX_FILE * 4 // 3 + 1024
UPLOAD = '/api/vpn-file'
FORGET = '/api/forget'           # « Oublier ce téléphone »
MANIFEST = '/manifest.webmanifest'
ICONS = {'/icon-192.png': 'icon-192.png', '/icon-512.png': 'icon-512.png'}   # py_modules/consoledeck/phone/
MAX_TEXT = 200                   # « Écrire sur la console »
PORTAL = '/api/portal'           # the phone portal: the pages of the other plugins (phoneportal.py)
FILE_EXTENSIONS = ('.conf', '.ovpn')
MAX_HEAD = 8192
HEAD_TIMEOUT_S = 5
READ_TIMEOUT_S = 10              # the whole request, its head included
SEND_TIMEOUT_S = 10
MAX_CONNECTIONS = 32             # open at once, whoever asks
MAX_PER_PEER = 8                 # of one address
BUTTONS = ('up', 'down', 'left', 'right', 'a', 'b', 'x', 'y', 'steam', 'qam')
VOLUME = ('up', 'down', 'mute')


def allowed_peer(address):
    """True for an address of the local network (IPv4-mapped IPv6 included); False for anything else or garbage."""
    try:
        ip = ipaddress.ip_address(str(address).split('%', 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return any(ip in net for net in LAN_NETWORKS if net.version == ip.version)


def host_ok(host):
    """The Host header: an address of the local network, `localhost`, a one-word name or a local suffix (.local…)."""
    host = str(host or '').strip().lower()
    if not host:
        return False
    if host.startswith('['):
        name = host[1:].split(']', 1)[0]
    else:
        name = host.rsplit(':', 1)[0] if host.count(':') == 1 else host
    if allowed_peer(name):
        return True
    if not all(part and all(c.isalnum() or c == '-' for c in part) for part in name.split('.')):
        return False
    try:
        ipaddress.ip_address(name)
        return False        # an address outside the local network
    except ValueError:
        pass
    return name == 'localhost' or '.' not in name or name.endswith(LOCAL_SUFFIXES)


def lan_address():
    """The console's address on the local network (no packet is sent: a UDP socket only picks its route)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('10.255.255.255', 1))
        return s.getsockname()[0]
    except OSError:
        return '127.0.0.1'
    finally:
        s.close()


def new_code():
    return f'{secrets.randbelow(10 ** CODE_DIGITS):0{CODE_DIGITS}d}'


def digest(token):
    return hashlib.sha256(str(token or '').encode()).hexdigest()


def clean_phones(kept, now=None):
    """The phones kept: {digest: last use, wall clock}, MAX_TOKENS at most (the latest used); anything else is left out."""
    now = time.time() if now is None else now
    good = {}
    for h, used in (kept.items() if isinstance(kept, dict) else ()):
        if isinstance(h, str) and len(h) == 64 and all(c in '0123456789abcdef' for c in h) \
                and type(used) in (int, float) and used > 0 and now - used < TOKEN_TTL_S:
            good[h] = int(used)
    return dict(sorted(good.items(), key=lambda x: x[1], reverse=True)[:MAX_TOKENS])


class Pairing:
    """The code shown on the console while the pairing is open, and the phones paired: `kept` is what was saved
    ({digest: last use, wall clock}); `on_change(kept)` saves it again (the digests only, never a token)."""

    def __init__(self, clock=time.monotonic, wall=time.time, code=None, kept=None, on_change=None):
        self.clock, self.wall = clock, wall
        self.code = code or new_code()
        self.failures = 0
        self.locked_until = 0.0
        self.open_until = 0.0       # closed: no phone is paired, whatever code it sends
        self.on_change = on_change
        self.phones = clean_phones(kept, wall())
        self.noted = dict(self.phones)              # the last use as saved

    def _changed(self):
        self.noted = dict(self.phones)
        if self.on_change is not None:
            self.on_change(dict(self.phones))

    def load(self, kept):
        """What root had kept, told to the server at its start."""
        self.phones = clean_phones(kept, self.wall())
        self.noted = dict(self.phones)

    def open(self, seconds=PAIR_OPEN_S):
        """« Associer un téléphone » opened on the TV: a new code, for `seconds`."""
        self.code = new_code()
        self.open_until = self.clock() + seconds

    def close(self):
        self.open_until = 0.0
        self.code = new_code()                      # the one that was on screen is worth nothing any more

    def left(self):
        """Seconds before the pairing closes; 0 when it is closed."""
        return max(0, int(self.open_until - self.clock() + 0.999))

    def locked(self):
        return max(0, int(self.locked_until - self.clock() + 0.999))

    def pair(self, code):
        """(token, '') when the pairing is open and the code right, else (None, 'closed' | 'code' | 'locked')."""
        if not self.left():
            return None, 'closed'
        if self.locked():
            return None, 'locked'
        given = ''.join(ch for ch in str(code or '') if ch in '0123456789')   # isdigit() takes « ² » and « ١ » too
        if len(given) != CODE_DIGITS or not hmac.compare_digest(given, self.code):
            self.failures += 1
            if self.failures >= MAX_FAILURES:
                self.failures = 0
                self.code = new_code()
                self.locked_until = self.clock() + LOCK_S
                return None, 'locked'
            return None, 'code'
        self.failures = 0
        self.code = new_code()                      # a code pairs one phone
        token = secrets.token_urlsafe(24)
        self.phones[digest(token)] = int(self.wall())
        while len(self.phones) > MAX_TOKENS:
            del self.phones[min(self.phones, key=self.phones.get)]
        self._changed()
        return token, ''

    def _find(self, token):
        want = digest(token)
        return next((h for h in self.phones if hmac.compare_digest(h, want)), None) if token else None

    def check(self, token):
        """True for a known phone used within TOKEN_TTL_S (its use is noted, saved once an hour at most)."""
        now = int(self.wall())
        gone = [h for h, used in self.phones.items() if now - used >= TOKEN_TTL_S]
        for h in gone:
            del self.phones[h]
        match = self._find(token)
        if match is not None:
            # a console that starts before it knows the time (no clock battery) never makes a phone look older
            self.phones[match] = max(self.phones[match], now)
        if gone or (match is not None and self.phones[match] - self.noted.get(match, 0) >= NOTE_USE_S):
            self._changed()
        return match is not None

    def forget_one(self, token):
        match = self._find(token)
        if match is not None:
            del self.phones[match]
            self._changed()
        return match is not None

    def forget(self):
        """« Oublier les téléphones »: every phone, and the code on screen with them."""
        self.phones.clear()
        self.code = new_code()
        self._changed()


def parse_file(data):
    """A profile sent from the phone: (name, bytes) for a .conf or .ovpn of 64 KiB at most, a plain name; else None."""
    if not isinstance(data, dict):
        return None
    name, raw = data.get('name'), data.get('data')
    if not isinstance(name, str) or not isinstance(raw, str):
        return None
    name = name.strip()
    if not (1 <= len(name) <= 80) or '/' in name or '\\' in name or name.startswith('.') \
            or not all(ch.isalnum() or ch in ' ._()+-' for ch in name) or not name.lower().endswith(FILE_EXTENSIONS):
        return None
    if len(raw) > MAX_UPLOAD_BODY:
        return None
    try:
        content = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError):
        return None
    if not content or len(content) > MAX_FILE:
        return None
    return name, content


def parse_command(data):
    """A command from the page, checked: {'do': 'press', 'button'[, 'repeat']} | {'do': 'volume', 'step'} | {'do': 'rest'} |
    {'do': 'launch' | 'quit', 'appid'} | {'do': 'field'} | {'do': 'text', 'text'[, 'enter']}; None when it is anything else."""
    if not isinstance(data, dict):
        return None
    what = data.get('do')
    if what == 'press' and data.get('button') in BUTTONS:
        # `repeat`: the phone holds the key and sends it again (a held arrow scrolls); never a key left down here
        return {'do': 'press', 'button': data['button'], **({'repeat': True} if data.get('repeat') is True else {})}
    if what == 'volume' and data.get('step') in VOLUME:
        return {'do': 'volume', 'step': data['step']}
    if what in ('rest', 'field'):
        return {'do': what}
    if what == 'text':
        text = data.get('text')
        # one line of printable characters: no control character, nothing that sends or moves by itself
        if isinstance(text, str) and 1 <= len(text) <= MAX_TEXT and text.isprintable():
            return {'do': 'text', 'text': text, **({'enter': True} if data.get('enter') is True else {})}
        return None
    if what in ('launch', 'quit'):
        try:
            appid = int(data.get('appid'))
        except (TypeError, ValueError):
            return None
        if 0 < appid < 2 ** 32:
            return {'do': what, 'appid': appid}
    return None


PHASES = ('download', 'install', 'update', 'verify', 'queued', 'paused')
MAX_DOWNLOADS = 4


def _name(value, limit=80):
    return ''.join(ch for ch in str(value or '') if ch.isprintable()).strip()[:limit]


def clean_now(raw):
    """What the console does now, as the frontend read it in Steam and in GameDeck's feed: {'game': {'appid', 'name'} or
    None, 'downloads': [{'name', 'percent' or None, 'phase', 'from'}]}, each kept to its fields and their types."""
    raw = raw if isinstance(raw, dict) else {}
    game, downloads = None, []
    told = raw.get('game')
    if isinstance(told, dict) and type(told.get('appid')) is int and 0 < told['appid'] < 2 ** 32:
        game = {'appid': told['appid'], 'name': _name(told.get('name'))}
    for d in raw.get('downloads') if isinstance(raw.get('downloads'), list) else ():
        if not isinstance(d, dict) or not _name(d.get('name')) or d.get('phase') not in PHASES or d.get('from') not in ('steam', 'gamedeck'):
            continue
        percent = d.get('percent')
        percent = max(0, min(100, int(percent))) if type(percent) in (int, float) and percent == percent else None
        downloads.append({'name': _name(d['name']), 'percent': percent, 'phase': d['phase'], 'from': d['from']})
        if len(downloads) == MAX_DOWNLOADS:
            break
    return {'game': game, 'downloads': downloads}


HEADERS = (
    ('Cache-Control', 'no-store'),
    ('X-Content-Type-Options', 'nosniff'),
    ('Referrer-Policy', 'no-referrer'),
    ('X-Frame-Options', 'DENY'),
    ('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
                                "img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"),
)
REASONS = {200: 'OK', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed',
           408: 'Request Timeout', 413: 'Payload Too Large', 415: 'Unsupported Media Type', 429: 'Too Many Requests',
           500: 'Internal Server Error'}


def _json(status, data):
    return status, 'application/json', json.dumps(data, ensure_ascii=False).encode()


def icon(name, folder=Path(__file__).with_name('phone')):
    """The icon of the phone's home screen (drawn from assets/logo.svg), b'' when its file is missing."""
    try:
        return (folder / name).read_bytes()
    except OSError:
        return b''


class RemoteServer:
    """`page()` gives the HTML; `on_command(cmd)` (async) does a command and returns a dict; `state()` (async) the
    state the page shows (recent games, resting)."""

    def __init__(self, page, on_command, state, pairing=None, on_file=None, peer_ok=None, portal=None, manifest=None):
        """`peer_ok(address)`: a further check of the caller's address (« Réseau local seulement »), after allowed_peer.
        `portal()` (async): the pages of the other plugins for the phone (phoneportal.py), to a paired phone only."""
        self.page, self.on_command, self.state, self.on_file = page, on_command, state, on_file
        self.portal = portal
        self.manifest = manifest
        self.peer_ok = peer_ok
        self.pairing = pairing or Pairing()
        self.server = None
        self.port = 0
        self.open = {}                              # the connections open now: writer → address

    def peer_allowed(self, peer):
        if not allowed_peer(peer):
            return False
        try:
            return self.peer_ok is None or bool(self.peer_ok(peer))
        except Exception:      # noqa: BLE001 — a check that fails refuses
            return False

    # ---- the answer to one request, whatever carried it ---------------------------------------------------------------

    async def respond(self, method, path, headers, body, peer):
        """(status, content type, body) for one request; `headers` with lower-case names."""
        if not self.peer_allowed(peer):
            return _json(403, {'error': 'lan_only'})
        if not host_ok(headers.get('host', '')):
            return _json(403, {'error': 'host'})
        route = path.split('?', 1)[0]
        if route == '/' and method == 'GET':
            return 200, 'text/html; charset=utf-8', self.page()
        # the icon of the home screen: the name of the plugin and its picture, asked by the browser without the token
        if route == MANIFEST and method == 'GET' and self.manifest is not None:
            return 200, 'application/manifest+json', self.manifest()
        if route in ICONS and method == 'GET':
            picture = await asyncio.to_thread(icon, ICONS[route])
            return (200, 'image/png', picture) if picture else _json(404, {'error': 'not_found'})
        if not route.startswith('/api/'):
            return _json(404, {'error': 'not_found'})
        if method != 'POST' and route not in ('/api/state', PORTAL):
            return _json(405, {'error': 'method'})
        data = {}
        if method == 'POST':
            if headers.get('content-type', '').split(';')[0].strip() != 'application/json':
                return _json(415, {'error': 'json_only'})   # a form of another site cannot send JSON without asking
            try:
                data = json.loads(body.decode('utf-8') or '{}')
            except (UnicodeDecodeError, ValueError):
                return _json(400, {'error': 'json'})
        if route == '/api/pair':
            token, why = self.pairing.pair((data or {}).get('code') if isinstance(data, dict) else '')
            if token:
                return _json(200, {'ok': True, 'token': token})
            return _json(429 if why == 'locked' else 403, {'error': why, 'retry': self.pairing.locked()})
        auth = headers.get('authorization', '')
        if not auth.startswith('Bearer ') or not self.pairing.check(auth[7:].strip()):
            return _json(401, {'error': 'token'})
        if route == FORGET:
            return _json(200, {'ok': self.pairing.forget_one(auth[7:].strip())})
        if route == '/api/state':
            return _json(200, {'ok': True, **(await self.state())})
        if route == PORTAL:
            return _json(200, {'ok': True, 'pages': list(await self.portal()) if self.portal is not None else []})
        if route == UPLOAD and self.on_file is not None:
            sent = parse_file(data)
            if sent is None:
                return _json(400, {'error': 'file'})
            result = await self.on_file(*sent)
            return _json(200, result if isinstance(result, dict) else {'ok': bool(result)})
        if route == '/api/cmd':
            command = parse_command(data)
            if command is None:
                return _json(400, {'error': 'command'})
            result = await self.on_command(command)
            return _json(200, result if isinstance(result, dict) else {'ok': bool(result)})
        return _json(404, {'error': 'not_found'})

    # ---- HTTP over asyncio's streams ----------------------------------------------------------------------------------

    async def _read(self, reader):
        head = await asyncio.wait_for(reader.readuntil(b'\r\n\r\n'), HEAD_TIMEOUT_S)
        if len(head) > MAX_HEAD:
            raise ValueError('head')
        lines = head.decode('latin-1').split('\r\n')
        method, path, _ = (lines[0].split(' ') + ['', '', ''])[:3]
        headers = {}
        for line in lines[1:]:
            name, sep, value = line.partition(':')
            if sep:
                headers[name.strip().lower()] = value.strip()
        try:
            length = int(headers.get('content-length') or 0)
        except ValueError:
            length = -1
        limit = MAX_BODY
        if length > MAX_BODY and path.split('?', 1)[0] == UPLOAD and self.on_file is not None:
            auth = headers.get('authorization', '')           # the longer body of a profile: only for a paired phone
            if auth.startswith('Bearer ') and self.pairing.check(auth[7:].strip()):
                limit = MAX_UPLOAD_BODY
        if not 0 <= length <= limit:
            return method, path, headers, None
        body = await reader.readexactly(length) if length else b''
        return method, path, headers, body

    async def _client(self, reader, writer):
        peer = (writer.get_extra_info('peername') or ('',))[0]
        if len(self.open) >= MAX_CONNECTIONS or sum(p == peer for p in self.open.values()) >= MAX_PER_PEER:
            writer.transport.abort()
            return
        self.open[writer] = peer
        try:
            if not self.peer_allowed(peer):
                status, kind, body = _json(403, {'error': 'lan_only'})
            else:
                try:
                    method, path, headers, body = await asyncio.wait_for(self._read(reader), READ_TIMEOUT_S)
                    if body is None:
                        status, kind, body = _json(413, {'error': 'too_long'})
                    else:
                        status, kind, body = await self.respond(method, path, headers, body, peer)
                except (asyncio.TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, ValueError):
                    status, kind, body = _json(400, {'error': 'request'})
                except Exception:  # noqa: BLE001 — never a trace: asyncio writes one for each exception that leaves here
                    status, kind, body = _json(500, {'error': 'other'})
            head = [f'HTTP/1.1 {status} {REASONS.get(status, "OK")}', f'Content-Type: {kind}',
                    f'Content-Length: {len(body)}', 'Connection: close', *(f'{k}: {v}' for k, v in HEADERS)]
            writer.write(('\r\n'.join(head) + '\r\n\r\n').encode('latin-1') + body)
            writer.close()
            await asyncio.wait_for(writer.wait_closed(), SEND_TIMEOUT_S)     # what is left to send goes first
        except Exception:  # noqa: BLE001 — a phone gone, or one that does not read its answer
            pass
        finally:
            writer.transport.abort()                                         # nothing when it is closed already
            del self.open[writer]

    async def start(self, port=DEFAULT_PORT, host='0.0.0.0'):
        await self.stop()
        self.server = await asyncio.start_server(self._client, host=host, port=port, reuse_address=True,
                                                 limit=MAX_HEAD)   # a longer head: LimitOverrunError
        self.port = self.server.sockets[0].getsockname()[1]
        return self.port

    def cut_now(self):
        """At unload: the server closed, the pairing with it, nothing awaited; nothing left to reap (None)."""
        server, self.server = self.server, None
        self.pairing.close()
        if server is not None:
            server.close()
            self._drop()
        return None

    def _drop(self):
        """The connections still open closed too: a server waits for them to say it is closed."""
        for writer in list(self.open):
            writer.transport.abort()

    async def stop(self):
        server, self.server = self.server, None
        self.pairing.close()
        if server is not None:
            server.close()
            self._drop()
            try:
                await asyncio.wait_for(server.wait_closed(), 3)
            except (asyncio.TimeoutError, Exception):
                pass

    def running(self):
        return self.server is not None

    async def set_pairing(self, on):
        """« Associer un téléphone » opened or closed on the TV; the panel's info."""
        if self.running():
            (self.pairing.open if on else self.pairing.close)()
        return await self.describe()

    async def forget_phones(self):
        self.pairing.forget()
        return await self.describe()

    async def describe(self):
        """`info()` for the panel, as remoteproc.UserServer gives it."""
        return await asyncio.to_thread(self.info) if self.running() else {'running': False}

    def info(self, address=None):
        """What the console shows: the address, how many phones are paired and, only while the pairing is open, its code
        and the seconds left; whether it waits after five wrong codes."""
        if not self.running():
            return {'running': False}
        address = address or lan_address()
        url, left = f'http://{address}:{self.port}/', self.pairing.left()
        return {'running': True, 'url': url, 'phones': len(self.pairing.phones), 'pairing': left,
                'code': self.pairing.code if left else '', 'qr': f'{url}#{self.pairing.code}' if left else '',
                'locked': self.pairing.locked()}


__all__ = ['BUTTONS', 'DEFAULT_PORT', 'ICONS', 'LAN_NETWORKS', 'MANIFEST', 'MAX_FILE', 'MAX_TEXT', 'PAIR_OPEN_S', 'PORTAL', 'Pairing',
           'RemoteServer', 'UPLOAD', 'allowed_peer', 'clean_now', 'clean_phones', 'digest', 'host_ok', 'icon', 'lan_address', 'parse_command', 'parse_file']
