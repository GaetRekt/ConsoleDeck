"""System updates: what is waiting, the upgrade itself, and whether a reboot is due.

The engine comes from system.detect(): pacman on Arch and CachyOS, rpm-ostree on Bazzite and Fedora Atomic, nothing of
the system elsewhere (SteamOS updates itself; other systems are not handled) — Flatpak everywhere, in both installations:
the system one (`--system`, as root) and the console user's own (`--user`, run as that user through runuser, with
their HOME and session directories: the backend is root, and root's own installation is not the console's).

The upgrade runs as its own transient systemd unit, under a sleep/shutdown inhibitor: it survives a restart of Steam or
Decky and the console cannot fall asleep in the middle of it. the unit runs runner.py, which takes the steps one
after the other with no shell: each step runs only when it has something to do, a failed one does not stop the next,
and each successful Flatpak update is followed by `flatpak uninstall --unused` for that installation. pacman stops before changing anything when it cannot
resolve the transaction on its own; snap-pac, when installed, takes a snapshot before and after, which Limine can boot.
rpm-ostree stages a new image beside the running one: nothing changes before the reboot, and the old one stays bootable.
"""
import json
import os
import pwd
import re
import shutil
import time
from datetime import datetime
from pathlib import Path

from . import proc
from .i18n import colon, tr

UNIT = 'consoledeck-upgrade'
RESULT = Path('/var/lib/consoledeck/upgrade.rc')   # the unit is collected when it ends: its exit code is kept here
LOGS = Path('/var/log/consoledeck')
KEEP_LOGS = 5
REBOOT_PACKAGES = re.compile(r'^(linux[\w-]*|linux-firmware[\w-]*|amd-ucode|intel-ucode|mesa|lib32-mesa|'
                             r'vulkan-radeon|lib32-vulkan-radeon|vulkan-intel|lib32-vulkan-intel|'
                             r'nvidia(-open)?(-dkms)?|nvidia(-open)?-utils|lib32-nvidia-utils|'
                             r'gamescope[\w-]*|steam[\w-]*|systemd|glibc|cachyos-handheld)$')
CHECKUPDATES = '/usr/bin/checkupdates'
PACMAN = '/usr/bin/pacman'
PACCACHE = '/usr/bin/paccache'
CHECKDB = Path('/var/lib/consoledeck/checkdb')   # ConsoleDeck's own copy of the sync databases, without pacman-contrib
RPM_OSTREE = '/usr/bin/rpm-ostree'
FLATPAK = shutil.which('flatpak', path='/usr/bin:/usr/local/bin:/bin') or '/usr/bin/flatpak'
SYSTEMCTL = '/usr/bin/systemctl'
PYTHON = '/usr/bin/python3'
RUNNER = Path(__file__).resolve().with_name('runner.py')
STEPS = Path('/var/lib/consoledeck/upgrade-steps.json')   # what each step gave, written by runner.py
PLAN = Path('/var/lib/consoledeck/upgrade-plan.json')     # the steps, read by runner.py (root only)
RUNUSER = ('/usr/bin/runuser', '/usr/sbin/runuser')
USER_PATH = '/usr/local/bin:/usr/bin:/bin'
# The steps of an upgrade, by name: the panel words them. The system's own step is named after its engine.
SYSTEM_STEPS = ('pacman', 'rpm-ostree')
FLATPAK_SYSTEM, FLATPAK_USER = 'flatpak-system', 'flatpak-user'
IMAGE = 'system-image'           # the one row rpm-ostree gives: a whole new image of the system
_LINE = re.compile(r'^(\S+)\s+(\S+)\s+->\s+(\S+)$')


def _run(cmd, timeout=600, env=None):
    """(returncode, stdout, stderr) of a command, never raising (proc.run), with this module's default delay."""
    return proc.run(cmd, env=env, timeout=timeout)


def pending_packages(run=_run, said=None):
    """[{name, old, new}] from checkupdates (private copy of the databases); None when the check itself failed (what
    it said then is added to `said`, a list, when one is given)."""
    code, out, err = run(['/usr/bin/checkupdates', '--nocolor'], timeout=300)
    if code == 2:
        return []
    if code != 0:
        if said is not None:
            said.append(f'{out}\n{err}')
        return None
    return _rows(out)


