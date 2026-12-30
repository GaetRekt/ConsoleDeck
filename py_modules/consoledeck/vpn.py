"""The VPN page: WireGuard and OpenVPN through NetworkManager, NetBird and Pangolin through their own
command line, the user's own servers.

Everything here runs as root, so every outside value is checked before it reaches a command, and no command goes
through a shell: each one is a list of arguments. A key, a secret or a setup key never stands in an argument (anyone on
the console can read the arguments of a process) nor in a log: NetBird reads its setup key from a file of ours (0600,
removed right after), Pangolin reads its identifiers from the environment (a 0600 file systemd reads for it), and
`mask()` blanks them from anything said or written.

- Profiles: a `.conf` (WireGuard) or `.ovpn` (OpenVPN) found in ~/Downloads, in DeckyLocalsend's folder of received files,
  or sent from the phone through the web remote (kept in INBOX, root only). It is read without following any link,
  copied under a clean name into a 0600 file of our own, imported by `nmcli connection import`, renamed « CD-… » and
  left off at boot; the copy is removed at once, the source on the player's word.
- NetBird: `netbird up --management-url …` with `--setup-key-file`, or by single sign-on (`--no-browser`: its address is
  read from the command's output and shown on the television as a QR code). The state is `netbird status --json`.
- Pangolin: the machine client of fosrl/cli, `pangolin up client --attach` with PANGOLIN_CLIENT_ID, _SECRET and
  _ENDPOINT in its environment (the CLI reads them there when the flags are not given: cmd/up/client/client.go), in a
  transient unit, or its own `pangolin-client` service when it is installed.
- What is missing is installed by the upgrade unit of updates.py (at rest, under an inhibitor, a snapshot first when
  snapper is there): the OpenVPN plugin from the official repositories; NetBird from a configured repository that has it
  (Chaotic-AUR, CachyOS…), else the official release of netbirdio/netbird checked against its checksums file; the
  Pangolin CLI from the official release of fosrl/cli checked against the SHA-256 GitHub gives for it (vpnfetch.py).
"""
import json
import os
import re
import stat
import subprocess
import threading
import time
from pathlib import Path

from . import proc

NMCLI = '/usr/bin/nmcli'
SYSTEMCTL = '/usr/bin/systemctl'
SYSTEMD_RUN = '/usr/bin/systemd-run'
PACMAN = '/usr/bin/pacman'
SNAPPER = '/usr/bin/snapper'
SNAPPER_ROOT = '/etc/snapper/configs/root'
SNAP_PAC_HOOK = '/usr/share/libalpm/hooks/05-snap-pac-pre.hook'
PYTHON = '/usr/bin/python3'
FETCH = Path(__file__).resolve().with_name('vpnfetch.py')
OPENVPN_PLUGIN = Path('/usr/lib/NetworkManager/VPN/nm-openvpn-service.name')
NETBIRD_BINS = ('/usr/bin/netbird', '/usr/local/bin/netbird')
PANGOLIN_BINS = ('/usr/local/bin/pangolin', '/usr/bin/pangolin')
OPENVPN_PACKAGE = 'networkmanager-vpn-plugin-openvpn'
NETBIRD_PACKAGES = ('netbird-bin', 'netbird')       # whichever a configured repository has (none of the official ones)
AUR_HELPERS = ('/usr/bin/paru', '/usr/bin/yay')
PACMAN_CONF = Path('/etc/pacman.conf')

STATE_DIR = Path('/var/lib/consoledeck')
INBOX = STATE_DIR / 'vpn-inbox'                     # files sent from the phone, root only
RUN_DIR = Path('/run/consoledeck/vpn')              # our temporary copies and the setup key, root only
PANGOLIN_TRANSIENT = 'consoledeck-pangolin'
PANGOLIN_SERVICE = 'pangolin-client'                # the name `pangolin service install client` gives its unit
PANGOLIN_UNIT_FILE = Path('/etc/systemd/system/pangolin-client.service')
PANGOLIN_ENV_FILE = Path('/etc/pangolin/pangolin-client.env')
NETBIRD_SERVICE = 'netbird'
OUR_MARK = '# Written by ConsoleDeck'

MAX_FILE = 64 * 1024
KINDS = {'.conf': 'wireguard', '.ovpn': 'openvpn'}
PREFIX = 'CD-'
MAX_LISTED = 60

UUID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
UUID_IN = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')
FILE_NAME = re.compile(r'^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,79}$')
PROFILE_NAME = re.compile(r'^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,63}$')
URL = re.compile(r'^https?://[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(:[0-9]{1,5})?(/[A-Za-z0-9._~/-]{0,100})?$')
SETUP_KEY = re.compile(r'^[A-Za-z0-9-]{8,128}$')
PANGOLIN_ID = re.compile(r'^[A-Za-z0-9_-]{1,128}$')
PANGOLIN_SECRET = re.compile(r'^[A-Za-z0-9_.+/=-]{8,256}$')
SSO_URL = re.compile(r'https?://[^\s"\'<>]+')

