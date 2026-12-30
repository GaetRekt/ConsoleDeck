"""Whether the console's previous run ended without a clean shutdown — a power cut, a freeze, a button held down.

Two readings, neither of them needs root:
- the login records (/var/log/wtmp, readable by every user): at each start the system writes a « reboot » record, and at
  each clean shutdown a « shutdown » record before it. Two « reboot » records in a row mean the run between them ended
  without a shutdown; this is also what `last -x` calls a crash;
- the backend's own heartbeat (`alive`, rewritten every ALIVE_EVERY_S with the boot's id): the last time that run was
  seen alive, so the console can say when it went off.

`previous_run` gives 'clean', 'unclean' or None (nothing to say: the records cannot be read, or there was no run
before). Nothing here writes outside the file it is given, and nothing is ever said twice: `told` keeps the start of the
run that was already reported.
"""
import json
import os
import re
import struct
import subprocess
import time
from pathlib import Path

WTMP = Path('/var/log/wtmp')
BOOT_ID = Path('/proc/sys/kernel/random/boot_id')
ALIVE_EVERY_S = 60

# struct utmp on Linux (glibc, 64-bit time in a 32-bit field): type, pid, line, id, user, host, exit, session, tv, addr
_UTMP = struct.Struct('hi32s4s32s256shhiii4i20s')
RUN_LVL, BOOT_TIME = 1, 2


def records(path=WTMP, read=None):
    """[(kind, epoch)] in the file's order: kind 'boot' or 'shutdown'; [] when the file cannot be read."""
    try:
        data = read() if read else Path(path).read_bytes()
    except OSError:
        return []
    out = []
    size = _UTMP.size
    for start in range(0, len(data) - size + 1, size):
        fields = _UTMP.unpack_from(data, start)
        kind, user, seconds = fields[0], fields[4].split(b'\0', 1)[0], fields[9]
        if kind == BOOT_TIME and user == b'reboot':
            out.append(('boot', int(seconds)))
        elif kind == RUN_LVL and user == b'shutdown':
            out.append(('shutdown', int(seconds)))
    return out


def previous_run(recs):
    """('clean' | 'unclean' | None, start of the previous run) from `records`, the last record being this run's start."""
    if not recs or recs[-1][0] != 'boot':
        return None, 0
    for kind, at in reversed(recs[:-1]):
        if kind == 'shutdown':
            return 'clean', 0
        return 'unclean', at                       # a start right after a start: no shutdown between them
    return None, 0


def boot_id(path=BOOT_ID):
    try:
        return Path(path).read_text().strip()
    except OSError:
        return ''


def booted_at(now=None, up=None):
    """When this run of the system started (epoch), by the clock as it is now: right even when the clock was set after
    the start. 0 when it cannot be read."""
    try:
        up = time.clock_gettime(time.CLOCK_BOOTTIME) if up is None else up
    except (AttributeError, OSError):
        return 0
    return int((time.time() if now is None else now) - up)


def read_alive(path):
    """The heartbeat the previous start left: {'boot': id, 'at': epoch}, or {}."""
    try:
        value = json.loads(Path(path).read_text())
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def write_alive(path, boot, now=None, temp=None):
    """This run is alive now (a small file, written whole then moved in place)."""
    path = Path(path)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + '.tmp')
        tmp.write_text(json.dumps({'boot': boot, 'at': int(time.time() if now is None else now), **({'temp': int(temp)} if temp else {})}))
        os.replace(tmp, path)
        return True
    except OSError:
        return False


def unclean_stop(recs, alive, boot, told):
    """What to say at this start: {'at': last minute seen alive (0 when unknown), 'started': start of that run} when the
    previous run ended without a clean shutdown and was not reported yet; None otherwise. `alive`: the heartbeat read
    before this start rewrote it; `boot`: this run's id; `told`: the start of the run already reported (0: none)."""
    state, started = previous_run(recs)
    if state != 'unclean' or not started or started == told:
        return None
    at = 0
    if alive.get('boot') and alive.get('boot') != boot:
        seen = int(alive.get('at') or 0)
        this_start = recs[-1][1]
        if started - 60 <= seen <= this_start:   # the heartbeat belongs to that run
            at = seen
    return {'at': at, 'started': started, **({'temp': int(alive['temp'])} if at and alive.get('temp') else {})}


RESET = re.compile(r'Previous system reset reason \[(0x[0-9a-fA-F]+)\]: (.+)')
KEPT_LINES, KEPT_LOGS = 400, 3


def _journal(args):
    """What journalctl prints, '' when it cannot say."""
    try:
        r = subprocess.run(['/usr/bin/journalctl', '--no-pager', *args], capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return ''
    return r.stdout if r.returncode == 0 else ''


def stop_facts(started, logs, ask=_journal):
    """What is left of a run that ended without a shutdown: {'reason'} as the processor gives it to the kernel at the
    next start (its own words, not a verdict) and {'log'}, the end of that run's journal kept apart — readable by root
    only, the last KEPT_LOGS of them — since the system's own journal forgets it one day."""
    facts = {}
    found = RESET.search(ask(['-k', '-b', '0', '-o', 'cat', '--grep', 'Previous system reset reason']))
    if found:
        facts['reason'] = f'{found.group(2).strip()[:120]} [{found.group(1)}]'
    tail = ask(['-b', '-1', '-n', str(KEPT_LINES), '-o', 'short-iso'])
    if tail.strip():
        logs = Path(logs)
        path = logs / f'stop-{int(started)}.log'
        try:
            logs.mkdir(parents=True, exist_ok=True)
            with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
                f.write(tail)
            facts['log'] = str(path)
            for old in sorted(logs.glob('stop-*.log'))[:-KEPT_LOGS]:
                old.unlink()
        except OSError:
            pass
    return facts


__all__ = ['ALIVE_EVERY_S', 'boot_id', 'booted_at', 'previous_run', 'read_alive', 'records', 'stop_facts', 'unclean_stop', 'write_alive']