# What pacman says when a server gave a database its signature does not match: the server keeps an old database (or a new
# signature) in its cache — it has not caught up, nothing is wrong with the console or its network.
_STALE = re.compile(r'signature from .* is (?:invalid|unknown trust)|invalid or corrupted database \(PGP signature\)'
                    r'|signature is not valid|database .* is not valid', re.I)


def stale_server(text):
    """Whether what a failed check said comes from a server that is not up to date."""
    return bool(_STALE.search(text or ''))


def _rows(out):
    rows = []
    for line in out.splitlines():
        m = _LINE.match(line.strip())
        if m:
            rows.append({'name': m.group(1), 'old': m.group(2), 'new': m.group(3)})
    return rows


def pending_packages_own(run=_run, base=CHECKDB, local='/var/lib/pacman/local', said=None):
    """what checkupdates does, without pacman-contrib (a fresh CachyOS may lack it): the sync databases refreshed
    in a copy of ConsoleDeck's own (`--dbpath`, the installed packages linked in), then `pacman -Qu` against it. The
    system's databases and its lock are never touched. [{name, old, new}], or None when the check failed."""
    try:
        base.mkdir(parents=True, exist_ok=True)
        link = base / 'local'
        if not link.is_symlink() or os.readlink(link) != local:
            if link.is_symlink() or link.exists():
                link.unlink()
            link.symlink_to(local)
    except OSError:
        return None
    code, out, err = run([PACMAN, '-Sy', '--dbpath', str(base), '--logfile', '/dev/null'], timeout=300)
    if code != 0:
        if said is not None:
            said.append(f'{out}\n{err}')
        return None
    code, out, _ = run([PACMAN, '-Qu', '--dbpath', str(base)], timeout=120)
    if code == 1 and not out.strip():
        return []
    return _rows(out) if code == 0 else None


def uupd_managed(run=_run):
    """Bazzite updates itself (uupd: the image, the Flatpaks, brew) when its timer is on. ConsoleDeck then starts
    no update of its own beside it — two transactions at once fail — and keeps the restart when a new image waits."""
    code, out, _ = run([SYSTEMCTL, 'is-enabled', 'uupd.timer'], timeout=20)
    return code == 0 and out.strip() in ('enabled', 'enabled-runtime', 'static')


def ostree_busy(run=_run):
    """A transaction of rpm-ostree under way (its daemon, uupd, bootc…): no upgrade is started over it."""
    code, out, _ = run([RPM_OSTREE, 'status', '--json'], timeout=60)
    if code != 0:
        return False
    try:
        return bool(json.loads(out).get('transaction'))
    except (ValueError, AttributeError):
        return False


def available_image(out):
    """The version (or the start of the digest/commit) under « AvailableUpdate: » in `rpm-ostree upgrade --check`."""
    lines = out.splitlines()
    for i, line in enumerate(lines):
        if line.strip().startswith('AvailableUpdate'):
            found = ''
            for row in lines[i + 1:]:
                key, _, value = row.strip().partition(':')
                if not value:
                    break
                value = value.strip()
                if key == 'Version' and value:
                    return value.split()[0]
                if key in ('Digest', 'Commit') and value and not found:
                    found = value.rsplit(':', 1)[-1][:12]
            return found or '?'
    return ''


def ostree_status(run=_run):
    """{booted, pending}: the version booted and the one staged for the next boot ('' when none); None unreadable."""
    code, out, _ = run([RPM_OSTREE, 'status', '--json'], timeout=60)
    if code != 0:
        return None
    try:
        deployments = json.loads(out).get('deployments') or []
    except (ValueError, AttributeError):
        return None

    def name(d):
        return str(d.get('version') or (d.get('checksum') or '')[:12])
    booted = next((name(d) for d in deployments if d.get('booted')), '')
    first = deployments[0] if deployments else {}
    return {'booted': booted, 'pending': '' if not first or first.get('booted') else name(first)}


def pending_image(run=_run):
    """([row] or [], error code) — a new image of the system, unless it is already staged and waits for a reboot."""
    code, out, _ = run([RPM_OSTREE, 'upgrade', '--check'], timeout=600)
    if code == 77:               # « unchanged »
        return [], ''
    if code != 0:
        return None, 'check_failed'
    new = available_image(out)
    if not new:
        return [], ''
    status = ostree_status(run) or {}
    if status.get('pending') and status['pending'] == new:
        return [], ''
    return [{'name': IMAGE, 'old': status.get('booted', ''), 'new': new, 'image': True}], ''


