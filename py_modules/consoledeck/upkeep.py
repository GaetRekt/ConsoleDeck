"""The upkeep of the system, done as a console does it: at rest, never during a game (the user's
answers: « fais le mieux » for Btrfs, « ok si tu veux » for snapper and Limine's delay).

- Btrfs. A data chunk little used still holds its whole gigabyte: Btrfs makes new chunks (of data or of metadata) only
  from the « unallocated » room, and under a few gigabytes of it the disk may answer « full » with room left. A balance of
  the chunks little used (`btrfs balance start -dusage=N`, N = 5, 10, 20, then 30 at most) packs them and gives their room
  back. It runs as root (the backend), by itself at rest when a disk falls under 5 Gio unallocated or its metadata cannot
  grow, or when « Entretenir le disque maintenant » is pressed. A game that starts, a download, an install, the package
  manager stop it (`btrfs balance cancel`): what was moved stays moved, nothing is lost.
- Snapper. `snapshot_limit` 10: NUMBER_LIMIT=10 and NUMBER_LIMIT_IMPORTANT=5 in the configuration `root`, set through
  `snapper set-config` (snapperd reads it again at once) after a copy of the file; the former values are kept and given
  back when the setting returns to « Réglage du système ». ConsoleDeck never deletes a snapshot itself: snapper's own
  cleanup (`snapper cleanup number`) removes the extra ones, started here at rest only.
- Limine. `boot_menu_seconds`: the `timeout:` of limine.conf, after a copy of the file, under the lock the Limine tools
  take (/run/lock/boot-partition.lock); the former value is kept and given back on « Réglage d'origine ». Nothing else
  of the boot is touched. The entries of snapshots are read back: each kernel and initramfs they point to must exist.
"""
import asyncio
import fcntl
import json
import os
import re
import shutil
import time
from pathlib import Path

from . import proc

GIB = 1024 ** 3
STEPS = (5, 10, 20, 30)          # -dusage: the chunks used under N % are packed, the emptiest first
GOAL = 10 * GIB                  # an upkeep by itself stops once this much is unallocated (twice the alert's threshold)
AUTO_GAP = 24 * 3600             # by itself once a day at most after a run that ended…
STOP_GAP = 3600                  # …an hour after one that was stopped (a game, a download)
POLL = 5                         # seconds between two looks while a balance runs
STEAM_POLL = 30                  # Steam's downloads are asked less often (through the frontend)
STEP_LIMIT = 3 * 3600            # one step never runs longer than this: cancelled, as for a game
BTRFS = '/usr/bin/btrfs'
SNAPPER = '/usr/bin/snapper'
SNAPPER_CONFIG = 'root'
SNAPPER_CONF = Path('/etc/snapper/configs/root')
SNAPSHOT_LIMITS = {10: {'NUMBER_LIMIT': '10', 'NUMBER_LIMIT_IMPORTANT': '5'},
                   20: {'NUMBER_LIMIT': '20', 'NUMBER_LIMIT_IMPORTANT': '10'}}
LIMINE_CONF = Path('/boot/limine.conf')
BOOT_LOCK = Path('/run/lock/boot-partition.lock')
CLEANUP_GAP = 3600               # snapper's cleanup, asked at most once an hour
_RELOCATED = re.compile(r'relocate (\d+) out of (\d+) chunks')


def _run(cmd, timeout=60):
    """(returncode, stdout, stderr) of a command, never raising (proc.run), with this module's default delay."""
    return proc.run(cmd, env=None, timeout=timeout)


def _copy_once(src, dest):
    """A copy of `src` made before the first change, kept: the file of before stays one copy away."""
    dest = Path(dest)
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest)
    return str(dest)


# ---- Btrfs ---------------------------------------------------------------------------------------------------------------

def need(fs):
    """Why a Btrfs disk asks for an upkeep ('' when it does not): storage.btrfs()'s `low`."""
    return (fs or {}).get('low') or ''