# The actions the page may ask for, and nothing else (main.py refuses any other name before reading its arguments).
ACTIONS = frozenset({'import', 'delete_source', 'connect', 'disconnect', 'boot', 'game_pause', 'netbird_url', 'netbird_key',
                     'netbird_sso', 'netbird_sso_stop', 'pangolin_save', 'install', 'warned'})
INSTALLS = ('openvpn', 'netbird', 'pangolin')

# ---- masking ---------------------------------------------------------------------------------------------------------------

_MASKS = (
    (re.compile(r'(?im)^(\s*(?:PrivateKey|PresharedKey)\s*=\s*)\S+'), r'\1***'),
    (re.compile(r'(?is)(<(key|tls-auth|tls-crypt|tls-crypt-v2|secret|pkcs12)>).*?(</\2>)'), r'\1***\3'),
    (re.compile(r'(?i)((?:private[-_ ]?key|preshared[-_ ]?key|secret|setup[-_ ]?key|password|passwd|token)["\']?\s*[=:]\s*["\']?)'
                r'[^\s"\',;]+'), r'\1***'),
    (re.compile(r'(?i)(--(?:secret|setup-key|password|token)[= ]+)\S+'), r'\1***'),
    (re.compile(r'(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{42,43}=(?![A-Za-z0-9+/=])'), '***'),   # a WireGuard key (32 bytes, base64)
)
_known = set()                 # the secrets of this run (a setup key, Pangolin's secret): blanked wherever they appear
_known_lock = threading.Lock()


def remember_secret(value):
    value = str(value or '')
    if len(value) >= 4:
        with _known_lock:
            _known.add(value)


def mask(text, extra=()):
    """`text` with every key and secret blanked: the WireGuard and OpenVPN keys, `secret=`, setup keys, and the secrets
    this backend was given (`remember_secret`) or passed in `extra`."""
    out = str(text or '')
    with _known_lock:
        known = sorted(_known | {str(e) for e in extra if e and len(str(e)) >= 4}, key=len, reverse=True)
    for secret in known:
        out = out.replace(secret, '***')
    for pattern, repl in _MASKS:
        out = pattern.sub(repl, out)
    return out


def _run(cmd, timeout=60, env=None):
    """A command as a list of arguments, never a shell. (code, stdout, stderr), stderr masked."""
    if not isinstance(cmd, list) or not all(isinstance(a, str) for a in cmd):
        raise TypeError('a command is a list of strings')
    code, out, err = proc.run(cmd, env=env, timeout=timeout)
    if code == -1 and 'timed out' in err:
        return -1, '', 'timeout'           # the command's arguments (a key, an address) never in the message
    return code, out, mask(err)


def first_line(text, limit=200):
    """The first meaningful line of a command's message, masked, for the page."""
    for line in mask(text).splitlines():
        line = line.strip()
        if line:
            line = re.sub(r'^(Error|Erreur)\s*:\s*', '', line)
            return line[:limit]
    return ''


# ---- secret files ------------------------------------------------------------------------------------------------------

def private_dir(path):
    """A directory only root reads (0700), made if needed."""
    path = Path(path)
    path.mkdir(parents=True, exist_ok=True)
    os.chmod(path, 0o700)
    return path


def write_private(path, data):
    """`data` (str or bytes) into a 0600 file, replaced whole; never through a link."""
    path = Path(path)
    tmp = path.with_name(f'.{path.name}.{os.getpid()}.tmp')
    try:
        tmp.unlink()
    except OSError:
        pass
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(data.encode() if isinstance(data, str) else data)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def remove(path):
    try:
        Path(path).unlink()
        return True
    except OSError:
        return False


class TempSecret:
    """A 0600 file in RUN_DIR holding a secret for one command, removed when the block ends, whatever happens."""

    def __init__(self, data, name='secret', run_dir=None):
        self.data, self.name, self.run_dir = data, name, run_dir
        self.path = None

    def __enter__(self):
        base = private_dir(self.run_dir or RUN_DIR)
        self.path = base / f'{self.name}-{os.getpid()}-{time.monotonic_ns()}'
        write_private(self.path, self.data)
        return self.path

    def __exit__(self, *exc):
        if self.path:
            remove(self.path)
        return False


# ---- the files the player can import -----------------------------------------------------------------------------------

