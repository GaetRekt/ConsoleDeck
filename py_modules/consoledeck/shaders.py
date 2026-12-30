"""« Caches des jeux absents »: Steam's shader caches (steamapps/shadercache/<appid>) of games no
longer installed — 34 Go on a BC-250, of which some belong to games uninstalled long ago. Steam never removes them.

What counts as « absent », checked twice (when listed, and again just before anything is removed):
  - a Steam game: its id is in no appmanifest of any library AND in no library's list of apps (libraryfolders.vdf keeps
    the apps of a disk that is not plugged in: those caches are kept);
  - a non-Steam game (an id of 2^31 and over, a shortcut): only when the frontend gave Steam's own list of shortcuts, and
    the id is not in it. Without that list, no shortcut's cache is ever listed.
  - Steam's tools (Proton, runtimes) are installed apps like the others: their caches are never listed while installed;
  - a few ids serve other games than their own (SHARED_IDS): Spacewar (480) is the id that games launched through
    Steamworks' test app run under — its cache (1.29 GiB on a BC-250, used) belongs to them, never
    to a game gone.
Only folders whose name is a number, directly under a library's shadercache, real folders (not links). Removal is asked
by the player from the page Stockage (a destructive question first); nothing here runs by itself.
"""
import os
import re
import shutil
from pathlib import Path

from . import storage

SHORTCUT_MIN = 2 ** 31
SHARED_IDS = frozenset({480})   # Spacewar: the id other games run under, never a game gone
_APPS = re.compile(r'"apps"\s*\{([^{}]*)\}', re.S)
_ID = re.compile(r'"(\d+)"\s+"\d+"')
MEASURE_MAX_FILES = 400_000


def installed_ids(libraries):
    """Every app id a library holds or lists (appmanifest_*.acf, and libraryfolders.vdf's « apps » of every disk)."""
    ids = set()
    roots = set()
    for lib in libraries:
        steamapps = Path(lib, 'steamapps')
        roots.add(str(Path(lib).resolve()))
        try:
            for acf in steamapps.glob('appmanifest_*.acf'):
                m = re.match(r'appmanifest_(\d+)\.acf$', acf.name)
                if m:
                    ids.add(int(m.group(1)))
        except OSError:
            continue
        for vdf in (steamapps / 'libraryfolders.vdf', Path(lib, 'config', 'libraryfolders.vdf')):
            try:
                text = vdf.read_text(errors='replace')
            except OSError:
                continue
            for block in _APPS.findall(text):
                ids.update(int(x) for x in _ID.findall(block))
    return ids


def measure(folder, limit=MEASURE_MAX_FILES):
    """Bytes in a folder (files only, links not followed), `limit` files at most."""
    total, seen = 0, 0
    for root, dirs, files in os.walk(folder, followlinks=False):
        for name in files:
            seen += 1
            if seen > limit:
                return total
            try:
                st = os.lstat(os.path.join(root, name))
            except OSError:
                continue
            if not os.path.islink(os.path.join(root, name)):
                total += st.st_blocks * 512 if getattr(st, 'st_blocks', None) else st.st_size
    return total


def absent(libraries, shortcuts=None):
    """[{appid, path, library}] of the caches of games not installed. `shortcuts`: Steam's shortcut ids, or None."""
    keep = installed_ids(libraries)
    known_shortcuts = None if shortcuts is None else {int(x) & 0xFFFFFFFF for x in shortcuts if str(x).lstrip('-').isdigit()}
    out = []
    for lib in libraries:
        cache = Path(lib, 'steamapps', 'shadercache')
        try:
            entries = sorted(cache.iterdir())
        except OSError:
            continue
        for entry in entries:
            if not entry.name.isdigit() or entry.is_symlink() or not entry.is_dir():
                continue
            appid = int(entry.name)
            if appid <= 0 or appid in keep or appid in SHARED_IDS:
                continue
            if appid >= SHORTCUT_MIN and (known_shortcuts is None or appid in known_shortcuts):
                continue
            out.append({'appid': appid, 'path': str(entry), 'library': lib})
    return out


def listing(home, shortcuts=None, measure_=measure):
    libs = storage.library_paths(home)
    rows = absent(libs, shortcuts)
    for row in rows:
        row['size'] = measure_(row['path'])
    rows.sort(key=lambda r: r['size'], reverse=True)
    return {'caches': rows, 'total': sum(r['size'] for r in rows), 'shortcuts_known': shortcuts is not None}


def remove(home, appids, shortcuts=None, rmtree=shutil.rmtree):
    """Removes the caches of `appids` that are still absent now (checked again); returns {removed: [ids], freed}."""
    wanted = {int(a) for a in appids or [] if str(a).isdigit()}
    removed, freed = [], 0
    for row in absent(storage.library_paths(home), shortcuts):
        if row['appid'] not in wanted:
            continue
        size = measure(row['path'])
        try:
            rmtree(row['path'])
        except OSError:
            continue
        removed.append(row['appid'])
        freed += size
    return {'removed': sorted(set(removed)), 'freed': freed}


__all__ = ['SHARED_IDS', 'absent', 'installed_ids', 'listing', 'measure', 'remove']