def pending_system(engine, run=_run, exists=os.path.exists):
    """(rows or None, error code) for the engine in place. Error codes, worded by the panel: 'repos_unreachable',
    'mirror_stale' (a server answered with a database its signature does not match: it is not up to date),
    'checkupdates_missing', 'check_failed'. The engines that do not update the system give ([], '')."""
    if engine == 'pacman':
        said = []
        rows = pending_packages(run, said=said) if exists(CHECKUPDATES) else pending_packages_own(run, said=said)
        if rows is not None:
            return rows, ''
        return None, 'mirror_stale' if stale_server('\n'.join(said)) else 'repos_unreachable'
    if engine == 'rpm-ostree':
        if uupd_managed(run):
            return [], ''          # Bazzite updates its image itself; a staged one is restarted into at rest
        return pending_image(run)
    return [], ''


def session_account(name, home='', getpw=pwd.getpwnam):
    """{name, home, uid} of the console's user (DECKY_USER), whose own Flatpak installation (`--user`) is looked after;
    None for root, an empty or unknown name."""
    name = str(name or '').strip()
    if not name or name == 'root':
        return None
    try:
        entry = getpw(name)
    except (KeyError, TypeError, ValueError):
        return None
    if not entry.pw_uid:
        return None
    return {'name': name, 'home': str(home or entry.pw_dir), 'uid': int(entry.pw_uid)}


def as_user(account, argv, exists=os.path.exists):
    """(argv, env) running `argv` as the console's user: runuser, then the command itself — a list, no shell. The
    environment is built here, not inherited from the root backend: the user's HOME (where ~/.local/share/flatpak
    lives), their XDG_RUNTIME_DIR and session bus when the session has them. None when runuser is missing."""
    runuser = next((path for path in RUNUSER if exists(path)), None)
    if not runuser or not account:
        return None
    env = {'HOME': account['home'], 'USER': account['name'], 'LOGNAME': account['name'], 'PATH': USER_PATH}
    runtime = f"/run/user/{account['uid']}"
    if exists(runtime):
        env['XDG_RUNTIME_DIR'] = runtime
        if exists(f'{runtime}/bus'):
            env['DBUS_SESSION_BUS_ADDRESS'] = f'unix:path={runtime}/bus'
    return [runuser, '-u', account['name'], '--', *argv], env


def flatpak_command(scope, argv, account=None, exists=os.path.exists):
    """(argv, env) of a flatpak command for one installation: 'system' as root, 'user' as the console's user."""
    cmd = [FLATPAK, argv[0], f'--{scope}', *argv[1:]]
    if scope == 'system':
        return cmd, None
    return as_user(account, cmd, exists)


def pending_flatpaks(run=_run, scope='system', account=None, exists=os.path.exists):
    """The Flatpak refs (applications and runtimes) waiting in one installation: 'system' or 'user'."""
    if not exists(FLATPAK):
        return []
    command = flatpak_command(scope, ['remote-ls', '--updates', '--columns=application'], account, exists)
    if not command:
        return []
    argv, env = command
    code, out, _ = run(argv, timeout=180, env=env) if env else run(argv, timeout=180)
    if code != 0:
        return []
    return [line.strip() for line in out.splitlines() if line.strip() and line.strip() != 'Application ID'][:200]


def flatpak_name(app, run=_run, scope='system', account=None, exists=os.path.exists):
    """An installed application's own name (« Firefox »), '' for a runtime or when Flatpak does not say it."""
    command = flatpak_command(scope, ['list', '--app', '--columns=application,name'], account, exists) if exists(FLATPAK) else None
    if not command:
        return ''
    argv, env = command
    code, out, _ = run(argv, timeout=60, env=env) if env else run(argv, timeout=60)
    rows = [line.split('\t') for line in out.splitlines()] if code == 0 else []
    return next((' '.join(row[1].split())[:60] for row in rows if len(row) > 1 and row[0].strip() == app), '')


def reboot_wanted(packages):
    """The packages after which only a reboot finishes the update (a new rpm-ostree image always)."""
    return sorted({p['name'] for p in packages or [] if p.get('image') or REBOOT_PACKAGES.match(p['name'])})


