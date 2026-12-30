"""The launch curtain and the compact toast, the pages they show over everything.

Both are drawn the way the rest mode draws its black (rest.py, rest.tsx): a view of Steam's main window kept composed
above everything, loading a page served here, on 127.0.0.1 only, under a random token, while it is needed. The frontend
decides when a curtain opens and closes (src/curtain.tsx); the backend keeps what the page shows (`Curtain`), serves the
game's pictures from Steam's own library cache when the page cannot load Steam's URLs, and watches the controllers for
B while a curtain shows (`ButtonWatch`): a launcher window has the controller then, and Steam's interface hears nothing.

Settings (maintenance.DEFAULTS): `curtain_enabled` (off), `curtain_max_seconds` (20), `curtain_skip` (games without a
curtain), `curtain_place` (where the picture and the logo sit, the shade) and `curtain_place_games` (per game, optional);
`toast_place` ('theme': Steam's toasts, where the theme puts them; 'legend': ConsoleDeck's own, compact, above the legend).
"""
import asyncio
import json
import os
import re
import secrets
import select
import struct
import threading
import time
from pathlib import Path
from urllib.parse import unquote

from . import i18n

# ---- the placement ------------------------------------------------------------------------------------------------------
# The same limits and steps as src/curtainPlace.ts. The picture (`hero`): x and y shift it, in % of the screen, `size`
# zooms it (100: it covers the screen). The logo: x and y are its centre, in % of the screen, `size` its width.
LIMITS = {'hero': {'x': (-30, 30), 'y': (-30, 30), 'size': (100, 200)},
          'logo': {'x': (5, 95), 'y': (5, 95), 'size': (10, 80)}}
SHADE = (0, 90)
DEFAULT_PLACE = {'hero': {'x': 0, 'y': 0, 'size': 100}, 'logo': {'x': 50, 'y': 46, 'size': 36}, 'shade': 40}
MAX_GAMES = 100
MAX_SKIP = 200
APPID_MAX = 0xFFFFFFFF
TOAST_PLACES = ('theme', 'legend')


def _num(value, lo, hi, default):
    if isinstance(value, bool):
        return default
    try:
        n = int(round(float(value)))
    except (TypeError, ValueError, OverflowError):
        return default
    return max(lo, min(hi, n))


def clean_place(raw, base=None):
    """A placement with every number in its limits; what is missing or wrong comes from `base` (the default)."""
    base = base or DEFAULT_PLACE
    raw = raw if isinstance(raw, dict) else {}
    out = {}
    for layer, limits in LIMITS.items():
        given = raw.get(layer) if isinstance(raw.get(layer), dict) else {}
        out[layer] = {k: _num(given.get(k), lo, hi, base[layer][k]) for k, (lo, hi) in limits.items()}
    out['shade'] = _num(raw.get('shade'), *SHADE, base['shade'])
    return out


def _appid(value):
    if isinstance(value, bool):
        return 0
    try:
        n = int(str(value).strip())
    except (TypeError, ValueError):
        return 0
    return n if 0 < n <= APPID_MAX else 0


def clean_skip(raw):
    """Distinct app ids, in the order given."""
    out = []
    for item in raw if isinstance(raw, (list, tuple)) else []:
        n = _appid(item)
        if n and n not in out:
            out.append(n)
    return out[:MAX_SKIP]


def clean_games(raw):
    """{'<app id>': placement}: the games that have their own placement."""
    out = {}
    for key, place in (raw.items() if isinstance(raw, dict) else []):
        n = _appid(key)
        if n and isinstance(place, dict) and len(out) < MAX_GAMES:
            out[str(n)] = clean_place(place)
    return out


# ---- what a curtain shows -----------------------------------------------------------------------------------------------
# Steam's own picture addresses only: its local server (steamloopback.host) and its image servers.
STEAM_URL = re.compile(r'^https://(steamloopback\.host|[a-z0-9-]+(\.[a-z0-9-]+)*\.steamstatic\.com)/[^\s"\'<>\\`]{1,500}$')
COLOR = re.compile(r'^(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,%\s]{3,40}\)|color\(srgb [0-9.\s/%]{3,60}\))$')
COLOR_KEYS = ('ink', 'text', 'dim', 'accent', 'line')