def due(disks, last, now, on=True):
    """The Btrfs disks an upkeep by itself should look after now: those short of room, unless one ran lately (a day after
    a run that ended — packing again what was just packed gives nothing —, an hour after one that was stopped)."""
    if not on:
        return []
    low = [fs for fs in disks or [] if need(fs)]
    if not low or not last:
        return low
    gap = STOP_GAP if last.get('result') == 'stopped' else AUTO_GAP
    return low if now - int(last.get('ended') or last.get('started') or 0) >= gap else []


def relocated(output):
    """« Done, had to relocate 3 out of 3854 chunks »: (3, 3854); (0, 0) when the output says nothing of it."""
    m = _RELOCATED.search(output or '')
    return (int(m.group(1)), int(m.group(2))) if m else (0, 0)


def _brief(fs):
    return {'unallocated': fs.get('unallocated'), 'metadata_left': fs.get('metadata_left'), 'low': fs.get('low', '')} if fs else None


class DiskUpkeep:
    """Runs the balance of one or more Btrfs disks, one step after the other, and keeps what it did.

    `read()`: storage.btrfs() now (a list); `busy(deep)` (async): why it must not run ('' when nothing; `deep`: Steam's
    downloads asked too); `save(record)`: keeps the last run (the backend's state file); `spawn`, `run`: the commands
    (asyncio.create_subprocess_exec and _run, faked by the tests)."""

    def __init__(self, read, busy, save, last=None, spawn=None, run=_run, clock=time.time, poll=POLL, steam_poll=STEAM_POLL,
                 step_limit=STEP_LIMIT, log=None):
        self.read, self.busy, self.save = read, busy, save
        self.spawn = spawn or asyncio.create_subprocess_exec
        self.run_cmd, self.clock, self.poll, self.steam_poll, self.step_limit = run, clock, poll, steam_poll, step_limit
        self.log = log or (lambda text: None)
        self.last = last if isinstance(last, dict) else None
        self.current = None          # the run going on: the same record, updated step by step
        self.task = None
        self.proc = None
        self.path = ''
        self.stop_why = ''           # a stop asked from the page: told by `busy` at the next look

    @property
    def running(self):
        return self.task is not None and not self.task.done()

    def status(self):
        return {'running': self.running, 'current': self.current, 'last': self.last}

    def start(self, reason, paths=None, steps=STEPS, goal=None):
        """Starts a run in the background (False when one runs already)."""
        if self.running:
            return False
        self.stop_why = ''
        self.task = asyncio.ensure_future(self.run(reason, paths, steps, goal))
        return True

    async def run(self, reason, paths=None, steps=STEPS, goal=None):
        disks = [fs for fs in await asyncio.to_thread(self.read) if not paths or fs.get('path') in paths]
        record = {'reason': reason, 'started': int(self.clock()), 'ended': 0, 'result': '', 'why': '', 'error': '',
                  'disks': [{'path': fs['path'], 'before': _brief(fs), 'after': None, 'steps': []} for fs in disks]}
        self.current = record
        try:
            if not disks:
                record['result'] = 'nothing'
            for disk in record['disks']:
                if record['result']:
                    break
                for usage in steps:
                    why = await self.busy(True)
                    if why:
                        record.update(result='stopped', why=why)
                        break
                    step = await self._step(disk['path'], usage, record)
                    disk['steps'].append(step)
                    now = next((fs for fs in await asyncio.to_thread(self.read) if fs.get('path') == disk['path']), None)
                    disk['after'] = _brief(now)
                    if record['result']:
                        break
                    if goal and now and (now.get('unallocated') or 0) >= goal and not need(now):
                        break
            record['result'] = record['result'] or 'done'
        except asyncio.CancelledError:
            await self._cancel()
            record.update(result='stopped', why=record['why'] or 'unload')
            raise
        except Exception as exc:  # noqa: BLE001 — told in the record, the console goes on
            record.update(result='failed', error=str(exc)[:200])
        finally:
            record['ended'] = int(self.clock())
            self.last, self.current, self.proc = record, None, None
            try:
                self.save(record)
            except OSError:
                pass
            self.log(f"disk upkeep ({reason}): {record['result']}{' (' + record['why'] + ')' if record['why'] else ''}")
        return record

    async def _step(self, path, usage, record):
        """One `btrfs balance start -dusage=N`; a reason to stop cancels it. The record says why."""
        began = self.clock()
        self.path = path
        if self.current is not None:
            self.current['step'] = usage
        self.proc = await self.spawn(BTRFS, 'balance', 'start', f'-dusage={usage}', path,
                                     stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT, stdin=asyncio.subprocess.DEVNULL)
        reader = asyncio.ensure_future(self.proc.stdout.read())
        steam_at = self.clock()
        stopped = ''
        while True:
            try:
                await asyncio.wait_for(asyncio.shield(reader), self.poll)
                break
            except asyncio.TimeoutError:
                pass
            deep = self.clock() - steam_at >= self.steam_poll
            if deep:
                steam_at = self.clock()
            why = await self.busy(deep)
            if not why and self.clock() - began > self.step_limit:
                why = 'too-long'
            if why:
                stopped = why
                await self._cancel()
                await reader
                break
        out = (reader.result() or b'').decode(errors='replace')
        code = await self.proc.wait()
        moved, total = relocated(out)
        step = {'usage': usage, 'code': code, 'seconds': int(self.clock() - began), 'relocated': moved, 'chunks': total}
        if stopped:
            record.update(result='stopped', why=stopped)
        elif code != 0:
            record.update(result='failed', error=out.strip().splitlines()[-1][:200] if out.strip() else f'exit {code}')
        return step

    async def _cancel(self):
        """`btrfs balance cancel`: the chunk being moved is finished first, the rest left as it is."""
        if self.proc is None or self.proc.returncode is not None:
            return
        await asyncio.to_thread(self.run_cmd, [BTRFS, 'balance', 'cancel', self.path], 600)

    def cancel_now(self):
        """At unload: the balance is never left running without ConsoleDeck to stop it (a game could start)."""
        if self.running and self.proc is not None and self.proc.returncode is None:
            self.run_cmd([BTRFS, 'balance', 'cancel', self.path], 600)


