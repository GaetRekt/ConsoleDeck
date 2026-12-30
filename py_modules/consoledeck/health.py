"""The health of the console: what can be read without any risk, files only, nothing written.

- the time since boot (/proc/uptime) and the load (/proc/loadavg, against the number of processors);
- the temperatures of the processor and the graphics chip from hwmon (/sys/class/hwmon/*/temp*_input), read only;
- the free room on each disk holding Steam games (statvfs, through storage.py).

The panel reads it every 60 s while it is shown. The alerts are looked at every 5 minutes (setting `health_alerts`, on):
a disk of games under 10 % free and 60 GiB (said again under 5 % and 30 GiB, under 2 % and 10 GiB, or after 24 h;
under 10 GiB whatever its share), a temperature over `health_temp_limit`
(90 °C by default, once an hour at most). What was said is kept on disk (main.py), across reloads.

the memory of the plugins themselves. On Decky 4's
loader grew to 13.2 GiB (14.9 GiB of swap) and the whole console ran out of memory. A drop-in now caps plugin_loader.service
(MemoryHigh, MemoryMax); ConsoleDeck, one of its processes, reads its own cgroup and says when the plugins' OWN memory —
anonymous pages and what of them went to swap, never the file cache the kernel takes back by itself — passes LOADER_ALERT
(4 GiB, or two thirds of MemoryHigh when that is lower): once, again after LOADER_REPEAT_S while it stays high, forgotten
once it is back under three quarters of the threshold.

What of that memory went to swap is followed over a day (`swap_follow`, a reading every SWAP_EVERY_S kept SWAP_KEEP_S): how
much is in swap, how much it grew, and how many pages were read back from it (`pswpin`: a steady rise means the plugins
wait on the disk). The Système page and the log say it; nothing is said as a notification.
"""
import os
from pathlib import Path

from . import proc, storage

HWMON = Path('/sys/class/hwmon')
CPU_SENSORS = ('k10temp', 'zenpower', 'coretemp', 'cpu_thermal', 'acpitz')
GPU_SENSORS = ('amdgpu', 'radeon', 'nouveau', 'i915', 'xe')
CPU_LABELS = ('tctl', 'tdie', 'package id 0', 'cpu')
DISK_LOW_PERCENT = 10
DISK_STEPS = (10, 5, 2)
ALERT_EVERY_S = 3600
DISK_REPEAT_S = 24 * 3600
GIB = 1024 ** 3
# A share alone said « presque plein » every day with 257 Go free (6 % of 4 To): a big disk is never short at 6 %. A disk is said
# only once it is also short of room in GiB: the steps of 10, 5, 2 % count only under DISK_LOW_BYTES[0] free, the steps of
# room (60, 30, 10 GiB) at most as many as the share's; under the last one (10 GiB) it is said whatever its share.
DISK_LOW_BYTES = (60 * GIB, 30 * GIB, 10 * GIB)
LOADER_ALERT = 4 * GIB
LOADER_REPEAT_S = 6 * 3600
CGROUP_ROOT = Path('/sys/fs/cgroup')


def uptime(path='/proc/uptime'):
    try:
        return int(float(Path(path).read_text().split()[0]))
    except (OSError, ValueError, IndexError):
        return None


def load(path='/proc/loadavg', cpus=None):
    try:
        one, five, fifteen = (float(x) for x in Path(path).read_text().split()[:3])
    except (OSError, ValueError):
        return None
    cpus = cpus or os.cpu_count() or 1
    return {'one': one, 'five': five, 'fifteen': fifteen, 'cpus': cpus, 'percent': round(100 * one / cpus)}


_read = proc.read_text


def _sensor(directory):
    """{label: °C} of one hwmon device."""
    out = {}
    for item in sorted(Path(directory).glob('temp*_input')):
        raw = _read(item)
        try:
            value = int(raw) / 1000
        except ValueError:
            continue
        if not -40 < value < 150:
            continue
        name = _read(item.with_name(item.name.replace('_input', '_label'))).lower() or item.name[:-6]
        out[name] = round(value, 1)
    return out


def temperatures(root=HWMON):
    """{'cpu', 'gpu', 'gpu_hotspot'}: °C or None. The processor from k10temp (Tctl) or its likes, the graphics chip from
    amdgpu (edge; junction as its hottest point)."""
    found = {}
    try:
        devices = sorted(Path(root).iterdir())
    except OSError:
        devices = []
    for dev in devices:
        name = _read(dev / 'name')
        if name and name not in found:
            temps = _sensor(dev)
            if temps:
                found[name] = temps
    cpu = gpu = hot = None
    for name in CPU_SENSORS:
        temps = found.get(name)
        if temps:
            cpu = next((temps[k] for k in CPU_LABELS if k in temps), max(temps.values()))
            break
    for name in GPU_SENSORS:
        temps = found.get(name)
        if temps:
            gpu = temps.get('edge', next(iter(temps.values())))
            hot = temps.get('junction')
            break
    return {'cpu': cpu, 'gpu': gpu, 'gpu_hotspot': hot}


