"""A user unit of the session that fails at every start because its program is not
installed — gamescope-xbindkeys (CachyOS' gamescope session wants it; /usr/bin/xbindkeys is not there: « 203/EXEC ») — is
masked for the console's user, so it no longer shows as failed. Reversible: unmasked by ConsoleDeck as soon as its program
appears, or by `undo`. Only the units of QUIET, only when failed and their program missing; nothing system-wide."""
import os

from . import proc

QUIET = {'gamescope-xbindkeys.service': '/usr/bin/xbindkeys'}


_run = proc.run
_user = proc.user_systemctl


def tend(account, masked, run=_run, exists=os.path.exists):
    """One pass: masks a unit of QUIET that failed and whose program is missing; unmasks one ConsoleDeck masked whose
    program came back. `masked`: the units ConsoleDeck masked before (the state keeps them). Returns the new list."""
    masked = [u for u in (masked or []) if u in QUIET]
    for unit, program in QUIET.items():
        if unit in masked:
            if exists(program):
                code, _, _ = _user(account, ['unmask', unit], run, exists)
                if code == 0:
                    masked.remove(unit)
            continue
        if exists(program):
            continue
        code, out, _ = _user(account, ['is-failed', unit], run, exists)
        if out.strip() != 'failed':
            continue
        code, _, _ = _user(account, ['mask', unit], run, exists)
        if code == 0:
            _user(account, ['reset-failed', unit], run, exists)
            masked.append(unit)
    return masked


def undo(account, masked, run=_run, exists=os.path.exists):
    """Every unit ConsoleDeck masked, unmasked. Returns what stays masked (those that would not)."""
    left = []
    for unit in [u for u in (masked or []) if u in QUIET]:
        code, _, _ = _user(account, ['unmask', unit], run, exists)
        if code != 0:
            left.append(unit)
    return left


__all__ = ['QUIET', 'tend', 'undo']
