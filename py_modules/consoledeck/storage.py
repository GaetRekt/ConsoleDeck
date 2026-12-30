"""The disks of the console and what Steam keeps on them, read only: nothing here deletes or moves anything.

- Disks: the file systems of real devices in /proc/self/mounts (one line per device: the shortest mount point, so that the
  subvolumes of one btrfs count once), /boot and the EFI partition left out; their size and free room by statvfs.
- Steam: its libraries (steamapps/libraryfolders.vdf in each of Steam's folders of the console's user), the games of each
  one (appmanifest_*.acf: name, folder, SizeOnDisk), the biggest first.
"""
import os
import re
from pathlib import Path

FILESYSTEMS = {'ext2', 'ext3', 'ext4', 'btrfs', 'xfs', 'f2fs', 'vfat', 'exfat', 'ntfs', 'ntfs3', 'fuseblk', 'bcachefs', 'zfs'}
SKIP = ('/boot', '/efi', '/.snapshots', '/var/lib/snapd', '/run/credentials', '/var/lib/docker', '/var/lib/containers')
STEAM_DIRS = ('.local/share/Steam', '.steam/steam', '.steam/root', '.var/app/com.valvesoftware.Steam/data/Steam')
_PATH = re.compile(r'"path"\s+"((?:[^"\\]|\\.)*)"', re.I)
_KEY = re.compile(r'^\s*"([^"]+)"\s+"((?:[^"\\]|\\.)*)"\s*$')


def _unescape_mount(text):
    """/proc/mounts writes a space as \\040, a tab as \\011…"""
    return re.sub(r'\\([0-7]{3})', lambda m: chr(int(m.group(1), 8)), text)


def mounts(path='/proc/self/mounts'):
    """[{device, path, fs}] of the real disks, one per device (its shortest mount point)."""
    try:
        lines = Path(path).read_text(errors='replace').splitlines()
    except OSError:
        return []
    best = {}
    for line in lines:
        parts = line.split()
        if len(parts) < 3:
            continue
        device, where, fs = parts[0], _unescape_mount(parts[1]), parts[2]
        if fs not in FILESYSTEMS or not device.startswith('/dev/'):
            continue
        if any(where == s or where.startswith(s + '/') for s in SKIP):
            continue
        if device not in best or len(where) < len(best[device]['path']):
            best[device] = {'device': device, 'path': where, 'fs': fs}
    return sorted(best.values(), key=lambda m: (m['path'] != '/', m['path']))


def labels(by_label='/dev/disk/by-label'):
    """{device: volume label} from udev's links (a disk named by its label, never by its mount point)."""
    out = {}
    try:
        names = os.listdir(by_label)
    except OSError:
        return out
    for name in names:
        try:
            device = os.path.realpath(os.path.join(by_label, name))
        except OSError:
            continue
        label = re.sub(r'\\x([0-9a-fA-F]{2})', lambda m: chr(int(m.group(1), 16)), name)
        out[device] = ''.join(ch for ch in label if ch.isprintable()).strip()[:40]
    return out


def mount_of(path, mount_list):
    """The mount holding `path` (the longest mount point that leads to it), or None."""
    path = str(path or '')
    best = None
    for m in mount_list or []:
        where = m['path'].rstrip('/') or '/'
        if path == where or where == '/' or path.startswith(where + '/'):
            if best is None or len(where) > len(best['path'].rstrip('/') or '/'):
                best = m
    return best


def usage(path, statvfs=os.statvfs):
    """{total, free, used, free_percent} in bytes for the file system holding `path`; None when unreadable. `free` is what
    a user may still write (f_bavail), as `df` shows."""
    try:
        st = statvfs(path)
    except OSError:
        return None
    total = st.f_blocks * st.f_frsize
    free = st.f_bavail * st.f_frsize
    used = max(0, total - st.f_bfree * st.f_frsize)
    if total <= 0:
        return None
    return {'total': total, 'free': free, 'used': used, 'free_percent': round(100 * free / total, 1),
            'fsid': getattr(st, 'f_fsid', None)}


def disks(mount_list=None, statvfs=os.statvfs, names=None):
    names = labels() if names is None else names
    out = []
    for m in mounts() if mount_list is None else mount_list:
        u = usage(m['path'], statvfs)
        if u:
            out.append({**m, **{k: v for k, v in u.items() if k != 'fsid'}, 'label': names.get(os.path.realpath(m['device']), ''),
                        'root': m['path'] == '/'})
    return out


def steam_roots(home):
    out = []
    for rel in STEAM_DIRS:
        path = Path(home or '/nonexistent') / rel
        try:
            real = os.path.realpath(path)
        except OSError:
            continue
        if os.path.isdir(os.path.join(real, 'steamapps')) and real not in out:
            out.append(real)
    return out