def game_disks(home, statvfs=os.statvfs, mount_list=None, names=None):
    """[{path, total, free, free_percent, label, root}] for each file system holding a Steam library (once per file
    system); `label`: its volume's, `root`: the system's own disk."""
    out, seen = [], set()
    mount_list = storage.mounts() if mount_list is None else mount_list
    names = storage.labels() if names is None else names
    for lib in storage.library_paths(home):
        u = storage.usage(lib, statvfs)
        if not u:
            continue
        key = u.get('fsid') or lib
        if key in seen:
            continue
        seen.add(key)
        m = storage.mount_of(lib, mount_list) or {}
        out.append({'path': lib, **{k: v for k, v in u.items() if k != 'fsid'},
                    'label': names.get(os.path.realpath(m['device']), '') if m.get('device') else '', 'root': m.get('path') == '/'})
    return out


def own_cgroup(path='/proc/self/cgroup', root=CGROUP_ROOT):
    """The folder of this process's cgroup (v2: the line « 0::/system.slice/plugin_loader.service »), or None."""
    for line in _read(path).splitlines():
        if line.startswith('0::/'):
            return Path(root) / line[4:].strip().lstrip('/')
    return None


def _number(text):
    """A cgroup value: an int, None for « max » or nothing."""
    try:
        return int(str(text).strip())
    except (TypeError, ValueError):
        return None


def loader_memory(cgroup=None):
    """The memory of the plugins (the cgroup of plugin_loader.service, this backend's own): {'own': anonymous pages + swap,
    'anon', 'swap', 'file' (the cache, said apart), 'high', 'max' (None: no limit)}; None when it cannot be read."""
    folder = Path(cgroup) if cgroup else own_cgroup()
    if not folder:
        return None
    stat = {}
    for line in _read(folder / 'memory.stat').splitlines():
        parts = line.split()
        if len(parts) == 2:
            stat[parts[0]] = _number(parts[1])
    anon = stat.get('anon')
    if anon is None:
        return None
    swap = _number(_read(folder / 'memory.swap.current')) or 0
    return {'own': anon + swap, 'anon': anon, 'swap': swap, 'file': stat.get('file') or 0, 'pswpin': stat.get('pswpin') or 0,
            'high': _number(_read(folder / 'memory.high')), 'max': _number(_read(folder / 'memory.max'))}


SWAP_EVERY_S = 1800
SWAP_KEEP_S = 24 * 3600


def swap_follow(samples, mem, now):
    """The readings of the plugins' swap, a new one when the last is SWAP_EVERY_S old: [[time, swap, anon, pswpin]], the
    last SWAP_KEEP_S. A new start of Decky (its counters back under the last reading) begins a new series."""
    rows = [r for r in (samples if isinstance(samples, list) else [])
            if isinstance(r, list) and len(r) == 4 and all(isinstance(x, (int, float)) for x in r) and now - SWAP_KEEP_S <= r[0] <= now]
    if not isinstance(mem, dict) or not isinstance(mem.get('swap'), int):
        return rows
    row = [int(now), int(mem['swap']), int(mem.get('anon') or 0), int(mem.get('pswpin') or 0)]
    if rows and row[3] < rows[-1][3]:
        rows = []
    if not rows or now - rows[-1][0] >= SWAP_EVERY_S:
        rows.append(row)
    return rows


def swap_trend(samples):
    """What the readings say: {'swap', 'grew' (bytes since the first reading kept), 'swapins' (pages read back since then),
    'hours' (the time they span)}; None without two readings."""
    rows = samples if isinstance(samples, list) else []
    if len(rows) < 2:
        return None
    first, last = rows[0], rows[-1]
    return {'swap': last[1], 'grew': last[1] - first[1], 'swapins': max(0, last[3] - first[3]),
            'hours': round((last[0] - first[0]) / 3600, 1)}


def loader_threshold(mem):
    """When the plugins' own memory is said: LOADER_ALERT, or two thirds of MemoryHigh when that is lower."""
    high = (mem or {}).get('high')
    return min(LOADER_ALERT, int(high * 2 / 3)) if isinstance(high, int) and high > 0 else LOADER_ALERT


def snapshot(home, root=HWMON, statvfs=os.statvfs):
    return {'uptime': uptime(), 'load': load(), 'temps': temperatures(root), 'disks': game_disks(home, statvfs),
            'btrfs': storage.btrfs(), 'loader': loader_memory()}


def whole_percent(value):
    """A free percentage as the console writes it: its whole part (6.9 % reads « 6 % »); None when unknown."""
    try:
        return max(0, int(float(value)))
    except (TypeError, ValueError):
        return None


def disk_level(free_percent, free=None):
    """How low a disk is: 0 when it is fine, then 1, 2, 3. By its share (under 10, 5, 2 % free) and by its room in bytes
    (`free`; under 60, 30, 10 GiB): the lower of the two, so that a big disk with room left is not said; under 10 GiB, the
    higher. `free` unknown: the share alone, as before."""
    share = sum(1 for step in DISK_STEPS if free_percent < step)
    try:
        room = int(free)
    except (TypeError, ValueError):
        return share
    by_room = sum(1 for step in DISK_LOW_BYTES if room < step)
    if room < DISK_LOW_BYTES[-1]:
        return max(share, by_room)
    return min(share, by_room)