def _text(value, limit):
    return i18n.shown(value, limit)       # the charter's no-break spaces kept


def clean_colors(raw):
    """The console's colours, read by the frontend from BC250 Nova's tokens; anything else is dropped (the page has its own)."""
    out = {}
    for key in COLOR_KEYS:
        value = (raw or {}).get(key) if isinstance(raw, dict) else None
        if isinstance(value, str) and COLOR.match(value.strip()):
            out[key] = value.strip()
    return out


def clean_curtain(spec):
    spec = spec if isinstance(spec, dict) else {}
    urls = lambda key: [u for u in (spec.get(key) or [])[:4] if isinstance(u, str) and STEAM_URL.match(u)]  # noqa: E731
    return {'appid': _appid(spec.get('appid')), 'title': _text(spec.get('title'), 120), 'hero': urls('hero'),
            'logo': urls('logo'), 'place': clean_place(spec.get('place')), 'status': _text(spec.get('status'), 120),
            'calm': bool(spec.get('calm')), 'colors': clean_colors(spec.get('colors'))}


# ---- the game's pictures, from Steam's library cache --------------------------------------------------------------------
PICTURE_TYPES = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp'}
PICTURE_MAX = 16 * 1024 * 1024
FILES = {'hero': ('library_hero', '_hero'), 'logo': ('logo', '_logo')}


def steam_roots(home):
    """Steam's folders of the console's user (the first that exists counts once)."""
    out = []
    for rel in ('.local/share/Steam', '.steam/steam', '.var/app/com.valvesoftware.Steam/.local/share/Steam'):
        path = Path(home or '/nonexistent') / rel
        try:
            real = path.resolve()
        except OSError:
            continue
        if real.is_dir() and real not in out:
            out.append(real)
    return out


def find_picture(home, appid, kind):
    """The file Steam shows for this game's picture (`hero`) or logo: a custom one first (userdata/*/config/grid, as
    SteamGridDB and non-Steam games have), then the library cache — both of its layouts (<id>/library_hero.jpg, with or
    without a hashed folder between, and the older <id>_library_hero.jpg). None when Steam has none."""
    appid = _appid(appid)
    if not appid or kind not in FILES:
        return None
    cache_name, grid_suffix = FILES[kind]
    for root in steam_roots(home):
        try:
            for grid in sorted((root / 'userdata').glob('*/config/grid')):
                for ext in PICTURE_TYPES:
                    f = grid / f'{appid}{grid_suffix}{ext}'
                    if f.is_file():
                        return f
        except OSError:
            pass
        cache = root / 'appcache' / 'librarycache'
        for ext in ('.jpg', '.png'):
            for f in (cache / str(appid) / f'{cache_name}{ext}', cache / f'{appid}_{cache_name}{ext}'):
                if f.is_file():
                    return f
        try:
            for f in sorted((cache / str(appid)).glob(f'*/{cache_name}.*')):
                if f.suffix.lower() in PICTURE_TYPES and f.is_file():
                    return f
        except OSError:
            pass
    return None