# ---- Snapper -------------------------------------------------------------------------------------------------------------

def read_conf(text):
    """KEY="value" lines of a snapper configuration."""
    out = {}
    for line in (text or '').splitlines():
        m = re.match(r'^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?(.*?)"?\s*$', line)
        if m and not line.lstrip().startswith('#'):
            out[m.group(1)] = m.group(2)
    return out


def read_csv_config(text):
    """`snapper --csvout get-config`: key,value lines (a header first)."""
    out = {}
    for line in (text or '').splitlines()[1:]:
        key, _, value = line.partition(',')
        if key:
            out[key.strip()] = value.strip().strip('"')
    return out


def count_snapshots(text):
    """`snapper --jsonout list`: {count, important} of the configuration's snapshots (the current state, 0, left out);
    None when it cannot be read."""
    try:
        rows = json.loads(text).get(SNAPPER_CONFIG)
    except (ValueError, AttributeError):
        return None
    if not isinstance(rows, list):
        return None
    rows = [r for r in rows if isinstance(r, dict) and int(r.get('number') or 0) > 0]
    important = sum(1 for r in rows if str((r.get('userdata') or {}).get('important', '')).lower() == 'yes')
    return {'count': len(rows), 'important': important}


def snapper_state(run=_run, conf=SNAPPER_CONF):
    """What the page Système shows: the limits in force (read from snapper itself) and the snapshots kept."""
    if not conf.exists() or not Path(SNAPPER).exists():
        return {'available': False}
    code, out, _ = run([SNAPPER, '--csvout', '-c', SNAPPER_CONFIG, 'get-config'])
    limits = read_csv_config(out) if code == 0 else read_conf(conf.read_text(errors='replace'))
    code, out, _ = run([SNAPPER, '--jsonout', '-c', SNAPPER_CONFIG, 'list', '--disable-used-space'])
    counted = count_snapshots(out) if code == 0 else None
    return {'available': True, 'limit': limits.get('NUMBER_LIMIT', ''), 'limit_important': limits.get('NUMBER_LIMIT_IMPORTANT', ''),
            **(counted or {'count': None, 'important': None})}