BTRFS_RANK = {'unallocated': 1, 'metadata': 2}     # metadata full is the worse: said again at once


def _stamp(value):
    """A remembered alert: {'at', ...}; a bare time of the former form reads as one."""
    if isinstance(value, dict):
        try:
            return {**value, 'at': float(value.get('at') or 0)}
        except (TypeError, ValueError):
            return {'at': 0.0}
    try:
        return {'at': float(value)}
    except (TypeError, ValueError):
        return {'at': 0.0}


def alerts(snap, limit, sent, now, every=ALERT_EVERY_S, disk_every=DISK_REPEAT_S):
    """(alerts to say, `sent` brought up to date). An alert: {'kind': 'disk', path, free_percent, free} or {'kind': 'temp',
    part: 'cpu' | 'gpu', value, limit}.

   `sent` is kept on disk by main.py (health.json), so a reload of the plugin does not say it again. A disk
    is said once per step it goes under (10 %, then 5 %, then 2 % free) and again after `disk_every` (24 h) at most; it is
    forgotten once it is back above 10 %, and said at once when it comes down again. A temperature: once per `every`."""
    sent = {k: _stamp(v) for k, v in (sent or {}).items() if isinstance(k, str)}
    out, disks = [], set()
    for disk in (snap or {}).get('disks') or []:
        p = disk.get('free_percent')
        if p is None or not disk.get('path'):
            continue
        key = 'disk:' + disk['path']
        disks.add(key)
        level = disk_level(p, disk.get('free'))
        if not level:
            sent.pop(key, None)
            continue
        was = sent.get(key)
        alert = {'kind': 'disk', 'path': disk['path'], 'free_percent': p, 'free': disk.get('free'), 'level': level,
                 'label': disk.get('label') or '', 'root': bool(disk.get('root')), 'count': len((snap or {}).get('disks') or [])}
        if was and level <= int(was.get('level') or 1) and now - was['at'] < disk_every:      # the former form: said under 10 %
            if was.get('shown') != whole_percent(p):
                # not said again, but the line already in the history gets today's figure: the same whole percentage
                # as Stockage's badge, which reads the disk live (`shown`: the figure its line says; absent from a line
                # written before, whose figure was rounded up)
                out.append({**alert, 'restate': True})
                sent[key] = {**was, 'free_percent': float(p), 'shown': whole_percent(p)}
            continue
        out.append(alert)
        sent[key] = {'at': now, 'level': level, 'free_percent': float(p), 'shown': whole_percent(p)}
    # a Btrfs disk short of unallocated room (or of metadata that cannot grow) is said once a day
    # at most, and forgotten once it is fine again.
    for fs in (snap or {}).get('btrfs') or []:
        key = 'btrfs:' + str(fs.get('path') or '')
        if not fs.get('low'):
            sent.pop(key, None)
            continue
        was = sent.get(key)
        worse = BTRFS_RANK.get(fs['low'], 1) > BTRFS_RANK.get(str((was or {}).get('low') or ''), 0)
        if was and not worse and now - was['at'] < disk_every:
            continue
        out.append({'kind': 'btrfs', 'path': fs.get('path'), 'low': fs['low'], 'unallocated': fs.get('unallocated'),
                    'metadata_left': fs.get('metadata_left')})
        sent[key] = {'at': now, 'low': fs['low']}
    # the plugins' own memory over the threshold
    mem = (snap or {}).get('loader')
    if isinstance(mem, dict) and isinstance(mem.get('own'), int):
        limit_bytes = loader_threshold(mem)
        if mem['own'] < limit_bytes * 3 // 4:
            sent.pop('loader-memory', None)
        elif mem['own'] > limit_bytes:
            was = sent.get('loader-memory')
            if not was or now - was['at'] >= LOADER_REPEAT_S:
                out.append({'kind': 'loader-memory', 'own': mem['own'], 'limit': limit_bytes, 'max': mem.get('max')})
                sent['loader-memory'] = {'at': now}
    temps = (snap or {}).get('temps') or {}
    for part in ('cpu', 'gpu'):
        key = 'temp:' + part
        if key in sent and now - sent[key]['at'] >= every:
            sent.pop(key)
        value = temps.get(part)          # the chip's edge, not its hotspot: that one runs 10 to 20 °C higher by design
        if value is not None and value > limit and key not in sent:
            out.append({'kind': 'temp', 'part': part, 'value': value, 'limit': limit})
            sent[key] = {'at': now}
    return out, sent


__all__ = ['alerts', 'disk_level', 'game_disks', 'load', 'loader_memory', 'loader_threshold', 'own_cgroup', 'snapshot', 'swap_follow',
           'swap_trend', 'temperatures', 'uptime']