# A kernel of the system (and what is built for it alone: its headers, a module package named after it). Not the
# firmware, the headers of the C library, the tools or the docs: none of them takes the running kernel's modules away.
KERNEL_PACKAGE = re.compile(r'^linux(-[\w.+-]+)?$')
NOT_KERNEL = re.compile(r'^linux-(firmware|api-headers|tools|docs|headers-meta)([\w.+-]*)$')
DKMS = '/usr/bin/dkms'
MODULES = Path('/usr/lib/modules')


def is_kernel(name):
    """A package that replaces the running kernel (or its headers): after it, the running kernel's modules are gone."""
    name = str(name or '')
    return bool(KERNEL_PACKAGE.match(name)) and not NOT_KERNEL.match(name)


def kernel_packages(packages):
    """The names of the kernel's packages in a queue of updates ([{name, old, new}]), sorted."""
    return sorted({p['name'] for p in packages or [] if isinstance(p, dict) and is_kernel(p.get('name'))})


def installed_kernels(run=_run):
    """The kernel's packages installed now (pacman -Qq): held too, so that `-Syu` takes no newer kernel published
    since the last check. [] when pacman does not answer (the queue's own names are held all the same)."""
    code, out, _ = run([PACMAN, '-Qq'], timeout=60)
    if code != 0:
        return []
    return sorted({line.strip() for line in out.splitlines() if is_kernel(line.strip())})


def _dkms_rows(out):
    """[(module, kernel, state)] from `dkms status`: « name/version, kernel, arch: state » (dkms 3) or « name, version,
    kernel, arch: state » (dkms 2). A module only added (no kernel) gives kernel ''."""
    rows = []
    for line in out.splitlines():
        head, sep, state = line.strip().rpartition(':')
        if not sep or not head:
            continue
        cols = [c.strip() for c in head.split(',')]
        if '/' in cols[0]:
            name, kernel = cols[0].split('/', 1)[0], (cols[1] if len(cols) > 2 else '')
        else:
            name, kernel = cols[0], (cols[2] if len(cols) > 3 else '')
        state = state.strip().split()[0] if state.strip() else ''
        if name:
            rows.append((name, kernel, state))
    return rows


def dkms_missing(run=_run, running=None, modules=MODULES, exists=os.path.exists):
    """After a kernel was installed: {kernel release: [modules]} — the DKMS modules (the controllers' drivers on a BC-250:
    xone, hid-xpadneo, xpad-noone) built for some kernel but not installed for an installed kernel other than the running
    one (a folder of /usr/lib/modules with its vmlinuz). {} when nothing misses or DKMS is not there; None when
    `dkms status` itself fails (not known: read as missing by the caller)."""
    if not exists(DKMS):
        return {}
    running = running or os.uname().release
    try:
        kernels = sorted(d.name for d in Path(modules).iterdir() if d.name != running and (d / 'vmlinuz').exists())
    except OSError:
        kernels = []
    if not kernels:
        return {}
    code, out, _ = run([DKMS, 'status'], timeout=120)
    if code != 0:
        return None
    rows = _dkms_rows(out)
    wanted = {name for name, _, _ in rows}
    missing = {}
    for kernel in kernels:
        built = {name for name, k, state in rows if k == kernel and state == 'installed'}
        left = sorted(wanted - built)
        if left:
            missing[kernel] = left
    return missing


def dkms_missing_here(run=_run, running=None, modules=MODULES, exists=os.path.exists):
    """The DKMS modules not installed for the kernel that runs: [] when none misses (or DKMS is not there, or this
    kernel's modules were replaced by an update: dkms_missing speaks of the next one), None when DKMS does not answer."""
    running = running or os.uname().release
    if not exists(DKMS) or not Path(modules, running).is_dir():
        return []
    code, out, _ = run([DKMS, 'status'], timeout=120)
    if code != 0:
        return None
    rows = _dkms_rows(out)
    return sorted({name for name, _, _ in rows} - {name for name, k, state in rows if k == running and state == 'installed'})


def kernel_replaced(release=None):
    """The running kernel's modules are gone: a kernel update was installed and only a reboot brings the new one."""
    release = release or os.uname().release
    return not Path('/usr/lib/modules', release).is_dir()


