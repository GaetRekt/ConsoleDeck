"""« Contrôle de santé » of the library: the non-Steam shortcuts whose program no longer exists
(460 of 544 on a BC-250 pointed to a launcher removed with its plugin), read only here.

Steam's list of shortcuts is read here from its own file, shortcuts.vdf (binary VDF: id, name, program), read only —
Steam's interface offers no call that lists them with their program. Only an absolute path that does not exist counts
(a quoted path, as Steam writes it, is unquoted). A command looked up in PATH (« flatpak », « heroic »), a steam://
address or an empty program is never counted: nothing can be said of it. A program on a removable disk (under
/run/media, /media or /mnt) whose disk is not mounted now is never counted either: it is said apart, « disque non
branché » (`unplugged`) — the game comes back with its disk (one such shortcut was offered for removal on
a BC-250). Removing goes through Steam (the frontend:
RemoveShortcut, its pictures cleared first), after a copy of every shortcuts.vdf of the console's user made here
(`backup`), dated, in ConsoleDeck's settings folder — the way back.
"""
import os
import re
import struct
import time
from pathlib import Path

from . import proc

MAX_ROWS = 5000
MAX_FILE = 32 * 1024 * 1024


def parse_shortcuts(data):
    """[{appid, name, exe}] of a binary shortcuts.vdf (0x00 a map, 0x01 a string, 0x02 an int32, 0x08 the end of a map);
    [] when it does not read as one. The id is Steam's unsigned one (the int32 stored, & 0xFFFFFFFF)."""
    pos, n = 0, len(data or b'')
    rows = []

    def cstr():
        nonlocal pos
        end = data.index(b'\x00', pos)
        text = data[pos:end].decode('utf-8', 'replace')
        pos = end + 1
        return text

    def read_map(depth):
        nonlocal pos
        out = {}
        while pos < n:
            kind = data[pos]
            pos += 1
            if kind == 0x08:
                return out
            key = cstr()
            if kind == 0x00:
                out[key] = read_map(depth + 1) if depth < 8 else {}
            elif kind == 0x01:
                out[key] = cstr()
            elif kind == 0x02:
                out[key] = struct.unpack_from('<i', data, pos)[0]
                pos += 4
            elif kind == 0x07:
                pos += 8
            else:
                raise ValueError(f'type {kind}')
        return out

    try:
        root = read_map(0)
    except (ValueError, IndexError, struct.error):
        return []
    table = next((v for k, v in root.items() if k.lower() == 'shortcuts' and isinstance(v, dict)), {})
    for entry in table.values():
        if not isinstance(entry, dict):
            continue
        low = {k.lower(): v for k, v in entry.items()}
        appid = low.get('appid')
        if not isinstance(appid, int):
            continue
        rows.append({'appid': appid & 0xFFFFFFFF, 'name': str(low.get('appname') or '')[:200], 'exe': str(low.get('exe') or '')[:1000],
                     'launch': str(low.get('launchoptions') or '')[:1000]})
    return rows


def read_shortcuts(home):
    """Every shortcut of every account of the console's user ([] when none can be read)."""
    rows = []
    for f in shortcut_files(home):
        try:
            if f.stat().st_size > MAX_FILE:
                continue
            rows += parse_shortcuts(f.read_bytes())
        except OSError:
            continue
    return rows[:MAX_ROWS]


def program_of(exe):
    """The program of a shortcut as Steam stores it (« "/path/to/app" »): the path, unquoted; '' when it is none."""
    text = str(exe or '').strip()
    if len(text) >= 2 and text[0] == text[-1] == '"':
        text = text[1:-1]
    return text.strip()


REMOVABLE_ROOTS = ('/run/media/', '/media/', '/mnt/')


