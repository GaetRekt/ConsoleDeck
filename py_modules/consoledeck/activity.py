"""Whether the console is at rest: no game, no hand on a controller lately, no package manager, no transfer.

Input is watched with the kernel's own event devices, controllers only: a device is kept when the kernel says
it has axes and gamepad or joystick buttons (EVIOCGBIT), or when udev names it *-event-joystick. Keyboards, mice and
everything else are closed right after that question and never read. One thread blocks in select() on the controllers
and only notes the time of the last event; nothing is decoded or kept. It costs nothing while nobody touches anything.

during a game the sticks send hundreds of events a second (Steam's virtual controller included), and the thread
woke for each batch of them. It now rests `pause` seconds after each batch it notes: at most one wake-up every two
seconds however busy the hands are. What it tells does not change — someone touched a controller, to the nearest two
seconds where rest is counted in minutes. What arrives meanwhile waits in the kernel's buffer and is read away, unread,
at the next pass; a buffer that overflows only drops events nobody decodes.
"""
import fcntl
import os
import select
import threading
import time
from pathlib import Path

PROC = Path('/proc')
INPUT = Path('/dev/input')
PACMAN_LOCK = Path('/var/lib/pacman/db.lck')
# what holds that lock while it runs, by process name (15 characters, the kernel's limit)
PACKAGE_MANAGERS = {b'pacman', b'pamac', b'pamac-daemon', b'pamac-manager', b'packagekitd', b'yay', b'paru', b'pikaur', b'octopi',
                    b'octopi-helper', b'shelly'}

EV_KEY, EV_ABS = 0x01, 0x03
BTN_JOYSTICK, BTN_GAMEPAD, BTN_GAMEPAD_LAST = 0x120, 0x130, 0x13e   # BTN_SOUTH is BTN_GAMEPAD
KEY_MAX = 0x2ff


def _eviocgbit(ev, length):
    """EVIOCGBIT(ev, length) = _IOC(_IOC_READ, 'E', 0x20 + ev, length)."""
    return (2 << 30) | (length << 16) | (ord('E') << 8) | (0x20 + ev)


def _bit(mask, n):
    return n // 8 < len(mask) and bool(mask[n // 8] >> (n % 8) & 1)


def looks_like_controller(ev_bits, key_bits):
    """A gamepad or a joystick: axes (EV_ABS) and at least one of the gamepad (BTN_SOUTH…) or joystick buttons."""
    if not (_bit(ev_bits, EV_KEY) and _bit(ev_bits, EV_ABS)):
        return False
    return any(_bit(key_bits, n) for n in range(BTN_JOYSTICK, BTN_GAMEPAD_LAST + 1))


def _capabilities(fd):
    ev = bytearray(4)
    keys = bytearray(KEY_MAX // 8 + 1)
    fcntl.ioctl(fd, _eviocgbit(0, len(ev)), ev)
    fcntl.ioctl(fd, _eviocgbit(EV_KEY, len(keys)), keys)
    return bytes(ev), bytes(keys)


def joystick_links(root=INPUT):
    """The event devices udev names as joysticks (/dev/input/by-id/*-event-joystick)."""
    out = set()
    try:
        for link in (Path(root) / 'by-id').glob('*-event-joystick'):
            try:
                out.add(os.path.realpath(link))
            except OSError:
                continue
    except OSError:
        pass
    return out


def open_controllers(root=INPUT):
    """The controllers only, opened non-blocking; any other device is closed at once, unread (also read by the launch
    curtain for its B, overlay.ButtonWatch)."""
    root = Path(root)
    fds, joysticks = [], joystick_links(root)
    for path in sorted(root.glob('event*'))[:64]:
        try:
            fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | getattr(os, 'O_CLOEXEC', 0))
        except OSError:
            continue
        keep = os.path.realpath(path) in joysticks
        if not keep:
            try:
                keep = looks_like_controller(*_capabilities(fd))
            except OSError:
                keep = False
        if keep:
            fds.append(fd)
        else:
            os.close(fd)
    return fds


PAUSE = 2   # seconds of rest after a batch of events