# ---- the pages ----------------------------------------------------------------------------------------------------------
# Inline, no file read and nothing fetched elsewhere than this server and Steam's pictures. The colours below are only the
# fallbacks — the default palette, Escales at home (src/ui/palettes.ts: graphite ink, amber accent; never Steam's blue): the
# frontend always sends the console's look of the moment (overlayView.tsx tokens), the palette the player chose.
CURTAIN_HTML = r'''<!doctype html><html style="background:#000"><head><meta charset="utf-8"><title>ConsoleDeck</title>
<style>
:root{--ink:#0d0c0a;--text:#eeebe4;--dim:#b4b1aa;--accent:#edb067;--line:rgba(238,235,228,.1);--ease:cubic-bezier(.2,.8,.2,1)}
html,body{margin:0;height:100%;background:#000;overflow:hidden;cursor:none}
body{font-family:"Motiva Sans","Noto Sans",system-ui,sans-serif;color:var(--text)}
#stage{position:fixed;inset:0;opacity:1;transition:opacity .28s var(--ease)}
#stage.out{opacity:0}
#hero{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .4s var(--ease)}
#hero.in{opacity:1}
#shade{position:absolute;inset:0;background:#000}
#logo{position:absolute;display:flex;align-items:center;justify-content:center;transform:translate(-50%,-50%)}
#logo img{max-width:100%;max-height:100%;object-fit:contain;opacity:0;transition:opacity .4s var(--ease)}
#logo img.in{opacity:1}
#title{font-size:min(5.2vw,64px);font-weight:600;line-height:1.1;text-align:center;opacity:0}
#title.in{opacity:1}
#status{position:absolute;left:5vw;bottom:6.4vh;display:flex;align-items:center;gap:12px;font-size:min(2.1vh,20px);color:var(--text)}
#track{position:relative;width:96px;height:2px;background:var(--line);overflow:hidden;border-radius:1px}
#track i{position:absolute;inset:0;width:32%;background:var(--accent);transform:translateX(-100%);animation:run 1.6s var(--ease) infinite}
@keyframes run{to{transform:translateX(320%)}}
.calm *,.calm{transition:none!important;animation:none!important}
.calm #track i{transform:none;width:100%}
</style></head><body><div id="stage"><img id="hero" alt=""><div id="shade"></div><div id="logo"><img alt=""><div id="title"></div></div>
<div id="status"><div id="track"><i></i></div><span id="line"></span></div></div>
<script>
(function () {
  var stage = document.getElementById('stage'), hero = document.getElementById('hero'), shade = document.getElementById('shade');
  var logo = document.getElementById('logo'), logoImg = logo.querySelector('img'), title = document.getElementById('title');
  var line = document.getElementById('line'), first = true, timer = 0;
  // Steam's addresses first, then this server's copy from Steam's library cache; nothing left: the title alone.
  function chain(img, urls, done) {
    var i = 0;
    img.onload = function () { img.classList.add('in'); done(true); };
    img.onerror = function () { i++; if (i < urls.length) img.src = urls[i]; else { img.removeAttribute('src'); done(false); } };
    if (urls.length) img.src = urls[0]; else done(false);
  }
  function place(p) {
    var h = p.hero, l = p.logo;
    hero.style.transform = 'translate(' + h.x + '%, ' + h.y + '%) scale(' + h.size / 100 + ')';
    logo.style.left = l.x + '%'; logo.style.top = l.y + '%';
    logo.style.width = l.size + '%'; logo.style.height = (l.size * 0.6) + '%';
    shade.style.opacity = String(p.shade / 100);
  }
  function apply(s) {
    if (first) {
      first = false;
      if (s.calm) document.documentElement.classList.add('calm');
      var c = s.colors || {};
      ['ink', 'text', 'dim', 'accent', 'line'].forEach(function (k) { if (c[k]) document.documentElement.style.setProperty('--' + k, c[k]); });
      place(s.place);
      chain(hero, (s.hero || []).concat(['img/hero']), function () {});
      title.textContent = s.title || '';
      chain(logoImg, (s.logo || []).concat(['img/logo']), function (ok) { if (!ok) { logoImg.style.display = 'none'; title.classList.add('in'); } });
    } else if (s.place) place(s.place);
    line.textContent = s.status || '';
    if (s.closing) { stage.classList.add('out'); return false; }
    return true;
  }
  // The view is made at the first sign of a launch, often before the backend knows the game: black until it does.
  var seen = false, waited = 0;
  function poll() {
    fetch('curtain/state', { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (s) {
        if (!s.open && !seen) { if (++waited < 300) timer = setTimeout(poll, 100); return; }
        seen = true;
        if (apply(s)) timer = setTimeout(poll, 250);
      })
      .catch(function () { if (seen) stage.classList.add('out'); else if (++waited < 300) timer = setTimeout(poll, 100); });
  }
  poll();
})();
</script></body></html>'''