def on_unplugged_disk(path, ismount=os.path.ismount):
    """Whether `path` lies on a removable disk's place (/run/media/<user>/<label>/…, /media/…, /mnt/…) where no disk is
    mounted now: no folder between that root and the path is a mount point."""
    root = next((r for r in REMOVABLE_ROOTS if path.startswith(r)), '')
    if not root:
        return False
    parts = [x for x in path[len(root):].split('/') if x]
    for depth in range(1, len(parts)):            # the program itself is a file, never a mount point
        if ismount(root + '/'.join(parts[:depth])):
            return False
    return True


def sort_gone(rows, exists=os.path.exists, ismount=os.path.ismount):
    """(missing, unplugged): the ids among `rows` ([{appid, exe}]) whose program is an absolute path that does not exist,
    split between the ones that are truly gone and the ones on a removable disk not mounted now."""
    gone, unplugged = [], []
    for row in (rows or [])[:MAX_ROWS]:
        if not isinstance(row, dict):
            continue
        try:
            appid = int(row.get('appid'))
        except (TypeError, ValueError):
            continue
        path = program_of(row.get('exe'))
        if path.startswith('/') and not exists(path):
            (unplugged if on_unplugged_disk(path, ismount) else gone).append(appid)
    return gone, unplugged


def missing(rows, exists=os.path.exists, ismount=os.path.ismount):
    """The ids among `rows` whose program is gone — never one on a disk that is not plugged in (`unplugged`)."""
    return sort_gone(rows, exists, ismount)[0]


def unplugged(rows, exists=os.path.exists, ismount=os.path.ismount):
    """The ids among `rows` whose program is on a removable disk not mounted now: kept, and said apart."""
    return sort_gone(rows, exists, ismount)[1]


# ---- what the library hides — never removes ------------------------------------------------------
#  a shortcut is HIDDEN (Steam's « Masqué », undone in one press), never removed without
# their word. Looked for: a shortcut whose program is gone; one named after its program (« Launcher.exe ») whose program is
# not there now (gone or on a disk not plugged in); the second copy of a game (« 007 First Light » twice, « Mario Kart 8
# Deluxe » and « Mario Kart 8 Deluxe (Switch) »), the one a plugin launches being kept; a tool shown as a game (EmuDeck,
# Heroic, a plugin's own runner).

PLUGIN_LAUNCHERS = ('/homebrew/plugins/', 'catalog-gd-', 'romdeck-launcher', 'community-')
TOOLS = (('emudeck', 'EmuDeck'), ('heroic', 'Heroic Games Launcher'))
PLATFORM_SUFFIX = re.compile(r'\s*\((?:switch|wii u|wii|gamecube|ps[1-5]|psp|ps vita|3ds|ds|n64|snes|nes|gba|gb|pc)\)\s*$', re.I)


def norm_name(name):
    """A game's name as two copies share it: small letters, no ™ ® ©, no « (Switch) »-like platform at the end, the
    lookalike letters of another alphabet kept as they are (they make another name), spaces and punctuation squeezed."""
    text = PLATFORM_SUFFIX.sub('', str(name or '')).lower()
    text = re.sub(r'[™®©]', '', text)
    return re.sub(r'[\s:–—\-_.,!?\'’]+', ' ', text).strip()


def _plugin_launched(row):
    both = f"{program_of(row.get('exe'))} {row.get('launch') or ''}"
    return any(mark in both for mark in PLUGIN_LAUNCHERS)


def _tool(row):
    program = program_of(row.get('exe'))
    base = os.path.basename(program).lower()
    if '/homebrew/plugins/' in str(row.get('launch') or '') and base.startswith('python'):
        return True                                   # a plugin's own runner (SplitDeck), started by its plugin
    return any(base.startswith(key) for key, _ in TOOLS)


# the user's favourites stay in sight whatever the check finds. EmulationStation-DE
# and VacuumTube are tools, but tiles the user chose: never hidden, for any reason (tool, gone, named after a program, twice).
FAVOURITES = ('esde', 'emulationstation', 'vacuumtube', 'startvacuumtube')