def snapper_apply(limit, kept, run=_run, conf=SNAPPER_CONF, backup_dir=Path('/var/lib/consoledeck')):
    """Puts the limits of `limit` (10 or 20) in place, or gives back the values kept (0). `kept`: the backend's state,
    where the values of before live ('snapper_before'); changed in place. Returns {ok, changed, error}."""
    if not conf.exists() or not Path(SNAPPER).exists():
        return {'ok': True, 'changed': False, 'error': ''}
    current = read_conf(conf.read_text(errors='replace'))
    if limit in SNAPSHOT_LIMITS:
        if 'snapper_before' not in kept:
            _copy_once(conf, Path(backup_dir) / 'snapper-root.before')
            kept['snapper_before'] = {k: current.get(k, '') for k in SNAPSHOT_LIMITS[limit]}
        want = SNAPSHOT_LIMITS[limit]
    elif 'snapper_before' in kept:
        want = {k: v for k, v in kept['snapper_before'].items() if v}
    else:
        return {'ok': True, 'changed': False, 'error': ''}
    if all(current.get(k) == v for k, v in want.items()):
        if limit not in SNAPSHOT_LIMITS:
            kept.pop('snapper_before', None)
        return {'ok': True, 'changed': False, 'error': ''}
    code, _, err = run([SNAPPER, '-c', SNAPPER_CONFIG, 'set-config', *[f'{k}={v}' for k, v in want.items()]])
    if code != 0:
        return {'ok': False, 'changed': False, 'error': (err or 'snapper set-config').strip()[:200]}
    code, out, err = run([SNAPPER, '--csvout', '-c', SNAPPER_CONFIG, 'get-config'])   # read back from snapperd itself
    seen = read_csv_config(out)
    if code != 0 or any(seen.get(k) != v for k, v in want.items()):
        return {'ok': False, 'changed': True, 'error': (err or 'snapper did not read the new values').strip()[:200]}
    if limit not in SNAPSHOT_LIMITS:
        kept.pop('snapper_before', None)
    return {'ok': True, 'changed': True, 'error': ''}


def cleanup_due(state):
    """More snapshots kept than snapper's limits allow (its cleanup has something to do)."""
    try:
        return bool(state.get('available')) and state.get('count') is not None and \
            int(state['count']) > int(state.get('limit') or 0) + int(state.get('limit_important') or 0)
    except (TypeError, ValueError):
        return False


def snapper_cleanup(run=_run):
    """snapper's own cleanup of the numbered snapshots (its rules, its minimum age): nothing chosen here."""
    code, _, err = run([SNAPPER, '-c', SNAPPER_CONFIG, 'cleanup', 'number'], 900)
    return {'ok': code == 0, 'error': '' if code == 0 else (err or 'snapper cleanup').strip()[:200]}


# ---- Limine --------------------------------------------------------------------------------------------------------------

_TIMEOUT = re.compile(r'^timeout:\s*(\S*)\s*$', re.M)


def limine_timeout(text):
    """The menu's delay at the top of limine.conf ('5', 'no'…), None when absent (Limine's own 5 s)."""
    head = (text or '').split('\n/', 1)[0]           # the global options come before the first entry
    m = _TIMEOUT.search(head)
    return m.group(1) if m else None