def unit_state(run=_run):
    code, out, _ = run(['/usr/bin/systemctl', 'show', UNIT, '--property=ActiveState,Result,ExecMainStatus'], timeout=20)
    values = dict(line.split('=', 1) for line in out.splitlines() if '=' in line) if code == 0 else {}
    return {'active': values.get('ActiveState', 'inactive'), 'result': values.get('Result', ''),
            'status': values.get('ExecMainStatus', '')}


def _prune_logs(prefix='upgrade'):
    try:
        logs = sorted(LOGS.glob(f'{prefix}-*.log'))
    except OSError:
        return
    for old in logs[:-KEEP_LOGS]:
        try:
            old.unlink()
        except OSError:
            pass


def upgrade_steps(engine, packages=(), flatpaks=(), flatpaks_user=(), account=None, exists=os.path.exists, hold=()):
    """The steps of an upgrade, in order, each only when it has something to do: [{name, argv, env, cleanup}].
    The system's own (pacman on the pacman engine only, rpm-ostree on its own), then the system Flatpaks, then the
    user's. A Flatpak update is followed by `uninstall --unused` for the same installation (`cleanup`).
    `hold`: packages pacman leaves as they are this time (`--ignore`): the kernel, when no reboot can follow.
    The system's step is left out when nothing else of it waits."""
    steps = []
    hold = sorted({str(h) for h in hold or () if h})
    if engine == 'pacman' and hold and not [p for p in packages or () if p.get('name') not in hold]:
        packages = ()
    if packages and engine == 'pacman':
        step = {'name': 'pacman', 'argv': ['/usr/bin/pacman', '-Syu', '--noconfirm', *([f"--ignore={','.join(hold)}"] if hold else [])], 'env': None}
        # the package cache keeps the last two versions of each package (paccache, pacman-contrib) once the upgrade
        # went through — it grew without end before
        if exists(PACCACHE):
            step['cleanup'] = {'argv': [PACCACHE, '-rk2'], 'env': None}
        steps.append(step)
    elif packages and engine == 'rpm-ostree':
        steps.append({'name': 'rpm-ostree', 'argv': [RPM_OSTREE, 'upgrade'], 'env': None})
    if not exists(FLATPAK):
        return steps
    for name, scope, waiting in ((FLATPAK_SYSTEM, 'system', flatpaks), (FLATPAK_USER, 'user', flatpaks_user)):
        if not waiting:
            continue
        update = flatpak_command(scope, ['update', '-y', '--noninteractive'], account, exists)
        unused = flatpak_command(scope, ['uninstall', '--unused', '-y', '--noninteractive'], account, exists)
        if update and unused:
            steps.append({'name': name, 'argv': update[0], 'env': update[1],
                          'cleanup': {'argv': unused[0], 'env': unused[1]}})
    return steps


def unit_command(log, description='ConsoleDeck: system update', why='System update in progress'):
    """systemd-run → systemd-inhibit → runner.py with the plan's path: a list, no shell. `Type=exec`: systemd-run answers as
    soon as the program runs. With `oneshot` it answers only once the whole update is over: longer than the delay given to
    the command, a pass that ran to its end was noted as refused, and nothing followed it."""
    return ['/usr/bin/systemd-run', f'--unit={UNIT}', '--collect', '--property=Type=exec',
            f'--property=StandardOutput=append:{log}', f'--property=StandardError=append:{log}',
            f'--description={description}',
            '/usr/bin/systemd-inhibit', '--what=sleep:shutdown:idle', '--who=ConsoleDeck', '--mode=block',
            f'--why={why}', PYTHON, '-I', str(RUNNER), str(PLAN)]


def _forget(*paths):
    for path in paths:
        try:
            Path(path).unlink()
        except OSError:
            pass


def start_upgrade(engine, packages=(), flatpaks=(), flatpaks_user=(), account=None, run=_run, now=time.time,
                  exists=os.path.exists, hold=()):
    """Starts the upgrade unit; returns {ok, log, steps, held} or {ok: False, error}. `hold` (pacman): the kernel's
    packages of the queue, kept with every kernel package installed (a newer one published since the check)."""
    if unit_state(run)['active'] in ('active', 'activating'):
        return {'ok': False, 'error': tr('Une mise à jour est déjà en cours.', 'An update is already running.')}
    if engine == 'rpm-ostree' and ostree_busy(run):
        return {'ok': False, 'error': tr('Le système se met déjà à jour (rpm-ostree) : ConsoleDeck attend la fin.', 'The system is already updating (rpm-ostree): ConsoleDeck waits until it finishes.')}
    held = sorted(set(hold) | set(installed_kernels(run))) if hold and engine == 'pacman' else []
    steps = upgrade_steps(engine, packages, flatpaks, flatpaks_user, account, exists, hold=held)
    if not steps:
        return {'ok': False, 'error': tr('Rien à mettre à jour sur ce système.', 'Nothing to update on this system.')}
    result = start_steps(steps, run=run, now=now, exists=exists)
    if result.get('ok'):
        result['held'] = held
    return result


