"""« Empêcher la mise en veille »: a BC-250 never comes back from S3, and the power then has to be
cut. A drop-in of systemd's sleep.conf forbids every kind of system sleep; systemd-logind then answers `na` to CanSuspend,
and Steam hides « Veille » from its power menu when logind says so (to be seen on the console).

The file is ConsoleDeck's own (its name says so): written while the setting is on (the default), removed when it is turned
off or when ConsoleDeck is uninstalled. Nothing else in /etc/systemd is touched.

No reload is needed: systemd-logind reads sleep.conf and sleep.conf.d each time it is asked whether, or told to, sleep
(CanSuspend, Suspend…). No service is restarted by ConsoleDeck, never during a game. Steam may read the answer once when it
starts: « Veille » then goes at the next start of Steam (or of the console).
"""
import json
import os
from pathlib import Path

from . import proc

CONF = Path('/etc/systemd/sleep.conf.d/90-consoledeck-no-suspend.conf')
TEXT = ('# ConsoleDeck: this console does not come back from a system sleep; ConsoleDeck › Alimentation turns this off.\n'
        '[Sleep]\n'
        'AllowSuspend=no\n'
        'AllowHibernation=no\n'
        'AllowSuspendThenHibernate=no\n'
        'AllowHybridSleep=no\n')
BUSCTL = '/usr/bin/busctl'
ANSWERS = ('yes', 'no', 'na', 'challenge')


def present(path=CONF):
    try:
        return path.read_text() == TEXT
    except OSError:
        return False


def apply(on, path=CONF):
    """Writes the file (on) or removes it (off). {ok, on, changed, error}."""
    try:
        if on:
            if present(path):
                return {'ok': True, 'on': True, 'changed': False, 'error': ''}
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_name(path.name + '.tmp')
            tmp.write_text(TEXT)
            os.chmod(tmp, 0o644)
            os.replace(tmp, path)
            return {'ok': True, 'on': True, 'changed': True, 'error': ''}
        if path.exists() or path.is_symlink():
            path.unlink()
            try:
                path.parent.rmdir()          # only when empty: a folder made for this file alone goes with it
            except OSError:
                pass
            return {'ok': True, 'on': False, 'changed': True, 'error': ''}
        return {'ok': True, 'on': False, 'changed': False, 'error': ''}
    except OSError as exc:
        return {'ok': False, 'on': present(path), 'changed': False, 'error': f'{type(exc).__name__}: {exc}'[:200]}


def _run(argv, timeout=10):
    """(returncode, stdout, stderr) of a command, never raising (proc.run), with this module's default delay."""
    return proc.run(argv, env=None, timeout=timeout)


def can_suspend(run=_run):
    """systemd-logind's own answer to CanSuspend: 'yes', 'no', 'na', 'challenge', or '' when it cannot be asked."""
    code, out, _ = run([BUSCTL, 'call', 'org.freedesktop.login1', '/org/freedesktop/login1',
                        'org.freedesktop.login1.Manager', 'CanSuspend', '--json=short'])
    if code != 0:
        return ''
    try:
        answer = json.loads(out).get('data', [''])[0]
    except (ValueError, AttributeError, IndexError, TypeError):
        answer = out.strip().split()[-1].strip('"') if out.strip() else ''   # `s "na"` without --json
    return answer if answer in ANSWERS else ''


__all__ = ['ANSWERS', 'CONF', 'TEXT', 'apply', 'can_suspend', 'present']
