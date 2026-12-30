"""« Diffusion vers Moonlight »: play the console from another screen.
Sunshine is installed by the system (the `sunshine` package, its user unit app-dev.lizardbyte.app.Sunshine.service).

Sunshine starts with the console — its user unit is
enabled — and keeps running during the rest (it uses no processor while nobody streams: 0.63 s in about an hour and a
half, measured on a BC-250). The switch shows the unit's REAL state, never a setting of its own:
  - on  = `systemctl --user enable --now` (started now, and at every start of the console);
  - off = `systemctl --user disable --now` (stopped now, and not back at the next start).
ConsoleDeck never reads nor writes a file of Sunshine (its state file holds its credentials), never keeps an address or a
PIN; it only asks systemd, as the console's user.

  - `status(account)`: installed, enabled (starts with the console), running, starting, failed;
  - `apply(account, on)`: enabled and started, or disabled and stopped; the status after;
  - `session_open()`: whether a screen streams the console now — Sunshine opens its
    stream's UDP ports (video, control, audio: its base port + 9, 10 and 11, 47998 to 48000) only for a session, as the
    kernel's socket tables say (/proc/net/udp, udp6; read on a BC-250: none while Sunshine waits, its TCP ports always).
    The rest, the power-off and the reboot of maintenance hold while it is open (activity.inhibitors): a session with a
    keyboard and a mouse moves no controller of the console. The address of Sunshine's page is said by the panel when it
    is asked (on screen only), never kept. Sunshine's encoding on a BC-250 is software (libx264: no hardware encoder
    Sunshine can use), said by the panel too.

After a cold start Sunshine may have NO encoder. The user unit starts
before gamescope lights the screen: Sunshine captures the screen through KMS,
finds no lit display, every encoder fails (« Fatal: Unable to find display or encoder during startup ») and it keeps
running without one; a later start with the screen lit finds « libx264 [software] ». So:
  - `encoder_state(home, uid)`: the encoder of Sunshine's CURRENT run, read from its own log (sunshine.log, rotated by
    Sunshine at each start; only the lines of its encoder probe are read — never its state file, which holds its
    credentials, nor any other line), the run told by the process's start time (/proc, its name only);
  - `display_lit()`: a connector of the graphics card connected AND enabled (/sys/class/drm), gamescope's screen on;
  - `should_restart(...)`: a run that found no encoder, now that a screen is lit, nobody streaming, once per run and
    RESTARTS_MAX times per start of the plugin — ConsoleDeck then restarts the user unit (`systemctl --user restart`, as
    the console's user, no root). The panel says « Prête » only once an encoder is found.
"""
import os
import re
import time

from . import proc

UNIT = 'app-dev.lizardbyte.app.Sunshine.service'
PROGRAM = '/usr/bin/sunshine'
UNIT_FILES = ('/usr/lib/systemd/user/' + UNIT, '/etc/systemd/user/' + UNIT)
WEB_PORT = 47990   # Sunshine's own page (pairing by PIN), on the local network
ENABLED = ('enabled', 'enabled-runtime')
NOT_INSTALLED = {'installed': False, 'enabled': False, 'running': False, 'starting': False, 'failed': False}


_run = proc.run
_user = proc.user_systemctl


def installed(exists=os.path.exists):
    return exists(PROGRAM) and any(exists(p) for p in UNIT_FILES)


def status(account, run=_run, exists=os.path.exists):
    """{'installed', 'enabled', 'running', 'starting', 'failed'}, as systemd says them; nothing else of Sunshine is read."""
    if not installed(exists):
        return dict(NOT_INSTALLED)
    _, out, _ = _user(account, ['is-active', UNIT], run, exists)
    state = out.strip()
    _, out, _ = _user(account, ['is-enabled', UNIT], run, exists)
    return {'installed': True, 'enabled': out.strip() in ENABLED, 'running': state in ('active', 'activating', 'reloading'),
            'starting': state == 'activating', 'failed': state == 'failed'}


def apply(account, on, run=_run, exists=os.path.exists):
    """Enables and starts the user unit (`on`), or disables and stops it, so that Sunshine runs and starts with the console
    exactly when `on`. Nothing asked when it already is so. Returns the status after, with `ok` and, on a refusal, a short
    `error` code."""
    if not installed(exists):
        return {'ok': not on, **NOT_INSTALLED, **({'error': 'not-installed'} if on else {})}
    now = status(account, run, exists)
    on = bool(on)
    if now['enabled'] == on and now['running'] == on:
        return {'ok': True, **now}
    if on:
        if now['failed']:
            _user(account, ['reset-failed', UNIT], run, exists)
        code, _, _ = _user(account, ['enable', '--now', '--no-block', UNIT], run, exists)
    else:
        code, _, _ = _user(account, ['disable', '--now', UNIT], run, exists)
    after = status(account, run, exists)
    ok = code == 0 and after['enabled'] == on
    return {'ok': ok, **after, **({} if ok else {'error': 'systemctl'})}


BASE_PORT = 47989
STREAM_PORTS = (BASE_PORT + 9, BASE_PORT + 10, BASE_PORT + 11)   # video, control (ENet), audio: open during a session only
ENCODER = 'libx264'
SOCKET_TABLES = ('/proc/net/udp', '/proc/net/udp6')


def _read(path):
    try:
        with open(path, encoding='ascii', errors='replace') as f:
            return f.read(1 << 20)
    except OSError:
        return ''


