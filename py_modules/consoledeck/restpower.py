"""The full rest: the game frozen, the console drawing less, and an optional power-off after a long rest.

Freezing. Pause Games (SDH-PauseGames, installed on the console) offers nothing another plugin can call: its backend's
methods (`pause(pid)`, `resume(pid)`) are reached only through its own frontend, and it keeps its state in its own
localStorage. ConsoleDeck therefore does what it does, by itself: SIGSTOP to every process under the game's `reaper
SteamLaunch` (the game, Proton, wineserver…), never the reaper nor Steam, and SIGCONT to the same ones at the wake. Each
process is noted with its start time (field 22 of /proc/<pid>/stat) in a state file written *before* the first signal, so
that a pid given to another process meanwhile is never touched, and so that a thaw always happens: at the wake, at the
plugin's unload, and at its next start after a crash of Decky. A file of an earlier boot is thrown away (boot_id).

Drawing less. The GPU's DPM level (amdgpu, `power_dpm_force_performance_level`) goes to `low`, the CPU's governor to
`powersave` where the driver offers it. The values found are written to a state file first, given back at the wake (and
at the next start after a crash), only within the same boot: after a reboot the kernel's own values are already there.

The power-off after N hours (`rest_poweroff_hours`, off by default) is decided by `poweroff_due`: never with a game frozen,
a transfer or an update running, a « in use » lock of logind, or Steam downloading.
"""
import json
import os
import signal
from pathlib import Path

from . import proc

PROC = Path('/proc')
STATE_DIR = Path('/var/lib/consoledeck')
FROZEN = STATE_DIR / 'frozen.json'
POWER = STATE_DIR / 'rest-power.json'
BOOT_ID = Path('/proc/sys/kernel/random/boot_id')
DRM = Path('/sys/class/drm')
CPUS = Path('/sys/devices/system/cpu')
GPU_LOW = 'low'
CPU_SAVE = 'powersave'
POWEROFF_HOURS = (0, 1, 2, 4, 8)


def boot_id(path=BOOT_ID):
    try:
        return path.read_text().strip()
    except OSError:
        return ''


def _save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_text(json.dumps(data))
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def _load(path):
    try:
        data = json.loads(path.read_text())
        return data if isinstance(data, dict) else None
    except (OSError, ValueError):
        return None


def _drop(path):
    try:
        path.unlink()
    except OSError:
        pass


# ---- the processes of a game ---------------------------------------------------------------------------------------------

def stat(pid, proc=PROC):
    """(ppid, start time) of a process, from /proc/<pid>/stat; None when it is gone. The name may hold spaces and
    parentheses: the fields are read after the last ')'."""
    try:
        raw = (Path(proc) / str(pid) / 'stat').read_text()
        rest = raw[raw.rindex(')') + 2:].split()
        return int(rest[1]), int(rest[19])        # field 4 (ppid) and field 22 (starttime)
    except (OSError, ValueError, IndexError):
        return None


def reapers(proc=PROC):
    """The pids of the `reaper SteamLaunch` processes: one per game started by Steam."""
    out = []
    try:
        pids = [p for p in os.listdir(proc) if p.isdigit()]
    except OSError:
        return out
    for pid in pids:
        try:
            with open(f'{proc}/{pid}/cmdline', 'rb') as f:
                argv = f.read(4096).split(b'\0')
        except OSError:
            continue
        if argv and os.path.basename(argv[0]) == b'reaper' and b'SteamLaunch' in argv:
            out.append(int(pid))
    return sorted(out)


def game_tree(proc=PROC):
    """[(pid, start time)] of every process under the games' reapers (the reapers themselves left out)."""
    roots = set(reapers(proc))
    if not roots:
        return []
    children, starts = {}, {}
    try:
        pids = [int(p) for p in os.listdir(proc) if p.isdigit()]
    except OSError:
        return []
    for pid in pids:
        st = stat(pid, proc)
        if st:
            children.setdefault(st[0], []).append(pid)
            starts[pid] = st[1]
    out, todo, seen = [], list(roots), set(roots)
    while todo:
        for child in children.get(todo.pop(), []):
            if child not in seen:
                seen.add(child)
                todo.append(child)
                out.append((child, starts[child]))
    me = os.getpid()
    return sorted((p, s) for p, s in out if p > 1 and p != me)