TOAST_HTML = r'''<!doctype html><html style="background:#0d0c0a"><head><meta charset="utf-8"><title>ConsoleDeck</title>
<style>
:root{--ink:#0d0c0a;--text:#eeebe4;--dim:#b4b1aa;--accent:#edb067;--line:rgba(238,235,228,.1);--ease:cubic-bezier(.2,.8,.2,1)}
html,body{margin:0;height:100%;overflow:hidden;cursor:none;background:var(--ink)}
body{font-family:"Motiva Sans","Noto Sans",system-ui,sans-serif;box-shadow:inset 0 0 0 1px var(--line);box-sizing:border-box}
#card{display:flex;align-items:center;gap:12px;height:100%;padding:0 16px 0 12px;box-sizing:border-box;
  opacity:0;transform:translateY(8px);transition:opacity .22s var(--ease),transform .22s var(--ease)}
#card.in{opacity:1;transform:none}
#icon{flex:0 0 auto;width:44px;height:44px;border-radius:8px;display:flex;align-items:center;justify-content:center;
  color:var(--accent);box-shadow:inset 0 0 0 1px var(--line)}
#icon svg{width:22px;height:22px}
#icon img{width:44px;height:44px;border-radius:8px;object-fit:cover}
#words{min-width:0;line-height:1.25}
#t,#b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#t{font-size:18px;font-weight:600;color:var(--text)}
#b{font-size:16px;color:var(--dim)}
.calm #card{transition:none!important;transform:none!important}
</style></head><body><div id="card"><div id="icon"><svg viewBox="0 0 640 512" aria-hidden="true"><path fill="currentColor"
d="M592 0H48A48 48 0 0 0 0 48v320a48 48 0 0 0 48 48h240v32H112a16 16 0 0 0-16 16v32a16 16 0 0 0 16 16h416a16 16 0 0 0 16-16v-32a16 16 0 0 0-16-16H352v-32h240a48 48 0 0 0 48-48V48a48 48 0 0 0-48-48zm-16 352H64V64h512z"/></svg></div>
<div id="words"><div id="t"></div><div id="b"></div></div></div>
<script>
(function () {
  var q = new URLSearchParams(location.search), card = document.getElementById('card'), root = document.documentElement;
  var ok = /^(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,%\s]{3,40}\)|color\(srgb [0-9.\s\/%]{3,60}\))$/;
  ['ink', 'text', 'dim', 'accent', 'line'].forEach(function (k) { var v = q.get(k); if (v && ok.test(v)) root.style.setProperty('--' + k, v); });
  if (q.get('calm') === '1') root.classList.add('calm');
  document.getElementById('t').textContent = (q.get('t') || '').slice(0, 120);
  document.getElementById('b').textContent = (q.get('b') || '').slice(0, 200);
  var pic = q.get('i') || '';
  if (pic.length <= 2048 && /^(https:\/\/|data:image\/(png|jpe?g|webp|gif);)/i.test(pic)) {
    var img = document.createElement('img'), box = document.getElementById('icon'), svg = box.firstElementChild;
    img.alt = ''; img.referrerPolicy = 'no-referrer';
    img.onload = function () { if (svg) svg.remove(); box.appendChild(img); };
    img.src = pic;
  }
  var stay = Math.max(1500, Math.min(15000, Number(q.get('d')) || 5000));
  requestAnimationFrame(function () { card.classList.add('in'); });
  setTimeout(function () { card.classList.remove('in'); }, stay);
})();
</script></body></html>'''


# What any wrong address gets: black, never a line of text over the screen (a view may load an address of an older start).
NOT_FOUND = b'<!doctype html><html style="background:#000"><head><meta charset="utf-8"><title>ConsoleDeck</title></head><body></body></html>'