def start_steps(steps, prefix='upgrade', description='ConsoleDeck: system update', why='System update in progress',
                run=_run, now=time.time, exists=os.path.exists):
    """Runs `steps` ({name, argv, env, cleanup?}) in the upgrade unit: the same unit, inhibitor, plan, report and result
    as a system update, one at a time (the VPN page installs its tools this way). {ok, log, steps} or {ok: False, error}."""
    if unit_state(run)['active'] in ('active', 'activating'):
        return {'ok': False, 'error': tr('Une installation est déjà en cours.', 'An install is already running.')}
    if not exists(PYTHON):
        return {'ok': False, 'error': tr('python3 manque : la mise à jour ne peut pas être lancée.', 'python3 is missing: the update cannot start.')}
    LOGS.mkdir(parents=True, exist_ok=True)
    os.chmod(LOGS, 0o755)
    log = LOGS / time.strftime(f'{prefix}-%Y%m%d-%H%M%S.log', time.localtime(now()))
    RESULT.parent.mkdir(parents=True, exist_ok=True)
    _forget(RESULT, STEPS)
    tmp = PLAN.with_suffix('.tmp')
    _forget(tmp)
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as f:
        json.dump({'steps': steps, 'result': str(RESULT), 'report': str(STEPS)}, f)
    os.replace(tmp, PLAN)
    code, _, err = run(unit_command(log, description, why), timeout=30)
    # no answer in time is not a refusal: the unit itself says whether it runs, its result that it ran already
    if code != 0 and unit_state(run)['active'] not in ('active', 'activating') and last_result() is None:
        detail = (err or '').strip()[:300]
        return {'ok': False, 'error': tr('systemd-run a refusé', 'systemd-run refused') + (f'{colon()}{detail}' if detail else '')}
    _prune_logs(prefix)
    return {'ok': True, 'log': str(log), 'steps': [step['name'] for step in steps]}


def last_result():
    """The exit code of the last upgrade once it has ended, else None."""
    try:
        return int(RESULT.read_text().strip())
    except (OSError, ValueError):
        return None


def last_steps():
    """[{name, code, cleanup?}] of the last upgrade, as runner.py wrote them; None before the end or unreadable."""
    try:
        steps = json.loads(STEPS.read_text())
    except (OSError, ValueError):
        return None
    return steps if isinstance(steps, list) else None


def outcome(planned, code, steps):
    """{done, failed, cleanup_failed} from the steps planned, the unit's exit code and runner.py's report. Without a
    report (the runner never ran, or was killed), every planned step counts as failed unless the code is 0."""
    if steps is None:
        return {'done': list(planned) if code == 0 else [], 'failed': [] if code == 0 else list(planned),
                'cleanup_failed': []}
    return {'done': [s.get('name') for s in steps if s.get('code') == 0],
            'failed': [s.get('name') for s in steps if s.get('code') != 0],
            'cleanup_failed': [s.get('name') for s in steps if s.get('code') == 0 and s.get('cleanup') not in (None, 0)]}


PACMAN_LOG = Path('/var/log/pacman.log')
_LOG_NAMED = re.compile(r'append:(\S*/)?(upgrade-(\d{8}-\d{6})\.log)')
_DONE = re.compile(r'^\[([^\]]+)\] \[ALPM\] (?:upgraded|installed|reinstalled|downgraded) (\S+) ')


def packages_installed_between(start, end, path=None, limit=2_000_000):
    """The names pacman's own log says it put in place between two times (epoch), sorted; [] when it cannot be read."""
    names = set()
    for line in log_tail(path or PACMAN_LOG, limit).splitlines():
        m = _DONE.match(line)
        if not m:
            continue
        try:
            at = datetime.strptime(m.group(1), '%Y-%m-%dT%H:%M:%S%z').timestamp()
        except ValueError:
            continue
        if start <= at <= end:
            names.add(m.group(2))
    return sorted(names)