def library_paths(home):
    """Every Steam library of the console's user (its own folder first), each holding a `steamapps`."""
    out = []
    for root in steam_roots(home):
        if root not in out:
            out.append(root)
        for vdf in (Path(root) / 'steamapps' / 'libraryfolders.vdf', Path(root) / 'config' / 'libraryfolders.vdf'):
            try:
                text = vdf.read_text(errors='replace')
            except OSError:
                continue
            for raw in _PATH.findall(text):
                path = os.path.realpath(raw.replace('\\\\', '\\'))
                if os.path.isdir(os.path.join(path, 'steamapps')) and path not in out:
                    out.append(path)
    return out


def parse_acf(text):
    """The first level of an appmanifest (appid, name, installdir, SizeOnDisk, StateFlags…)."""
    out, depth = {}, 0
    for line in (text or '').splitlines():
        s = line.strip()
        if s == '{':
            depth += 1
            continue
        if s == '}':
            depth -= 1
            continue
        if depth == 1:
            m = _KEY.match(line)
            if m:
                out[m.group(1)] = m.group(2).replace('\\"', '"').replace('\\\\', '\\')
    return out


def games(libraries, limit=10):
    """The biggest installed games: [{appid, name, size, library}], `limit` at most."""
    rows = []
    for lib in libraries:
        for acf in sorted(Path(lib, 'steamapps').glob('appmanifest_*.acf')):
            try:
                info = parse_acf(acf.read_text(errors='replace'))
                appid, size = int(info.get('appid') or 0), int(info.get('SizeOnDisk') or 0)
            except (OSError, ValueError):
                continue
            if appid <= 0 or size <= 0:
                continue
            rows.append({'appid': appid, 'name': info.get('name') or info.get('installdir') or str(appid), 'size': size,
                         'library': lib})
    rows.sort(key=lambda r: r['size'], reverse=True)
    return rows[:limit]


BTRFS = Path('/sys/fs/btrfs')
GIB = 1024 ** 3
UNALLOCATED_LOW = 5 * GIB        # under this, Btrfs may answer « disk full » with room left
METADATA_LOW = 1 * GIB           # metadata room left in its chunks, when no new chunk can be made


def _int(path):
    try:
        return int(Path(path).read_text().strip())
    except (OSError, ValueError):
        return None


def btrfs(mount_list=None, root=BTRFS):
    """What statvfs does not show on Btrfs, read without root from /sys/fs/btrfs/<uuid>:
    [{device, path, unallocated, metadata_left, low}] per Btrfs disk. `unallocated`: the device's size less every chunk
    allocated (data, metadata, system); `metadata_left`: metadata's room in its chunks less the global reserve. `low`:
    '' when fine, 'unallocated' under 5 Gio, 'metadata' under 1 Gio of metadata that cannot grow (unallocated below one
    chunk of it)."""
    out = []
    by_dev = {os.path.basename(os.path.realpath(m['device'])): m for m in (mounts() if mount_list is None else mount_list) if m.get('fs') == 'btrfs'}
    try:
        uuids = sorted(p for p in Path(root).iterdir() if (p / 'allocation').is_dir())
    except OSError:
        return out
    for fs in uuids:
        try:
            devices = sorted((fs / 'devices').iterdir())
        except OSError:
            continue
        mount = next((by_dev[d.name] for d in devices if d.name in by_dev), None)
        if mount is None:
            continue
        sizes = [_int(d / 'size') for d in devices]
        if not sizes or any(x is None for x in sizes):
            continue
        size = sum(sizes) * 512
        chunks = [_int(fs / 'allocation' / kind / 'disk_total') for kind in ('data', 'metadata', 'system')]
        if any(x is None for x in chunks):
            continue
        unallocated = max(0, size - sum(chunks))
        meta_total, meta_used = _int(fs / 'allocation' / 'metadata' / 'total_bytes'), _int(fs / 'allocation' / 'metadata' / 'bytes_used')
        reserve = _int(fs / 'allocation' / 'global_rsv_size') or 0
        meta_left = None if meta_total is None or meta_used is None else max(0, meta_total - meta_used - reserve)
        dup = (fs / 'allocation' / 'metadata' / 'dup').exists()
        low = 'unallocated' if unallocated < UNALLOCATED_LOW else ''
        if meta_left is not None and meta_left < METADATA_LOW and unallocated < METADATA_LOW * (2 if dup else 1):
            low = 'metadata'
        out.append({'device': mount['device'], 'path': mount['path'], 'unallocated': unallocated, 'metadata_left': meta_left, 'low': low})
    return out


def snapshot(home, statvfs=os.statvfs, mount_list=None):
    """What the « Stockage » card shows."""
    libs = library_paths(home)
    return {'disks': disks(mount_list, statvfs), 'games': games(libs), 'libraries': libs, 'btrfs': btrfs(mount_list)}


__all__ = ['btrfs', 'disks', 'games', 'labels', 'mount_of', 'library_paths', 'mounts', 'parse_acf', 'snapshot', 'steam_roots', 'usage']