class Freezer:
    def __init__(self, proc=PROC, path=FROZEN, kill=os.kill, boot=boot_id):
        self.proc, self.path, self.kill, self.boot = Path(proc), Path(path), kill, boot

    def frozen(self):
        data = _load(self.path)
        return bool(data and data.get('boot') == self.boot() and data.get('pids'))

    def freeze(self):
        """Stops the game's processes. The number stopped (0: no game, or nothing could be stopped)."""
        tree = game_tree(self.proc)
        if not tree:
            return 0
        _save(self.path, {'boot': self.boot(), 'pids': [list(t) for t in tree]})   # first: a crash still thaws them
        stopped = 0
        for pid, _ in tree:
            try:
                self.kill(pid, signal.SIGSTOP)
                stopped += 1
            except OSError:
                pass
        if not stopped:
            _drop(self.path)
        return stopped

    def thaw(self):
        """SIGCONT to every process noted that is still the same one (same start time). The number resumed."""
        data = _load(self.path)
        if not data:
            return 0
        resumed = 0
        if data.get('boot') == self.boot():
            for item in data.get('pids') or []:
                try:
                    pid, start = int(item[0]), int(item[1])
                except (TypeError, ValueError, IndexError):
                    continue
                st = stat(pid, self.proc)
                if st and st[1] == start:
                    try:
                        self.kill(pid, signal.SIGCONT)
                        resumed += 1
                    except OSError:
                        pass
        _drop(self.path)
        return resumed


# ---- the power drawn -----------------------------------------------------------------------------------------------------

_read = proc.read_text


def gpu_levels(drm=DRM):
    """The `power_dpm_force_performance_level` files of the amdgpu cards (card0, card1…, never their connectors)."""
    out = []
    for card in sorted(Path(drm).glob('card[0-9]*')):
        if '-' in card.name:
            continue
        level = card / 'device' / 'power_dpm_force_performance_level'
        driver = card / 'device' / 'driver'
        try:
            if level.exists() and os.path.basename(os.path.realpath(driver)) == 'amdgpu':
                out.append(level)
        except OSError:
            continue
    return out


def cpu_governors(cpus=CPUS, wanted=CPU_SAVE):
    """The `scaling_governor` files of the processors whose driver offers `wanted`."""
    out = []
    for gov in sorted(Path(cpus).glob('cpu[0-9]*/cpufreq/scaling_governor')):
        if wanted in _read(gov.with_name('scaling_available_governors')).split():
            out.append(gov)
    return out


class PowerSaver:
    """The power drawn during the rest: the GPU at its lowest DPM level, the CPU in powersave, given back at the wake.
    Beside it from the frontend: BC-250 Performance's « Repos » profile taken during the rest and
    the profile of before given back at the wake (src/gameModeWatch.ts, `rested` / `woke`, in the queue of « Mode de ce
    jeu »)."""

    def __init__(self, path=POWER, drm=DRM, cpus=CPUS, boot=boot_id):
        self.path, self.drm, self.cpus, self.boot = Path(path), Path(drm), Path(cpus), boot

    def saving(self):
        data = _load(self.path)
        return bool(data and data.get('boot') == self.boot())

    def lower(self):
        """GPU at its lowest level, CPU in powersave; what was there kept first. {gpu, cpu}: the number of files set."""
        if self.saving():
            return {'gpu': 0, 'cpu': 0}          # already lowered (a rest begun before a reload): the first values stay
        before = {'boot': self.boot(), 'files': {}}
        targets = [(p, GPU_LOW) for p in gpu_levels(self.drm)] + [(p, CPU_SAVE) for p in cpu_governors(self.cpus)]
        for path, _ in targets:
            value = _read(path)
            if value:
                before['files'][str(path)] = value
        if not before['files']:
            return {'gpu': 0, 'cpu': 0}
        _save(self.path, before)
        done = {'gpu': 0, 'cpu': 0}
        for path, value in targets:
            if str(path) not in before['files'] or before['files'][str(path)] == value:
                continue
            try:
                Path(path).write_text(value + '\n')
                done['gpu' if value == GPU_LOW else 'cpu'] += 1
            except OSError:
                pass
        return done

    def restore(self):
        """Gives back the values kept (same boot only); the number of files written."""
        data = _load(self.path)
        if not data:
            return 0
        written = 0
        if data.get('boot') == self.boot():
            for name, value in (data.get('files') or {}).items():
                path = Path(name)
                if not (str(path).startswith(str(self.drm)) or str(path).startswith(str(self.cpus))):
                    continue                     # only the files this module writes
                if _read(path) == value:
                    continue
                try:
                    path.write_text(f'{value}\n')
                    written += 1
                except OSError:
                    pass
        _drop(self.path)
        return written


# ---- the power-off after a long rest ---------------------------------------------------------------------------------------

def poweroff_due(hours, rested_s, frozen, busy):
    """Whether to switch the console off now. `busy`: a reason it must stay on ('' when none: no transfer, no update, no
    « in use » lock, Steam not downloading)."""
    if hours not in POWEROFF_HOURS or not hours or frozen or busy:
        return False
    return rested_s >= hours * 3600


__all__ = ['CPU_SAVE', 'FROZEN', 'Freezer', 'GPU_LOW', 'POWER', 'POWEROFF_HOURS', 'PowerSaver', 'boot_id', 'cpu_governors',
           'game_tree', 'gpu_levels', 'poweroff_due', 'reapers', 'stat']