def run_taken_for_refused(run):
    """A pass noted « refused » by a version that gave up waiting for it, and that ran to its end: what the console kept of
    it (its log, named in the refusal, its result, its steps, pacman's log), as a followed pass is written; None when
    `run` is a true refusal, or when another pass came after it."""
    named = _LOG_NAMED.search(str((run or {}).get('error') or '')) if (run or {}).get('result') == 'refused' else None
    if not named:
        return None
    log, code, steps = LOGS / named.group(2), last_result(), last_steps()
    try:
        begun = int(time.mktime(time.strptime(named.group(3), '%Y%m%d-%H%M%S')))
        ended = int(RESULT.stat().st_mtime)
        last = max(LOGS.glob('*-*.log'), key=lambda f: f.name.split('-', 1)[-1] if not f.name.startswith('stop-') else '')
    except (OSError, ValueError):
        return None
    if code is None or not steps or ended < begun or last != log:
        return None
    names = [s.get('name') for s in steps]
    parts = outcome(names, code, steps)
    packages = packages_installed_between(begun, ended)
    return {'started': begun, 'finished': ended, 'log': str(log), 'steps': names, 'code': code, 'count': len(packages),
            'result': 'failed' if parts['failed'] else 'success', 'failed': parts['failed'], 'cleanup_failed': parts['cleanup_failed'],
            'reboot': reboot_wanted([{'name': n} for n in packages]) if set(parts['done']) & set(SYSTEM_STEPS) else []}


def log_tail(path, limit=4000):
    try:
        with open(path, 'rb') as f:
            f.seek(0, os.SEEK_END)
            size = f.tell()
            f.seek(max(0, size - limit))
            return f.read().decode('utf-8', 'replace')
    except OSError:
        return ''



# « N mises à jour prévues » came several times a day on a rolling system (every check
# found another set). Told when updates appear after none waited, else at most once in PENDING_GAP_S.
PENDING_GAP_S = 20 * 3600


def pending_due(before, now_waiting, told_at, at, gap=PENDING_GAP_S):
    """Whether the frontend is told of the updates waiting now: a new set, and either none waited before or the last word
    is `gap` seconds old (or never said)."""
    if not now_waiting or set(now_waiting) == set(before or ()):
        return False
    if not before:
        return True
    return not told_at or at - told_at >= gap

def repair_lock(state, lock, run=_run, remove=os.unlink):
    """« Réparer »: the lock an install cut short left behind (`state()` says 'package-lock': older than this start of the
    console, no package manager running — activity.package_lock) is taken away, then pacman checks its own database
    (`pacman -Dk`, read only). Asked again right before: a package manager started since keeps its lock.
    {'ok', 'db_ok', 'detail'}; {'ok': False, 'error': 'not_orphan'} when the lock is gone or in use."""
    if state() != 'package-lock':
        return {'ok': False, 'error': 'not_orphan'}
    try:
        remove(lock)
    except FileNotFoundError:
        pass
    except OSError as e:
        return {'ok': False, 'error': 'remove', 'detail': str(e)}
    code, out, err = run([PACMAN, '-Dk'], timeout=300)
    text = '\n'.join(x for x in (out.strip(), err.strip()) if x)
    return {'ok': True, 'db_ok': code == 0, 'detail': text[-2000:]}


__all__ = ['DKMS', 'MODULES', 'dkms_missing', 'dkms_missing_here', 'installed_kernels', 'is_kernel', 'kernel_packages', 'PENDING_GAP_S', 'pending_due', 'FLATPAK_SYSTEM', 'FLATPAK_USER', 'IMAGE', 'RESULT', 'STEPS', 'SYSTEM_STEPS', 'UNIT', 'as_user',
           'available_image', 'flatpak_command', 'flatpak_name', 'kernel_replaced', 'last_result', 'last_steps', 'log_tail',
           'ostree_busy', 'ostree_status', 'outcome', 'pending_flatpaks', 'pending_image', 'pending_packages', 'pending_packages_own', 'pending_system', 'stale_server',
           'reboot_wanted', 'repair_lock', 'run_taken_for_refused', 'session_account', 'start_steps', 'start_upgrade', 'unit_command', 'unit_state', 'upgrade_steps', 'uupd_managed']
