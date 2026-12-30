"""« Journaux de Steam » on the page Stockage: what Steam's own logs take on the disk, and emptying them when the player
asks — the biggest file on the disk, and the only one Steam never trims itself.

Steam's interface keeps a log of its browser (`config/htmlcache/chrome_debug.log`) that nothing ever trims: on the BC-250
it had grown to 36 GiB, filled by one error repeated in a loop since an older start, on a disk 94 % full. Beside it, its
other logs (`logs/*.txt`) are capped by Steam itself (8 MiB each, one `.previous.txt` copy), a few hundred MiB at most.

What is read: the interface's log and the old copies of the others (`logs/*.previous.txt`), in each Steam folder found,
as real files only (never a link), by their room on the disk (the blocks they hold: on Btrfs a file may take less than its
size). Nothing runs by itself.

What « Vider » does, after the player's answer to a destructive question (storageTidy.tsx): the interface's log is
truncated to nothing (Steam keeps it open and goes on writing in it; its contents are gone, the room comes back at once),
the old copies are removed. The current logs of the others (`console_log.txt`…) are never touched: Steam writes them now.
"""
import os
from pathlib import Path

from . import storage

INTERFACE_LOG = 'config/htmlcache/chrome_debug.log'
LOGS_DIR = 'logs'
OLD_SUFFIX = '.previous.txt'
# a size from which the page says the interface's log is big (the tile in the warning colour)
BIG_BYTES = 2 * 1024 ** 3


def _room(path):
    """The room a real file takes on the disk (its blocks; its size when the blocks are not said), None for a link or
    anything else."""
    try:
        st = os.lstat(path)
    except OSError:
        return None
    if not os.path.isfile(path) or os.path.islink(path):
        return None
    blocks = getattr(st, 'st_blocks', None)
    return min(st.st_size, blocks * 512) if isinstance(blocks, int) else st.st_size


def _roots(home):
    """Each Steam folder once (~/.steam/steam is a link to ~/.local/share/Steam)."""
    seen, out = set(), []
    for root in storage.steam_roots(home):
        real = os.path.realpath(root)
        if real in seen or not os.path.isdir(real):
            continue
        seen.add(real)
        out.append(Path(real))
    return out


def listing(home):
    """{'interface': bytes of the interface's log, 'old': bytes of the old copies, 'total', 'big': bool, 'files': [paths]}."""
    interface = old = 0
    files = []
    for root in _roots(home):
        room = _room(root / INTERFACE_LOG)
        if room is not None:
            interface += room
            files.append(str(root / INTERFACE_LOG))
        try:
            names = sorted(os.listdir(root / LOGS_DIR))
        except OSError:
            names = []
        for name in names:
            if not name.endswith(OLD_SUFFIX):
                continue
            room = _room(root / LOGS_DIR / name)
            if room is not None:
                old += room
                files.append(str(root / LOGS_DIR / name))
    return {'interface': interface, 'old': old, 'total': interface + old, 'big': interface >= BIG_BYTES, 'files': files}


def clear(home, truncate=os.truncate, remove=os.remove):
    """Empties what `listing` finds, each file checked again first (a real file, at its known place): the interface's log
    truncated to nothing, the old copies removed. {'freed': bytes, 'done': [paths], 'failed': [paths]}."""
    before = listing(home)
    freed, done, failed = 0, [], []
    for path in before['files']:
        room = _room(path)
        if room is None:
            continue
        try:
            if path.endswith(INTERFACE_LOG):
                truncate(path, 0)
            elif os.path.basename(os.path.dirname(path)) == LOGS_DIR and path.endswith(OLD_SUFFIX):
                remove(path)
            else:
                continue
        except OSError:
            failed.append(path)
            continue
        freed += room
        done.append(path)
    return {'freed': freed, 'done': done, 'failed': failed}


__all__ = ['BIG_BYTES', 'clear', 'listing']