def localsend_dir(home):
    """DeckyLocalsend's folder of received files: its `download_folder` setting (plugin-settings.json, in its settings
    folder), else its default, the `uploads` folder of its data folder (main.py of MoYoez/decky-localsend). Only a folder
    inside the player's home; None when there is none."""
    if not home:
        return None
    home = Path(home)
    try:
        real_home = home.resolve()
    except OSError:
        return None
    for name in ('decky-localsend', 'Decky-LocalSend', 'decky-localsend-plugin'):
        chosen = ''
        try:
            chosen = str(json.loads((home / 'homebrew/settings' / name / 'plugin-settings.json').read_text()).get('download_folder') or '')
        except (OSError, ValueError, AttributeError):
            pass
        for candidate in ([Path(chosen).expanduser()] if chosen else []) + [home / 'homebrew/data' / name / 'uploads']:
            try:
                real = candidate.resolve()
            except OSError:
                continue
            if real.is_dir() and (real == real_home or real_home in real.parents):
                return real
    return None


def source_dirs(home, inbox=None):
    """[(label, folder)]: the phone's (always), ~/Downloads, DeckyLocalsend's."""
    out = [('phone', Path(inbox or INBOX))]
    if home:
        out.append(('downloads', Path(home) / 'Downloads'))
        ls = localsend_dir(home)
        if ls and all(ls != d for _, d in out):
            out.append(('localsend', ls))
    return out


def _kind_of(name):
    return KINDS.get(os.path.splitext(name)[1].lower())