def session_open(read=_read, ports=STREAM_PORTS):
    """True while a UDP socket is bound to one of Sunshine's stream ports (a screen streams the console now)."""
    for table in SOCKET_TABLES:
        for line in read(table).splitlines()[1:]:
            parts = line.split()
            if len(parts) < 2 or ':' not in parts[1]:
                continue
            try:
                if int(parts[1].rsplit(':', 1)[1], 16) in ports:
                    return True
            except ValueError:
                continue
    return False




# ---- an encoder found, or Sunshine started again once the screen is lit -------------------------

LOG = ('.config', 'sunshine', 'sunshine.log')
DRM = '/sys/class/drm'
FOUND = re.compile(r'Found (?:H\.264|HEVC|AV1) encoder: (\S+) \[(\w+)\]')
NO_ENCODER = re.compile(r'Unable to find display or encoder|Video failed to find working encoder')
STAMP = re.compile(r'^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)')
RUN_SLACK_S = 60          # the log's first line is written within a second of the start; a minute of slack
RESTARTS_MAX = 3
LOG_MAX = 1 << 20


def encoder_of(text):
    """What the encoder probe of one run said: {'probed': True, 'encoder': 'libx264 [software]' or None} after its last
   , {'probed': False, 'encoder': None} while none is written. Only the probe's lines are looked at."""
    probed, encoder = False, None
    for line in str(text or '').splitlines():
        found = FOUND.search(line)
        if found:
            probed, encoder = True, f'{found.group(1)} [{found.group(2)}]'
        elif NO_ENCODER.search(line):
            probed, encoder = True, None
    return {'probed': probed, 'encoder': encoder}


def first_stamp(text):
    """The time (epoch, local time as Sunshine writes it) of the log's first line, or None."""
    m = STAMP.match(str(text or '').lstrip('\ufeff'))
    if not m:
        return None
    try:
        return time.mktime(time.strptime(m.group(1), '%Y-%m-%d %H:%M:%S'))
    except (ValueError, OverflowError):
        return None


def _boot_time(read=_read):
    for line in read('/proc/stat').splitlines():
        if line.startswith('btime '):
            try:
                return int(line.split()[1])
            except (IndexError, ValueError):
                return None
    return None


def process(uid, proc='/proc', read=_read):
    """(pid, start epoch) of Sunshine's process (its name « sunshine », owned by `uid`), or None. Only names and owners are
    read, never a command line."""
    try:
        pids = [p for p in os.listdir(proc) if p.isdigit()]
    except OSError:
        return None
    boot, ticks = _boot_time(read), os.sysconf('SC_CLK_TCK') if hasattr(os, 'sysconf') else 100
    for pid in pids:
        if read(f'{proc}/{pid}/comm').strip() != 'sunshine':
            continue
        owner = next((line.split()[1] for line in read(f'{proc}/{pid}/status').splitlines() if line.startswith('Uid:')), None)
        if uid is not None and str(owner) != str(uid):
            continue
        stat = read(f'{proc}/{pid}/stat')
        try:
            start = int(stat.rsplit(')', 1)[1].split()[19])
        except (IndexError, ValueError):
            start = None
        return int(pid), (boot + start / ticks) if boot is not None and start is not None else None
    return None


def encoder_state(home, uid, proc='/proc', read=_read, known=None):
    """The encoder of Sunshine's CURRENT run: {'pid', 'probed', 'encoder'}; None when Sunshine does not run. A log older
    than the process (not yet rotated, or another run's) reads as not probed yet. `known`: the answer of an earlier look
    that found the encoder; while the same run goes on it is still true, and the log is not read again."""
    found = process(uid, proc, read)
    if not found:
        return None
    pid, started = found
    if isinstance(known, dict) and known.get('encoder') and known.get('pid') == pid:
        return dict(known)
    text = read(os.path.join(str(home or ''), *LOG))
    stamp = first_stamp(text)
    if started is not None and (stamp is None or stamp < started - RUN_SLACK_S):
        return {'pid': pid, 'probed': False, 'encoder': None}
    return {'pid': pid, **encoder_of(text)}


def display_lit(drm=DRM, read=_read):
    """True when a connector of a graphics card is connected and enabled (gamescope's screen on)."""
    try:
        names = sorted(os.listdir(drm))
    except OSError:
        return False
    for name in names:
        if not re.match(r'^card\d+-', name):
            continue
        if read(f'{drm}/{name}/status').strip() == 'connected' and read(f'{drm}/{name}/enabled').strip() == 'enabled':
            return True
    return False


def should_restart(state, lit, streaming, tried, restarts):
    """Whether to start Sunshine again now: its run found no encoder, a screen is lit, nobody streams, this run was not
    restarted already (`tried`: the pids restarted) and fewer than RESTARTS_MAX restarts were made since the plugin started."""
    return bool(state and state.get('probed') and not state.get('encoder') and lit and not streaming
                and state.get('pid') not in (tried or ()) and restarts < RESTARTS_MAX)


def restart(account, run=_run, exists=os.path.exists):
    """`systemctl --user restart` of Sunshine's unit, as the console's user (no root, nothing else touched); True when asked."""
    code, _, _ = _user(account, ['restart', '--no-block', UNIT], run, exists)
    return code == 0


__all__ = ['ENCODER', 'RESTARTS_MAX', 'STREAM_PORTS', 'UNIT', 'WEB_PORT', 'apply', 'display_lit', 'encoder_of', 'encoder_state',
           'installed', 'process', 'restart', 'session_open', 'should_restart', 'status']
