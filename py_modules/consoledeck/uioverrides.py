"""Steam's screensavers of the console's own (`~/.steam/root/config/uioverrides/screensavers/`).
The console's (`bc250/index.html`, the guide's page) was put there by a root shell: the folder and the file belonged to root, so
the console's user could neither replace the page nor add another screensaver beside it. ConsoleDeck's backend runs as
root; at its start it gives back to the user what root left there — nothing else:
- only `screensavers` itself and what lies in `screensavers/bc250`;
- only what belongs to root (uid 0); a link is never followed nor changed;
- only inside the user's home, the real path checked (~/.steam/root is a link to ~/.local/share/Steam).

The screensaver reads, next to its page, an optional `settings.json` ({"language": "fr" | "en", "h24": true | false}):
`write_screensaver_settings` keeps it on Steam's language and Steam's 12/24-hour clock, only when the page is there, only
when the words change, as the console's user."""
import json
import os
import re
import pwd
import stat

from . import proc

PLACE = ('.steam', 'root', 'config', 'uioverrides', 'screensavers')
SAVER_DIR = 'bc250'


def _inside(path, home):
    return path == home or path.startswith(home.rstrip(os.sep) + os.sep)


def targets(home):
    """The paths that may be given back, in order (the folder before what it holds); [] when the place is not there or
    leaves the home."""
    if not home:
        return []
    try:
        real_home = os.path.realpath(home)
        base = os.path.realpath(os.path.join(home, *PLACE))
    except (OSError, ValueError):
        return []
    if not _inside(base, real_home) or base == real_home or not os.path.isdir(base):
        return []
    out = [base]
    saver = os.path.join(base, SAVER_DIR)
    try:
        if not stat.S_ISDIR(os.lstat(saver).st_mode):
            return out
    except OSError:
        return out
    out.append(saver)
    for root, dirs, files in os.walk(saver, followlinks=False):
        out += [os.path.join(root, n) for n in sorted(dirs) + sorted(files)]
    return out


def repair(home, uid, gid=None, chown=os.lchown, lstat=os.lstat):
    """Gives to `uid`:`gid` what belongs to root among `targets(home)`. Returns the paths changed."""
    if not uid:
        return []
    if gid is None:
        try:
            gid = pwd.getpwuid(uid).pw_gid
        except (KeyError, TypeError):
            gid = uid
    changed = []
    for path in targets(home):
        try:
            st = lstat(path)
            if st.st_uid != 0 or stat.S_ISLNK(st.st_mode):
                continue
            chown(path, uid, gid)
            changed.append(path)
        except OSError:
            continue
    return changed


SETTINGS = 'settings.json'


HEX = re.compile(r'^#[0-9a-fA-F]{6}$')


def screensaver_settings(language, h24, colours=None):
    """What the screensaver's settings.json holds: 'fr' for French, 'en' for any other language, the clock's form, and the
    console's colours at home when given (`accent`, `ink`: the palette chosen in Apparence, src/lookSync.ts)."""
    lang = 'fr' if str(language or '').lower().startswith('fr') else 'en'
    out = {'language': lang, 'h24': bool(h24)}
    for key in ('accent', 'ink'):
        value = (colours or {}).get(key) if isinstance(colours, dict) else None
        if isinstance(value, str) and HEX.match(value.strip()):
            out[key] = value.strip().lower()
    return out


def write_screensaver_settings(home, uid, language, h24, gid=None, colours=None):
    """Writes the screensaver's settings.json when its page is installed and what it says differs. Returns 'written', 'same' or
    'absent' (no page: nothing is created). Never follows a link out of the folder."""
    base = targets(home)
    if len(base) < 2:
        return 'absent'
    saver = base[1]
    page = os.path.join(saver, 'index.html')
    path = os.path.join(saver, SETTINGS)
    if not os.path.isfile(page) or os.path.islink(path):
        return 'absent'
    wanted = screensaver_settings(language, h24, colours)
    try:
        with open(path, encoding='utf-8') as f:
            if json.load(f) == wanted:
                return 'same'
    except (OSError, ValueError):
        pass
    proc.write_whole(path, json.dumps(wanted) + '\n', owner=(uid, gid if gid is not None else uid) if uid else None)
    return 'written'