def _read_at(dir_fd, name):
    """The bytes of a plain file of an open folder (MAX_FILE at most), never through a link; b'' when unreadable."""
    try:
        fd = os.open(name, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_NONBLOCK', 0), dir_fd=dir_fd)
    except OSError:
        return b''
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            return b''
        return os.read(fd, MAX_FILE + 1)
    except OSError:
        return b''
    finally:
        os.close(fd)


WG_KEY = re.compile(r'^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$')


def is_wireguard(data):
    """Whether `data` is a WireGuard profile: an [Interface] section with a PrivateKey that is a key (32 bytes in base64),
    and an Address or a ListenPort in it. Only what is inside that section counts; any other .conf (dkms.conf, a
    program's settings) is not one."""
    if not data or len(data) > MAX_FILE or b'\0' in data:
        return False
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        return False
    section, found = '', {}
    for line in text.splitlines():
        line = line.split('#', 1)[0].strip()
        if not line:
            continue
        if line.startswith('[') and line.endswith(']'):
            section = line[1:-1].strip().lower()
            continue
        if section == 'interface' and '=' in line:
            key, value = (x.strip() for x in line.split('=', 1))
            found.setdefault(key.lower(), value)
    return bool(WG_KEY.match(found.get('privatekey', ''))) and bool(found.get('address') or found.get('listenport'))


def list_files(dirs):
    """The .conf and .ovpn files of each folder and of its folders one level down (DeckyLocalsend makes one per
    transfer); links are never followed. [{id, label, name, rel, kind, size, mtime}], newest first."""
    found = []

    def scan(fd, sub):
        """(sub, name, stat) of one folder, each entry looked at while its folder is open, never through a link. A .conf
        is kept only when it is a WireGuard profile (DKMS's dkms.conf, in a module's sources unpacked in
        Downloads, was offered as one): read here, in its open folder, never through a link."""
        out, subs = [], []
        for e in os.scandir(fd):
            try:
                st = e.stat(follow_symlinks=False)
            except OSError:
                continue
            if stat.S_ISDIR(st.st_mode) and sub is None and not e.name.startswith('.'):
                subs.append(e.name)
            if _kind_of(e.name) == 'wireguard' and stat.S_ISREG(st.st_mode) and 0 < st.st_size <= MAX_FILE \
                    and not is_wireguard(_read_at(fd, e.name)):
                continue
            out.append((sub, e.name, st))
        return out, subs

    for label, base in dirs:
        try:
            top = os.open(base, os.O_RDONLY | os.O_DIRECTORY | getattr(os, 'O_NOFOLLOW', 0))
        except OSError:
            continue
        try:
            entries, subs = scan(top, None)
            for sub in sorted(subs)[:40]:
                try:
                    fd = os.open(sub, os.O_RDONLY | os.O_DIRECTORY | getattr(os, 'O_NOFOLLOW', 0), dir_fd=top)
                except OSError:
                    continue
                try:
                    entries += scan(fd, sub)[0]
                finally:
                    os.close(fd)
        finally:
            os.close(top)
        for sub, name, st in entries:
            kind = _kind_of(name)
            if not kind or not FILE_NAME.match(name):
                continue
            if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_FILE or st.st_size == 0:
                continue
            rel = f'{sub}/{name}' if sub else name
            found.append({'id': f'{label}:{rel}', 'label': label, 'name': name, 'rel': rel, 'kind': kind,
                          'size': st.st_size, 'mtime': int(st.st_mtime)})
    found.sort(key=lambda f: -f['mtime'])
    return found[:MAX_LISTED]


def _parse_id(file_id, dirs):
    """(folder, [parts]) of an id given by the page, or None: a known folder, one or two plain names."""
    label, sep, rel = str(file_id or '').partition(':')
    base = dict(dirs).get(label)
    if not sep or base is None:
        return None
    parts = rel.split('/')
    if not 1 <= len(parts) <= 2 or any(p in ('', '.', '..') or p.startswith('.') for p in parts):
        return None
    if not FILE_NAME.match(parts[-1]) or not _kind_of(parts[-1]):
        return None
    return Path(base), parts


def _open_parent(base, parts):
    """A descriptor on the folder holding the file, reached without following any link."""
    flags = os.O_RDONLY | os.O_DIRECTORY | getattr(os, 'O_NOFOLLOW', 0)
    fd = os.open(base, flags)
    if len(parts) == 2:
        try:
            sub = os.open(parts[0], flags, dir_fd=fd)
        finally:
            os.close(fd)
        fd = sub
    return fd


def read_source(file_id, dirs):
    """(name, kind, bytes) of a listed file, read without following a link: a plain file of 64 KiB at most."""
    parsed = _parse_id(file_id, dirs)
    if not parsed:
        raise ValueError('file')
    base, parts = parsed
    fd = _open_parent(base, parts)
    try:
        f = os.open(parts[-1], os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_NONBLOCK', 0), dir_fd=fd)
    finally:
        os.close(fd)
    try:
        st = os.fstat(f)
        if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_FILE:
            raise ValueError('file')
        data = os.read(f, MAX_FILE + 1)
    finally:
        os.close(f)
    if len(data) > MAX_FILE:
        raise ValueError('size')
    return parts[-1], _kind_of(parts[-1]), data


def delete_source(file_id, dirs):
    """Removes a listed file (it holds keys): the name itself, never what a link points to."""
    parsed = _parse_id(file_id, dirs)
    if not parsed:
        return False
    base, parts = parsed
    try:
        fd = _open_parent(base, parts)
    except OSError:
        return False
    try:
        st = os.stat(parts[-1], dir_fd=fd, follow_symlinks=False)
        if not (stat.S_ISREG(st.st_mode) or stat.S_ISLNK(st.st_mode)):
            return False
        os.unlink(parts[-1], dir_fd=fd)
        return True
    except OSError:
        return False
    finally:
        os.close(fd)


_OVPN_FILE_OPTIONS = re.compile(r'^\s*(ca|cert|key|tls-auth|tls-crypt|tls-crypt-v2|pkcs12|secret|auth-user-pass|crl-verify|dh|'
                                r'extra-certs|askpass|auth-user-pass-verify|up|down|script-security|plugin|'
                                r'client-connect|client-disconnect|learn-address|route-up|route-pre-down|ipchange|tls-verify)'
                                r'(?=[ \t]|$)[ \t]*(\S*)', re.I | re.M)
SCRIPT_OPTIONS = ('up', 'down', 'script-security', 'plugin', 'auth-user-pass-verify', 'askpass', 'client-connect',
                  'client-disconnect', 'learn-address', 'route-up', 'route-pre-down', 'ipchange', 'tls-verify')


def check_profile(kind, data):
    """'' when `data` is a profile of `kind` we can import, else the reason (a code the page words)."""
    if len(data) > MAX_FILE:
        return 'size'
    if b'\0' in data:
        return 'binary'
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        return 'binary'
    if kind == 'wireguard':
        return '' if is_wireguard(data) else 'not_wireguard'
    if kind == 'openvpn':
        if not re.search(r'(?im)^\s*(remote|client)\b', text):
            return 'not_openvpn'
        for m in _OVPN_FILE_OPTIONS.finditer(text):
            option, arg = m.group(1).lower(), m.group(2)
            # a script run by OpenVPN, or a file read beside the profile (root would read it): refused. Inline blocks only.
            if option in SCRIPT_OPTIONS:
                return 'scripts'
            if arg and arg.lower() != 'none' and not arg.startswith('['):
                return 'external_files'                    # `auth-user-pass` alone asks for a name and a password: fine
        return ''
    return 'kind'


def save_inbox(name, data, inbox=None):
    """A file sent from the phone, kept root-only until imported. (path, '') or (None, reason)."""
    name = str(name or '').strip()
    if not FILE_NAME.match(name) or '/' in name:
        return None, 'name'
    kind = _kind_of(name)
    if not kind:
        return None, 'extension'
    why = check_profile(kind, data)
    if why:
        return None, why
    base = private_dir(inbox or INBOX)
    stem, ext = os.path.splitext(name)
    target, n = base / name, 2
    while target.exists() and n < 100:
        target, n = base / f'{stem}-{n}{ext}', n + 1
    write_private(target, data)
    return target, ''


# ---- NetworkManager -------------------------------------------------------------------------------------------------------

def split_terse(line):
    """The fields of one line of `nmcli -t` (`:` separates, `\\:` and `\\\\` are escaped)."""
    out, cur, i = [], [], 0
    while i < len(line):
        c = line[i]
        if c == '\\' and i + 1 < len(line):
            cur.append(line[i + 1])
            i += 2
            continue
        if c == ':':
            out.append(''.join(cur))
            cur = []
        else:
            cur.append(c)
        i += 1
    out.append(''.join(cur))
    return out


NM_STATES = {'activated': 'on', 'activating': 'busy', 'deactivating': 'busy'}


def nm_profiles(run=_run, nmcli=NMCLI):
    """The WireGuard and VPN connections NetworkManager knows: [{key, uuid, name, type, state, boot, ours}]; None when
    nmcli does not answer."""
    code, out, _ = run([nmcli, '-t', '-f', 'NAME,UUID,TYPE,AUTOCONNECT,STATE', 'connection', 'show'], timeout=20)
    if code != 0:
        return None
    rows = []
    for line in out.splitlines():
        f = split_terse(line)
        if len(f) < 5 or f[2] not in ('wireguard', 'vpn') or not UUID.match(f[1]):
            continue
        kind = 'wireguard' if f[2] == 'wireguard' else 'vpn'
        if kind == 'vpn':
            c, service, _ = run([nmcli, '-g', 'vpn.service-type', 'connection', 'show', 'uuid', f[1]], timeout=10)
            kind = 'openvpn' if c == 0 and 'openvpn' in service else 'vpn'
        rows.append({'key': f'nm:{f[1]}', 'uuid': f[1], 'name': f[0][:80], 'type': kind,
                     'state': NM_STATES.get(f[4], 'off'), 'boot': f[3] == 'yes', 'ours': f[0].startswith(PREFIX)})
    return rows


def clean_stem(name, limit):
    """A name for a file or an interface: letters, digits, - and _ only."""
    stem = re.sub(r'[^A-Za-z0-9_-]+', '-', os.path.splitext(name)[0]).strip('-_')
    return (stem or 'vpn')[:limit]


def profile_name(name, taken):
    """« CD-<name> », unique among `taken`."""
    base = PREFIX + (re.sub(r'[^A-Za-z0-9 ._()+-]+', '-', os.path.splitext(name)[0]).strip(' -.') or 'VPN')[:40]
    out, n = base, 2
    while out in taken:
        out, n = f'{base}-{n}', n + 1
    return out


def import_profile(name, kind, data, run=_run, nmcli=NMCLI, run_dir=None, taken=()):
    """Imports one profile: a clean 0600 copy (WireGuard names the interface after the file: 15 characters at most), then
    `nmcli connection import`, then « CD-… » and no autoconnect. The copy is removed whatever happens.
    {ok, uuid, name} or {ok: False, error: code, detail}."""
    why = check_profile(kind, data)
    if why:
        return {'ok': False, 'error': why}
    ext = '.conf' if kind == 'wireguard' else '.ovpn'
    base = private_dir(Path(run_dir or RUN_DIR) / f'import-{os.getpid()}-{time.monotonic_ns()}')
    copy = base / (clean_stem(name, 15) + ext)
    try:
        write_private(copy, data)
        code, out, err = run([nmcli, 'connection', 'import', 'type', kind, 'file', str(copy)], timeout=60)
    finally:
        remove(copy)
        try:
            base.rmdir()
        except OSError:
            pass
    found = UUID_IN.search(out or '')
    if code != 0 or not found:
        return {'ok': False, 'error': 'import', 'detail': first_line(err or out)}
    uuid = found.group(0)
    title = profile_name(name, set(taken))
    code, _, err = run([nmcli, 'connection', 'modify', 'uuid', uuid, 'connection.autoconnect', 'no', 'connection.id', title], timeout=30)
    if code != 0:
        return {'ok': True, 'uuid': uuid, 'name': title, 'warning': first_line(err)}
    return {'ok': True, 'uuid': uuid, 'name': title}


def nm_up(uuid, run=_run, nmcli=NMCLI):
    if not UUID.match(str(uuid)):
        return {'ok': False, 'error': 'uuid'}
    code, out, err = run([nmcli, '--wait', '60', 'connection', 'up', 'uuid', uuid], timeout=90)
    return {'ok': True} if code == 0 else {'ok': False, 'error': 'connect', 'detail': first_line(err or out)}


def nm_down(uuid, run=_run, nmcli=NMCLI):
    if not UUID.match(str(uuid)):
        return {'ok': False, 'error': 'uuid'}
    code, out, err = run([nmcli, 'connection', 'down', 'uuid', uuid], timeout=60)
    return {'ok': True} if code == 0 else {'ok': False, 'error': 'disconnect', 'detail': first_line(err or out)}


def nm_boot(uuid, on, run=_run, nmcli=NMCLI):
    if not UUID.match(str(uuid)):
        return {'ok': False, 'error': 'uuid'}
    code, _, err = run([nmcli, 'connection', 'modify', 'uuid', uuid, 'connection.autoconnect', 'yes' if on else 'no'], timeout=30)
    return {'ok': True} if code == 0 else {'ok': False, 'error': 'boot', 'detail': first_line(err)}


# ---- systemd services -----------------------------------------------------------------------------------------------------

def unit_info(name, run=_run):
    """{loaded, active, enabled, result} of a unit."""
    code, out, _ = run([SYSTEMCTL, 'show', f'{name}.service', '--property=LoadState,ActiveState,UnitFileState,Result'], timeout=15)
    values = dict(line.split('=', 1) for line in out.splitlines() if '=' in line) if code == 0 else {}
    return {'loaded': values.get('LoadState') == 'loaded', 'active': values.get('ActiveState', 'inactive'),
            'enabled': values.get('UnitFileState') in ('enabled', 'enabled-runtime'), 'result': values.get('Result', '')}


def service_boot(name, on, run=_run):
    code, _, err = run([SYSTEMCTL, 'enable' if on else 'disable', f'{name}.service'], timeout=30)
    return {'ok': True} if code == 0 else {'ok': False, 'error': 'boot', 'detail': first_line(err)}


def find(candidates, exists=os.path.exists):
    return next((c for c in candidates if exists(c)), '')


# ---- NetBird ----------------------------------------------------------------------------------------------------------------

NETBIRD_STATES = {'Connected': 'on', 'Connecting': 'busy', 'Idle': 'off', 'NeedsLogin': 'login', 'LoginFailed': 'login',
                  'SessionExpired': 'login'}


def netbird_status(binary, run=_run):
    """{daemon, state, ip, fqdn, peers, peers_total, error} from `netbird status --json`."""
    code, out, err = run([binary, 'status', '--json'], timeout=20)
    if code != 0:
        return {'daemon': False, 'state': 'off', 'error': first_line(err or out)}
    try:
        data = json.loads(out)
    except ValueError:
        return {'daemon': True, 'state': 'error', 'error': first_line(out)}
    raw = str(data.get('daemonStatus') or '')
    mgmt = data.get('management') or {}
    peers = data.get('peers') or {}
    state = NETBIRD_STATES.get(raw, 'on' if mgmt.get('connected') else 'off')
    return {'daemon': True, 'state': state, 'raw': raw[:40], 'ip': str(data.get('netbirdIp') or '')[:64],
            'fqdn': str(data.get('fqdn') or '')[:120], 'peers': int(peers.get('connected') or 0),
            'peers_total': int(peers.get('total') or 0), 'error': mask(str(mgmt.get('error') or ''))[:200]}


def netbird_up_argv(binary, url, key_file=None, sso=False):
    """`netbird up`: the management URL; the setup key by its file (never itself); or single sign-on without a browser."""
    argv = [binary, 'up', '--management-url', url]
    if key_file:
        argv += ['--setup-key-file', str(key_file)]
    elif sso:
        argv += ['--no-browser', '--qr']
    return argv


def netbird_with_key(binary, url, key, run=_run, run_dir=None):
    """Registers and connects with a setup key held only in a 0600 file for the time of the command."""
    if not URL.match(str(url or '')):
        return {'ok': False, 'error': 'url'}
    if not SETUP_KEY.match(str(key or '')):
        return {'ok': False, 'error': 'key'}
    remember_secret(key)
    with TempSecret(key + '\n', 'netbird-key', run_dir) as path:
        code, out, err = run(netbird_up_argv(binary, url, key_file=path), timeout=120)
    if code != 0:
        return {'ok': False, 'error': 'connect', 'detail': first_line(err or out)}
    return {'ok': True}


class SsoLogin:
    """`netbird up --no-browser`: the address to open is read from its output and kept for the QR code on the television;
    the command waits for the login and ends with it (ten minutes at most)."""

    def __init__(self, popen=subprocess.Popen, limit_s=600):
        self.popen, self.limit_s = popen, limit_s
        self.proc = None
        self.url = ''
        self.code = None
        self.lines = []
        self.lock = threading.Lock()
        self.ignore = ''

    def running(self):
        return self.proc is not None and self.code is None

    def start(self, argv, management_url=''):
        if self.running():
            return False
        self.url, self.code, self.lines, self.ignore = '', None, [], management_url
        self.proc = self.popen(argv, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True,
                               start_new_session=True)
        threading.Thread(target=self._read, name='consoledeck-netbird-sso', daemon=True).start()
        timer = threading.Timer(self.limit_s, self._end, args=(self.proc,))   # this login's own process, never a later one
        timer.daemon = True
        timer.start()
        return True

    def _read(self):
        proc = self.proc
        try:
            for line in proc.stdout:
                with self.lock:
                    self.lines = (self.lines + [mask(line.rstrip())])[-20:]
                    if not self.url:
                        for found in SSO_URL.findall(line):
                            found = found.rstrip('.,)')
                            if found.rstrip('/') != self.ignore.rstrip('/') and 'docs.netbird.io' not in found:
                                self.url = found[:600]
                                break
        except (OSError, ValueError):
            pass
        try:
            self.code = proc.wait(timeout=5)
        except Exception:      # noqa: BLE001
            self.code = -1

    def stop(self):
        if self.code is None:
            self._end(self.proc)

    @staticmethod
    def _end(proc):
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
            except OSError:
                pass

    def status(self):
        with self.lock:
            return {'running': self.running(), 'url': self.url, 'code': self.code,
                    'detail': next((l for l in reversed(self.lines) if l.strip()), '')[:200] if self.code not in (None, 0) else ''}


# ---- Pangolin --------------------------------------------------------------------------------------------------------------

def check_pangolin(ident, secret, endpoint):
    if not PANGOLIN_ID.match(str(ident or '')):
        return 'id'
    if not PANGOLIN_SECRET.match(str(secret or '')):
        return 'secret'
    if not URL.match(str(endpoint or '')):
        return 'endpoint'
    return ''


def pangolin_env_text(ident, secret, endpoint):
    """The three values, as systemd's EnvironmentFile reads them (the CLI's own names)."""
    return f'PANGOLIN_CLIENT_ID={ident}\nPANGOLIN_CLIENT_SECRET={secret}\nPANGOLIN_ENDPOINT={endpoint}\n'


def read_pangolin(path):
    """{id, endpoint, has_secret, secret} from our 0600 file ({} when none)."""
    try:
        text = Path(path).read_text()
    except OSError:
        return {}
    values = dict(line.split('=', 1) for line in text.splitlines() if '=' in line)
    return {'id': values.get('PANGOLIN_CLIENT_ID', ''), 'endpoint': values.get('PANGOLIN_ENDPOINT', ''),
            'has_secret': bool(values.get('PANGOLIN_CLIENT_SECRET')), 'secret': values.get('PANGOLIN_CLIENT_SECRET', '')}


def take_over_pangolin(old, new):
    """The identifiers a version before kept in the settings folder (the user's) moved where only root writes: the three
    values, checked, no other line. The old file goes at the next start only: the version before still finds it when this one
    cannot start. True when taken over."""
    if os.path.lexists(new):
        remove(old)
        return False
    was = read_pangolin(old)
    if not was or check_pangolin(was['id'], was['secret'], was['endpoint']):
        return False
    Path(new).parent.mkdir(parents=True, exist_ok=True)
    write_private(new, pangolin_env_text(was['id'], was['secret'], was['endpoint']))
    return True


def save_pangolin(path, ident, secret, endpoint, unit_file=PANGOLIN_UNIT_FILE, etc_env=PANGOLIN_ENV_FILE):
    """Keeps the three values in a 0600 file; an empty secret keeps the one saved. The service we
    wrote (never one of the CLI's own) gets them too."""
    old = read_pangolin(path)
    secret = secret or old.get('secret', '')
    why = check_pangolin(ident, secret, endpoint)
    if why:
        return {'ok': False, 'error': why}
    remember_secret(secret)
    text = pangolin_env_text(ident, secret, endpoint)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    write_private(path, text)
    if _ours(unit_file):
        private_dir(etc_env.parent)
        write_private(etc_env, text)
    return {'ok': True}


def _ours(unit_file):
    try:
        return OUR_MARK in Path(unit_file).read_text()
    except OSError:
        return False


def pangolin_run_argv(binary, env_file):
    """A transient unit running `pangolin up client --attach` with its identifiers from `env_file` (never in arguments)."""
    return [SYSTEMD_RUN, f'--unit={PANGOLIN_TRANSIENT}', '--collect', '--property=User=root',
            f'--property=EnvironmentFile={env_file}', '--description=ConsoleDeck: Pangolin client',
            binary, 'up', 'client', '--attach']


def pangolin_unit_text(binary):
    """The same unit as `pangolin service install client` writes (internal/svcmgr/svcmgr_linux.go), marked as ours."""
    return (f'{OUR_MARK}: the same unit as `pangolin service install client`.\n[Unit]\nDescription=Pangolin Client\n'
            'Wants=network-online.target\nAfter=network-online.target\n\n[Service]\nType=simple\nUser=root\nGroup=root\n'
            f'EnvironmentFile={PANGOLIN_ENV_FILE}\nExecStart={binary} up client --attach\nRestart=always\nRestartSec=2\n'
            'UMask=0077\nPrivateTmp=true\n\n[Install]\nWantedBy=multi-user.target\n')


def pangolin_boot(on, binary, env_file, run=_run, unit_file=PANGOLIN_UNIT_FILE, etc_env=PANGOLIN_ENV_FILE):
    """At boot: the `pangolin-client` service enabled. Without one, ConsoleDeck writes it (with its own 0600 copy of the
    identifiers in /etc/pangolin, where the CLI keeps them too)."""
    if on and not Path(unit_file).exists():
        creds = read_pangolin(env_file)
        if not creds.get('has_secret'):
            return {'ok': False, 'error': 'pangolin_missing'}
        private_dir(Path(etc_env).parent)
        write_private(etc_env, pangolin_env_text(creds['id'], creds['secret'], creds['endpoint']))
        Path(unit_file).write_text(pangolin_unit_text(binary))
        os.chmod(unit_file, 0o644)
        run([SYSTEMCTL, 'daemon-reload'], timeout=30)
    return service_boot(PANGOLIN_SERVICE, on, run)


# ---- installation --------------------------------------------------------------------------------------------------------

def repo_has(package, run=_run):
    """A configured repository offers `package` (`pacman -Si`, the sync databases only)."""
    code, _, _ = run([PACMAN, '-Si', package], timeout=30)
    return code == 0


def machine_arch(machine=None):
    machine = machine or os.uname().machine
    return {'x86_64': 'amd64', 'aarch64': 'arm64', 'armv7l': 'arm32'}.get(machine, '')


def install_steps(kind, engine, exists=os.path.exists, has=repo_has, arch=None):
    """The steps of the upgrade unit for one VPN, as updates.start_steps runs them ({name, argv, env}); [] and a reason
    code when nothing can be installed here. A snapshot first (snapper's root configuration) unless snap-pac takes one
    around pacman already."""
    arch = arch if arch is not None else machine_arch()
    snapshot = []
    if exists(SNAPPER) and exists(SNAPPER_ROOT):
        snapshot = [{'name': 'vpn-snapshot', 'argv': [SNAPPER, '-c', 'root', 'create', '--cleanup-algorithm', 'number',
                                                       '--description', f'ConsoleDeck: before installing {kind}'], 'env': None}]

    def pacman(package):
        before = [] if exists(SNAP_PAC_HOOK) else snapshot
        return before + [{'name': f'vpn-{kind}', 'argv': [PACMAN, '-S', '--needed', '--noconfirm', package], 'env': None}]

    def fetch(what):
        return [{'name': f'vpn-{kind}', 'argv': [PYTHON, '-I', str(FETCH), what, arch], 'env': None}]
    if kind == 'openvpn':
        if engine != 'pacman':
            return [], 'no_pacman'
        return pacman(OPENVPN_PACKAGE), ''
    if kind == 'netbird':
        if not arch:
            return [], 'arch'
        package = next((p for p in NETBIRD_PACKAGES if engine == 'pacman' and has(p)), '')
        steps = pacman(package) if package else snapshot + fetch('netbird')
        return steps + [{'name': 'vpn-netbird-service', 'argv': [PYTHON, '-I', str(FETCH), 'netbird-service', arch], 'env': None}], ''
    if kind == 'pangolin':
        if not arch:
            return [], 'arch'
        return snapshot + fetch('pangolin'), ''
    return [], 'kind'


def aur_notes(exists=os.path.exists, conf=PACMAN_CONF):
    """What the console offers beyond the official repositories, for the details: Chaotic-AUR, an AUR helper."""
    try:
        text = Path(conf).read_text()
    except OSError:
        text = ''
    return {'chaotic': bool(re.search(r'(?m)^\s*\[chaotic-aur\]', text)), 'cachyos': bool(re.search(r'(?m)^\s*\[cachyos', text)),
            'helper': next((os.path.basename(h) for h in AUR_HELPERS if exists(h)), '')}


# ---- during a game -------------------------------------------------------------------------------------------------------

def pause_plan(game, flagged, connected, paused):
    """(to_stop, to_start, paused after): a game begins, the flagged connections that are up go down and are noted; it
    ends, the ones noted come back. `flagged` the keys with « Couper pendant un jeu »; `connected` the keys up now."""
    paused = list(paused or [])
    if game:
        stop = [k for k in flagged if k in connected and k not in paused]
        return stop, [], paused + stop
    return [], paused, []


__all__ = ['ACTIONS', 'INSTALLS', 'SsoLogin', 'TempSecret', 'check_pangolin', 'check_profile', 'delete_source', 'first_line',
           'import_profile', 'install_steps', 'is_wireguard', 'list_files', 'localsend_dir', 'mask', 'netbird_status', 'netbird_up_argv',
           'netbird_with_key', 'nm_boot', 'nm_down', 'nm_profiles', 'nm_up', 'pangolin_boot', 'pangolin_run_argv',
           'pause_plan', 'read_pangolin', 'read_source', 'remember_secret', 'save_inbox', 'save_pangolin', 'source_dirs',
           'split_terse', 'take_over_pangolin', 'unit_info', 'write_private']