def with_timeout(text, value):
    """limine.conf with `timeout: value` (None: the line taken away), nothing else changed."""
    head, sep, rest = (text or '').partition('\n/')
    if value is None:
        head = _TIMEOUT.sub('', head, count=1).replace('\n\n\n', '\n\n')
        head = head[1:] if head.startswith('\n') else head
    elif _TIMEOUT.search(head):
        head = _TIMEOUT.sub(f'timeout: {value}', head, count=1)
    else:
        head = f'timeout: {value}\n' + head
    return head + sep + rest


def snapshot_entries(text, boot=Path('/boot')):
    """The entries of snapshots limine-snapper-sync writes, and whether every kernel and initramfs of the file exists:
    {snapshots, files, missing}."""
    snaps = len(re.findall(r'^\s*///+\d+\s', text or '', re.M))
    files = re.findall(r'^\s*(?:module_)?path:\s*boot\(\):(/[^#\s]+)', text or '', re.M)
    missing = [f for f in files if not (Path(boot) / f.lstrip('/')).exists()]
    return {'snapshots': snaps, 'files': len(files), 'missing': len(missing)}


def limine_state(conf=LIMINE_CONF):
    try:
        text = conf.read_text(errors='replace')
    except OSError:
        return {'available': False}
    return {'available': True, 'timeout': limine_timeout(text), **snapshot_entries(text, conf.parent)}


def limine_apply(seconds, kept, conf=LIMINE_CONF, lock=BOOT_LOCK, backup_dir=Path('/var/lib/consoledeck')):
    """`seconds` (1, 3, 5): the menu's delay; 0: the value of before given back. A copy of limine.conf is made before the
    first change; the file is written whole beside itself and put in place under the Limine tools' lock."""
    if not conf.exists():
        return {'ok': True, 'changed': False, 'error': ''}
    try:
        lock.parent.mkdir(parents=True, exist_ok=True)
        with open(lock, 'w') as held:
            for _ in range(20):                       # limine-snapper-sync may hold it for a moment
                try:
                    fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    time.sleep(0.5)
            else:
                return {'ok': False, 'changed': False, 'error': 'boot partition busy'}
            text = conf.read_text()
            now = limine_timeout(text)
            if seconds:
                if 'limine_before' not in kept:
                    _copy_once(conf, Path(backup_dir) / 'limine.conf.before')
                    kept['limine_before'] = {'timeout': now}
                want = str(int(seconds))
            elif 'limine_before' in kept:
                want = kept['limine_before'].get('timeout')
            else:
                return {'ok': True, 'changed': False, 'error': ''}
            if now == want:
                if not seconds:
                    kept.pop('limine_before', None)
                return {'ok': True, 'changed': False, 'error': ''}
            new = with_timeout(text, want)
            tmp = conf.with_name(conf.name + '.consoledeck')
            with open(tmp, 'w') as f:
                f.write(new)
                f.flush()
                os.fsync(f.fileno())
            try:
                os.chmod(tmp, os.stat(conf).st_mode & 0o7777)
            except OSError:
                pass                                  # the EFI partition (FAT) keeps its own modes
            os.replace(tmp, conf)
            if limine_timeout(conf.read_text()) != want:
                return {'ok': False, 'changed': True, 'error': 'limine.conf not read back'}
            if not seconds:
                kept.pop('limine_before', None)
            return {'ok': True, 'changed': True, 'error': ''}
    except OSError as exc:
        return {'ok': False, 'changed': False, 'error': str(exc)[:200]}


__all__ = ['DiskUpkeep', 'STEPS', 'cleanup_due', 'count_snapshots', 'due', 'limine_apply', 'limine_state', 'limine_timeout', 'need', 'read_conf',
           'relocated', 'snapper_apply', 'snapper_cleanup', 'snapper_state', 'snapshot_entries', 'with_timeout']