class InputWatch:
    """`last`: when a controller was last touched, on the wall clock (compared with other hours of the day). For how long
    nobody touched one is counted on `steady` instead: the hour that arrives from the network after a start without a clock
    battery, or eight hours asleep, are not hours without a touch."""

    def __init__(self, root=INPUT, clock=time.time, pause=PAUSE, steady=time.monotonic):
        self.root, self.clock, self.pause, self.steady = Path(root), clock, pause, steady
        self._touched()              # a fresh start counts as activity: nothing runs in the first minutes
        self._stop = threading.Event()
        self._thread = None

    def _touched(self):
        self.last, self.touched_at = self.clock(), self.steady()

    def _open(self):
        return open_controllers(self.root)

    def _devices(self):
        """The names of the event devices: a cheap look, every second, for a controller that comes or goes."""
        try:
            return frozenset(n for n in os.listdir(self.root) if n.startswith('event'))
        except OSError:
            return frozenset()

    def _run(self):
        # the devices were opened again only once a minute, so a controller that connected meanwhile (a
        # Bluetooth pad waking up, the remote's virtual pad) was not heard for up to 60 s: seen on a BC-250, a rest
        # that did not end on B. Now the list of devices is looked at every second, and a new controller counts as
        # someone there (turning a pad on is already a touch).
        devices, fds, reopen_at = self._devices(), self._open(), self.clock() + 60
        try:
            while not self._stop.is_set():
                now_devices = self._devices()
                if self.clock() >= reopen_at or now_devices != devices:
                    before = len(fds)
                    for fd in fds:
                        os.close(fd)
                    devices, fds, reopen_at = now_devices, self._open(), self.clock() + 60
                    if len(fds) > before:
                        self._touched()
                if not fds:
                    self._stop.wait(1)
                    continue
                try:
                    ready, _, _ = select.select(fds, [], [], 1)
                except (OSError, ValueError):
                    ready = []
                    reopen_at = 0
                for fd in ready:
                    try:
                        while os.read(fd, 4096):
                            pass
                    except BlockingIOError:
                        pass
                    except OSError:
                        reopen_at = 0
                if ready:
                    self._touched()
                    self._stop.wait(self.pause)    # someone is there: noted; the next look in `pause` seconds
        finally:
            for fd in fds:
                os.close(fd)

    def start(self):
        if self._thread is None:
            self._thread = threading.Thread(target=self._run, name='consoledeck-input', daemon=True)
            self._thread.start()

    def stop(self):
        self._stop.set()

    def idle_seconds(self):
        return max(0, int(self.steady() - self.touched_at))


def game_running(proc=PROC):
    """A game started by Steam lives under a `reaper SteamLaunch` process; one alone means a game is on."""
    try:
        pids = [p for p in os.listdir(proc) if p.isdigit()]
    except OSError:
        return False
    for pid in pids:
        try:
            with open(f'{proc}/{pid}/cmdline', 'rb') as f:
                argv = f.read(4096).split(b'\0')
        except OSError:
            continue
        if argv and os.path.basename(argv[0]) == b'reaper' and b'SteamLaunch' in argv:
            return True
    return False


def transfer_running(proc=PROC):
    """A download or an install of GameDeck or ROMDeck (aria2c, qBittorrent busy, 7-Zip, an installer under Wine)."""
    names = {b'aria2c', b'7zz', b'7z', b'unrar', b'innoextract', b'pacman', b'flatpak', b'rpm-ostree', b'steamos-atomupd'}
    try:
        pids = [p for p in os.listdir(proc) if p.isdigit()]
    except OSError:
        return False
    for pid in pids:
        try:
            with open(f'{proc}/{pid}/comm', 'rb') as f:
                comm = f.read(64).strip()
        except OSError:
            continue
        if comm in names:
            return True
    return False


def package_lock(lock=None, proc=PROC):
    """What pacman's lock file says: '' (none), 'package-manager' (something is being installed), or 'package-lock' — left
    there by an install the power cut short: older than this start of the console, and no package manager runs. pacman
    never takes such a lock away, and installs nothing while it is there. It is said on the Updates page, never removed
    from here: what was being installed may be half in place."""
    try:
        made = os.stat(PACMAN_LOCK if lock is None else lock).st_mtime
    except OSError:
        return ''
    try:
        with open(f'{proc}/stat') as f:
            started = next(int(line.split()[1]) for line in f if line.startswith('btime '))
        running = {_comm(proc, p) for p in os.listdir(proc) if p.isdigit()}
    except (OSError, ValueError, StopIteration):
        return 'package-manager'
    return 'package-lock' if made < started - 60 and not running & PACKAGE_MANAGERS else 'package-manager'


def _comm(proc, pid):
    try:
        with open(f'{proc}/{pid}/comm', 'rb') as f:
            return f.read(64).strip()
    except OSError:
        return b''


def inhibitors(run=None, streaming=None):
    """who holds an « idle » lock of systemd-logind in « block » mode (`systemd-inhibit --what=idle`): the console's
    convention for « in use » — MediaDeck while it plays, NovaHome during a call, any program that asks the same. A
    plugin that dies frees its lock by itself. ConsoleDeck's own locks are left out. [] when it cannot be read.
    Read from logind itself (ListInhibitors, JSON): names may hold spaces.
    a Moonlight session counts as a lock (« Moonlight » first): Sunshine takes none, and a
    session with a keyboard and a mouse moves no controller — the screen went off and the game froze under it."""
    import json
    import subprocess
    if streaming is None:
        from .sunshine import session_open as streaming
    try:
        if streaming():
            return ['Moonlight', *inhibitors(run, streaming=lambda: False)]
    except Exception:  # noqa: BLE001 — a table not read is no session
        pass
    try:
        out = (run or subprocess.run)(['/usr/bin/busctl', 'call', 'org.freedesktop.login1', '/org/freedesktop/login1',
                                       'org.freedesktop.login1.Manager', 'ListInhibitors', '--json=short'],
                                      capture_output=True, text=True, timeout=10).stdout
        rows = json.loads(out).get('data', [[]])[0]
    except (OSError, subprocess.SubprocessError, ValueError, AttributeError, IndexError):
        return []
    return [str(r[1]) for r in rows if isinstance(r, list) and len(r) >= 4 and 'idle' in str(r[0]).split(':')
            and r[3] == 'block' and r[1] != 'ConsoleDeck']