def favourite(row):
    """Whether a shortcut is one of the user's favourites (FAVOURITES), by its program or by its name."""
    squeeze = lambda text: re.sub(r'[^0-9a-z]+', '', str(text or '').lower())   # noqa: E731
    base = squeeze(os.path.basename(program_of(row.get('exe'))))
    name = squeeze(row.get('name'))
    return any(base.startswith(k) for k in FAVOURITES) or name == 'esde' or any(name.startswith(k) for k in FAVOURITES[1:])


def review(rows, exists=os.path.exists, ismount=os.path.ismount, hidden=()):
    """[{appid, name, why}] of the shortcuts to hide — `why`: 'gone', 'exe-name', 'duplicate' (with `of`, the id kept),
    'tool' — leaving out the ids already `hidden`. A program on a disk not plugged in is kept, unless the shortcut is only
    named after it. One reason per shortcut, in that order."""
    hidden = {int(x) for x in hidden or ()}
    rows = [r for r in (rows or [])[:MAX_ROWS] if isinstance(r, dict) and isinstance(r.get('appid'), int) and not favourite(r)]
    out, taken = [], set()

    def take(row, why, **more):
        if row['appid'] in taken or row['appid'] in hidden:
            return
        taken.add(row['appid'])
        out.append({'appid': row['appid'], 'name': row.get('name', ''), 'why': why, **more})
    alive = {}
    for row in rows:
        path = program_of(row.get('exe'))
        absent = path.startswith('/') and not exists(path)
        away = absent and on_unplugged_disk(path, ismount)
        alive[row['appid']] = not absent
        named = str(row.get('name') or '').strip().lower()
        if named.endswith('.exe') and absent:
            take(row, 'exe-name')
        elif absent and not away:
            take(row, 'gone')
    for row in rows:
        if row['appid'] not in taken and _tool(row):
            take(row, 'tool')
    groups = {}
    for row in rows:
        if row['appid'] in taken or row['appid'] in hidden:
            continue
        key = norm_name(row.get('name'))
        if key:
            groups.setdefault(key, []).append(row)
    for same in groups.values():
        if len(same) < 2:
            continue
        keep = sorted(same, key=lambda r: (not _plugin_launched(r), not alive.get(r['appid'], True)))[0]
        for row in same:
            if row is not keep:
                take(row, 'duplicate', of=keep['appid'])
    return out


def shortcut_files(home):
    """Every shortcuts.vdf of the console's user (one per Steam account that signed in)."""
    out = []
    for rel in ('.local/share/Steam/userdata', '.steam/steam/userdata'):
        root = Path(home or '/nonexistent') / rel
        try:
            for account in sorted(root.iterdir()):
                f = account / 'config' / 'shortcuts.vdf'
                if f.is_file() and str(f.resolve()) not in [str(x.resolve()) for x in out]:
                    out.append(f)
        except OSError:
            continue
    return out


def backup(home, into, now=None):
    """Copies of every shortcuts.vdf into `into` (« shortcuts-<account>-<date>.vdf »); [paths written]."""
    stamp = time.strftime('%Y%m%d-%H%M%S', time.localtime(time.time() if now is None else now))
    written = []
    Path(into).mkdir(parents=True, exist_ok=True)
    if Path(into).is_symlink():
        raise OSError(f'{Path(into).name} is a link')
    for f in shortcut_files(home):
        target = Path(into) / f'shortcuts-{f.parent.parent.name}-{stamp}.vdf'
        with open(f, 'rb') as src:         # the copy has the rights, the owner and the date of what was read, whatever it is
            st = os.fstat(src.fileno())
            proc.write_whole(target, src.read(), mode=st.st_mode & 0o777, owner=(st.st_uid, st.st_gid), times=(st.st_atime_ns, st.st_mtime_ns))
        written.append(str(target))
    return written


__all__ = ['FAVOURITES', 'PLUGIN_LAUNCHERS', 'TOOLS', 'backup', 'favourite', 'norm_name', 'review', 'missing', 'on_unplugged_disk', 'parse_shortcuts', 'program_of', 'read_shortcuts', 'shortcut_files', 'sort_gone',
           'unplugged']