class Curtain:
    """What the curtain page shows. `open` and `closing` are read by the page every 250 ms while it shows."""

    def __init__(self):
        self.spec = None
        self.closing = False
        self.reason = ''
        self.round = 0              # one per curtain: a late clearing of the last one leaves the next alone

    def open(self, spec):
        self.spec, self.closing, self.reason = clean_curtain(spec), False, ''
        self.round += 1
        return self.round

    def status(self, text):
        if self.spec is not None:
            self.spec['status'] = _text(text, 120)

    def place(self, place):
        if self.spec is not None:
            self.spec['place'] = clean_place(place)

    def close(self, reason=''):
        if self.spec is not None and not self.closing:
            self.closing, self.reason = True, _text(reason, 20)
            return True
        return False

    def clear(self, round_=None):
        if round_ is None or round_ == self.round:
            self.spec, self.closing = None, False

    @property
    def shown(self):
        return self.spec is not None and not self.closing

    def state(self):
        if self.spec is None:
            return {'open': False, 'closing': True}
        return {'open': True, 'closing': self.closing, **{k: v for k, v in self.spec.items() if k != 'appid'}}


class OverlayPages:
    """The pages on 127.0.0.1, on a port the system picks, under a token: started when a curtain or a compact toast needs
    them, stopped `idle` seconds after the last request when no curtain shows. GET only, the request line and headers
    alone are read (4 KiB at most), one answer per connection."""

    def __init__(self, home='', curtain=None, clock=time.monotonic, idle=120, keep=lambda: False):
        self.home, self.clock, self.idle, self.keep = home, clock, idle, keep   # keep(): never stopped while true
        self.curtain = curtain or Curtain()
        self.server = None
        self.port = 0
        self.token = ''
        self.last = clock()
        self._reaper = None

    @property
    def base(self):
        return f'http://127.0.0.1:{self.port}/{self.token}/' if self.server else ''

    def _route(self, target):
        path, _, _ = target.partition('?')
        path = unquote(path)
        prefix = f'/{self.token}/'
        if not self.token or not path.startswith(prefix):
            return 404, 'text/html; charset=utf-8', NOT_FOUND
        rest = path[len(prefix):]
        if rest == 'curtain':
            return 200, 'text/html; charset=utf-8', CURTAIN_HTML.encode()
        if rest == 'curtain/state':
            return 200, 'application/json', json.dumps(self.curtain.state(), ensure_ascii=False).encode()
        if rest == 'toast':
            return 200, 'text/html; charset=utf-8', TOAST_HTML.encode()
        if rest in ('img/hero', 'img/logo') and self.curtain.spec is not None:
            f = find_picture(self.home, self.curtain.spec.get('appid'), rest[4:])
            if f is not None:
                try:
                    if f.stat().st_size <= PICTURE_MAX:
                        return 200, PICTURE_TYPES.get(f.suffix.lower(), 'application/octet-stream'), f.read_bytes()
                except OSError:
                    pass
        return 404, 'text/html; charset=utf-8', NOT_FOUND

    async def _client(self, reader, writer):
        try:
            head = await asyncio.wait_for(reader.readuntil(b'\r\n\r\n'), 5)
            parts = head.split(b'\r\n', 1)[0].decode('latin-1').split(' ')
            if len(parts) == 3 and parts[0] == 'GET':
                code, kind, body = self._route(parts[1])
            else:
                code, kind, body = 405, 'text/plain', b'GET only'
            self.last = self.clock()
            reason = {200: 'OK', 404: 'Not Found', 405: 'Method Not Allowed'}[code]
            writer.write(f'HTTP/1.1 {code} {reason}\r\nContent-Type: {kind}\r\nCache-Control: no-store\r\n'
                         f'Content-Length: {len(body)}\r\nConnection: close\r\n\r\n'.encode() + body)
            await writer.drain()
        except (asyncio.TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, ConnectionError, OSError, ValueError):
            pass
        finally:
            try:
                writer.close()
            except Exception:
                pass

    async def start(self):
        self.last = self.clock()
        if self.server is None:
            self.token = secrets.token_urlsafe(18)
            self.server = await asyncio.start_server(self._client, host='127.0.0.1', port=0, limit=4096)
            self.port = self.server.sockets[0].getsockname()[1]
            self._reaper = asyncio.get_event_loop().create_task(self._reap())
        return self.base

    async def _reap(self):
        try:
            while self.server is not None:
                await asyncio.sleep(min(30, max(1, self.idle / 4)))
                if self.curtain.spec is None and not self.keep() and self.clock() - self.last >= self.idle:
                    await self.stop(from_reaper=True)
        except asyncio.CancelledError:
            pass

    def cut_now(self):
        """At unload: the pages no longer served (reaper cancelled, server closed, nothing awaited)."""
        server, self.server, self.token = self.server, None, ''
        reaper, self._reaper = self._reaper, None
        if reaper is not None:
            reaper.cancel()
        if server is not None:
            server.close()

    async def stop(self, from_reaper=False):
        server, self.server, self.token = self.server, None, ''
        reaper, self._reaper = self._reaper, None
        if reaper is not None and not from_reaper:
            reaper.cancel()
        if server is not None:
            server.close()
            try:
                await asyncio.wait_for(server.wait_closed(), 3)
            except (asyncio.TimeoutError, Exception):
                pass