_qbit = {}
TORRENT_BURST = 4 * 1024 * 1024      # written since the reference: a transfer at once
TORRENT_RATE = 64 * 1024             # bytes a second over at least TORRENT_WINDOW seconds: a transfer, however slow
TORRENT_WINDOW, TORRENT_RENEW = 30, 60


def torrent_writing(proc=PROC, seen=_qbit, clock=time.monotonic):
    """GameDeck's qbittorrent-nox stays up between downloads; it counts as a transfer only when it writes to the disk
    (the bytes written, /proc/<pid>/io). One verdict for every caller: the bytes are compared with a reference at least
    TORRENT_WINDOW seconds old (renewed each TORRENT_RENEW seconds), so that a caller that looks every five seconds does
    not take a slow download for nothing. The first look only takes the measure."""
    busy = False
    now = clock()
    try:
        pids = [p for p in os.listdir(proc) if p.isdigit()]
    except OSError:
        return False
    alive = set()
    for pid in pids:
        try:
            with open(f'{proc}/{pid}/comm', 'rb') as f:
                if f.read(64).strip() not in (b'qbittorrent-nox', b'qbittorrent'):
                    continue
            with open(f'{proc}/{pid}/io') as f:
                written = next((int(l.split()[1]) for l in f if l.startswith('write_bytes:')), 0)
        except (OSError, ValueError):
            continue
        alive.add(pid)
        ref = seen.get(pid)
        if not isinstance(ref, dict):
            seen[pid] = {'bytes': written, 'at': now, 'busy': False}
            continue
        delta, span = written - ref['bytes'], now - ref['at']
        if delta > TORRENT_BURST or (span >= TORRENT_WINDOW and delta / span > TORRENT_RATE):
            verdict = True
        elif span >= TORRENT_WINDOW or delta < 0:
            verdict = False
        else:
            verdict = ref['busy']               # too short to say: the last verdict
        if span >= TORRENT_RENEW or delta < 0:
            seen[pid] = {'bytes': written, 'at': now, 'busy': verdict}
        else:
            ref['busy'] = verdict
        busy = busy or verdict
    for pid in [p for p in seen if p not in alive]:
        del seen[pid]
    return busy


PLUGINS_DIR = 'homebrew/plugins'                 # Decky's plugins, under the console's user
TOOLKIT_LOGS = 'homebrew/logs/decky-toolkit'      # Decky Toolkit writes a line for each call it serves (its audit)


def _newest_mtime(folder, children=True):
    """The newest modification time of a folder and, if asked, of what it holds directly (0 when unreadable)."""
    try:
        newest = os.stat(folder).st_mtime
    except OSError:
        return 0.0
    if children:
        try:
            with os.scandir(folder) as it:
                for entry in it:
                    try:
                        newest = max(newest, entry.stat(follow_symlinks=False).st_mtime)
                    except OSError:
                        continue
        except OSError:
            pass
    return newest


def recent_use(home, within_s, now=None):
    """Signs of someone using the console that are not a controller, '' when none in the last `within_s` seconds — 'plugins': a Decky plugin installed, updated or
    removed (its folder, or the folder of plugins, changed); 'remote-session': Decky Toolkit served a call (its log was
    written: every call is audited there). Only times of modification are read, never a file's content."""
    if not home:
        return ''
    now = time.time() if now is None else now
    if now - _newest_mtime(os.path.join(home, PLUGINS_DIR)) < within_s:
        return 'plugins'
    if now - _newest_mtime(os.path.join(home, TOOLKIT_LOGS)) < within_s:
        return 'remote-session'
    return ''


def rest_state(watch, need_idle_s, proc=PROC, lock=None, locks=inhibitors):
    """(at_rest, reason) — reason names what keeps the console busy."""
    if game_running(proc):
        return False, 'game'
    held_by = package_lock(lock, proc)
    if held_by:
        return False, held_by
    if transfer_running(proc) or torrent_writing(proc):
        return False, 'transfer'
    held = locks()
    if held:
        return False, 'in-use:' + held[0][:40]    # a film, a call…: never a reboot over it
    idle = watch.idle_seconds()
    if idle < need_idle_s:
        return False, f'input:{idle}'
    return True, ''


__all__ = ['InputWatch', 'game_running', 'inhibitors', 'joystick_links', 'looks_like_controller', 'open_controllers', 'package_lock', 'recent_use', 'rest_state', 'torrent_writing', 'transfer_running']
