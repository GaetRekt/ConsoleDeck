"""Decky Ludusavi's own notifications, quiet while ConsoleDeck copies the saves.

Decky Ludusavi (decky-ludusavi, a plugin of the Decky store) draws its own toasts, in English and through Decky's logo:
« Ludusavi Backup Complete - <game> », « New game detected. Open Ludusavi to configure. ». Once ConsoleDeck copies the
saves itself (savekeep.py) and says it in French through the console's one queue, those are a second voice for the same
thing. Its setting « Auto-Sync Notifications » (`auto_backup_toast_enabled`) turns them off; it had been turned off by
hand on a BC-250. ConsoleDeck now does it itself, through Decky Ludusavi's own `set_config` (called by the frontend:
ludusaviQuiet.ts), and keeps a copy of what was there:

- ConsoleDeck manages the saves (Ludusavi's Flatpak is installed) and the setting is on: it is turned off, its value of
  before kept in ConsoleDeck's state (`ludusavi_toasts`: {before, at}). Only once: a player who turns it on again in
  Decky Ludusavi's panel afterwards keeps it on.
- ConsoleDeck stops managing them (Ludusavi's Flatpak gone): the value of before is given back, when the setting is
  still the one ConsoleDeck left; then the copy is forgotten.
- ConsoleDeck uninstalled: `restore_file` writes the value of before into Decky Ludusavi's settings file (its frontend
  is gone with ConsoleDeck's, nothing else can call it), under the same condition.

Nothing here calls anything: the decisions only, run by the tests.
"""
import json
import time
from pathlib import Path

from . import proc

PLUGIN = 'Decky Ludusavi'
KEY = 'auto_backup_toast_enabled'
SETTINGS = Path('settings', 'decky-ludusavi', 'settings.json')     # under Decky's folder (~/homebrew)


def plan(managing, current, record):
    """What to set now: {'set': value} or {} (nothing). `current`: the setting as Decky Ludusavi gives it (None when it
    was never written: its default turns the toasts on). `record`: ConsoleDeck's copy, {} when it changed nothing."""
    record = record if isinstance(record, dict) else {}
    if managing:
        if 'before' in record or current is False:
            return {}
        return {'set': False}
    if 'before' in record and current is False:
        return {'set': record['before'] is not False}
    return {}


def commit(record, managing, before, now, clock=time.time):
    """ConsoleDeck's copy after Decky Ludusavi took `now` (it had `before`): kept when ConsoleDeck turned the toasts off,
    forgotten once it gave them back."""
    record = dict(record) if isinstance(record, dict) else {}
    if managing and now is False and 'before' not in record:
        return {'before': before is not False, 'at': int(clock())}
    if not managing and 'before' in record:
        return {}
    return record


def restore_file(home, record):
    """At ConsoleDeck's uninstall: the value of before written back into Decky Ludusavi's settings file, when ConsoleDeck
    had turned the toasts off and they are still off. True when written. The file keeps its owner and its other keys."""
    if not isinstance(record, dict) or 'before' not in record or not home:
        return False
    path = Path(home, 'homebrew', SETTINGS)
    try:
        st = path.stat()
        data = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return False
    if not isinstance(data, dict) or data.get(KEY) is not False:
        return False
    data[KEY] = record['before'] is not False
    try:
        proc.write_whole(path, json.dumps(data, indent=4, ensure_ascii=False), mode=st.st_mode & 0o777, owner=(st.st_uid, st.st_gid))
    except OSError:
        return False
    return True


__all__ = ['KEY', 'PLUGIN', 'SETTINGS', 'commit', 'plan', 'restore_file']