# ---- B on a controller, while a curtain shows ---------------------------------------------------------------------------
EV_KEY = 0x01
BTN_EAST = 0x131          # B on an Xbox layout (BTN_B), the circle of a PlayStation pad
EVENT = struct.Struct('llHHi')   # struct input_event: a timeval, then type, code, value


def b_pressed(data):
    """Whether a read of an event device holds a press (value 1) of B."""
    size = EVENT.size
    for i in range(0, len(data) - size + 1, size):
        _, _, kind, code, value = EVENT.unpack_from(data, i)
        if kind == EV_KEY and code == BTN_EAST and value == 1:
            return True
    return False


class ButtonWatch:
    """Reads the controllers (activity.open_controllers: gamepads only, the rest closed unread) while a curtain shows,
    and calls `on_press` once at the first press of B. Stopped by `stop`, by the press, or after `limit` seconds."""

    def __init__(self, on_press, opener, limit=70):
        self.on_press, self.opener, self.limit = on_press, opener, limit
        self._stop = threading.Event()
        self._thread = None

    def _run(self):
        fds = []
        try:
            fds = self.opener()
            end = time.monotonic() + self.limit
            while fds and not self._stop.is_set() and time.monotonic() < end:
                try:
                    ready, _, _ = select.select(fds, [], [], 0.25)
                except (OSError, ValueError):
                    return
                for fd in ready:
                    try:
                        while True:
                            data = os.read(fd, EVENT.size * 64)
                            if not data:
                                break
                            if b_pressed(data) and not self._stop.is_set():
                                self._stop.set()
                                self.on_press()
                                return
                    except BlockingIOError:
                        pass
                    except OSError:              # unplugged: that one is closed, the others are still read
                        fds = [f for f in fds if f != fd]
                        try:
                            os.close(fd)
                        except OSError:
                            pass
        finally:
            for fd in fds:
                try:
                    os.close(fd)
                except OSError:
                    pass

    def start(self):
        if self._thread is None:
            self._thread = threading.Thread(target=self._run, name='consoledeck-curtain-b', daemon=True)
            self._thread.start()

    def stop(self):
        self._stop.set()


__all__ = ['BTN_EAST', 'ButtonWatch', 'CURTAIN_HTML', 'Curtain', 'DEFAULT_PLACE', 'LIMITS', 'NOT_FOUND', 'OverlayPages', 'TOAST_HTML',
           'TOAST_PLACES', 'b_pressed', 'clean_colors', 'clean_curtain', 'clean_games', 'clean_place', 'clean_skip',
           'find_picture', 'steam_roots']
