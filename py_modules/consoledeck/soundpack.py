"""The console's sound pack (the design charter's sounds by level): the console's own interface sounds, an Audio Loader pack
built from the two notes of its boot video. The guide (BC250-Console) cannot publish audio, so ConsoleDeck carries the
pack (py_modules/consoledeck/sounds/BC250 Console, generated WAV files) and puts it
in place on demand from the page « Son »:

  - `status(home)`: whether ~/homebrew/sounds/BC250 Console is absent, older than the one carried, or the same, and whether Audio
    Loader has it selected (its config.json, selected_pack);
  - `install(home, owner)`: copies the pack into a fresh folder beside the old one, swaps the two, and selects it
    in Audio Loader's config.json (its other choices kept). The files belong to the console's user, not to root;
  - `refresh(home, owner)`: at ConsoleDeck's start, a pack of ours already there and older than the one carried is
    brought up to date; nothing is installed nor selected that the player did not ask for.

Audio Loader reads its config.json at its own start only: the page then tells its running frontend about the new pack
and the choice (soundPage.tsx), so the sounds change at once.
"""
import hashlib
import json
import os
import shutil
from pathlib import Path

from . import proc

NAME = 'BC250 Console'
CARRIED = Path(__file__).resolve().parent / 'sounds' / NAME
SERIAL = '6d1f0c2e'          # ends the pack's id (pack.json) in every version: how a copy under another folder's name is ours
CONFIG_DEFAULTS = {'selected_pack': 'Default', 'selected_music': 'None', 'sound_volume': 1, 'music_volume': 0.5, 'legacy_enabled': False}


def _files(folder):
    try:
        return sorted(p.name for p in Path(folder).iterdir() if p.is_file() and not p.is_symlink())
    except OSError:
        return []


def digest(folder):
    """One SHA-256 over the names and contents of a pack's files (its sounds and pack.json; a note beside them, *.md, is
    not part of what Audio Loader plays); '' when the folder holds none."""
    h = hashlib.sha256()
    names = [name for name in _files(folder) if not name.lower().endswith('.md')]
    for name in names:
        h.update(name.encode() + b'\0')
        h.update((Path(folder) / name).read_bytes())
        h.update(b'\0')
    return h.hexdigest() if names else ''


def _version(folder):
    try:
        return str(json.loads((Path(folder) / 'pack.json').read_text(encoding='utf-8')).get('version') or '')[:20]
    except (OSError, ValueError, AttributeError):
        return ''


def _sounds(home):
    return Path(home or '/nonexistent') / 'homebrew' / 'sounds'


def _config(home):
    try:
        raw = json.loads((_sounds(home) / 'config.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    return raw if isinstance(raw, dict) else None


def status(home, carried=CARRIED):
    """{state: absent | old | current, selected, loader, version, installed_version}. `loader`: Audio Loader is there."""
    there = _sounds(home) / NAME
    if there.is_symlink() or not there.is_dir():
        state = 'absent'
    else:
        state = 'current' if digest(there) == digest(carried) else 'old'
    cfg = _config(home) or {}
    loader = (Path(home or '/nonexistent') / 'homebrew' / 'plugins' / 'SDH-AudioLoader').is_dir()
    return {'state': state, 'selected': cfg.get('selected_pack') == NAME, 'loader': loader,
            'version': _version(carried), 'installed_version': _version(there) if state != 'absent' else ''}


def _own(path, owner):
    if owner:
        try:
            os.chown(path, owner[0], owner[1], follow_symlinks=False)
        except OSError:
            pass


def _put(home, owner, carried):
    """The carried pack into ~/homebrew/sounds/BC250 Console: a new folder beside it, then the swap. Refuses a link in the way."""
    sounds = _sounds(home)
    if not digest(carried):
        raise ValueError('carried pack missing')
    sounds.mkdir(parents=True, exist_ok=True)
    _own(sounds, owner)
    if sounds.is_symlink():
        raise ValueError('sounds folder is a link')
    there, new, old = sounds / NAME, sounds / f'.{NAME}.new', sounds / f'.{NAME}.old'
    for p in (there, new, old):
        if p.is_symlink():
            raise ValueError(f'{p.name} is a link')
    for p in (new, old):
        if p.exists():
            shutil.rmtree(p)
    new.mkdir()
    for name in _files(carried):
        shutil.copyfile(carried / name, new / name)
        _own(new / name, owner)
    _own(new, owner)            # last: nobody else puts a link in it while root copies
    if digest(new) != digest(carried):
        shutil.rmtree(new)
        raise ValueError('copy differs')
    if there.exists():
        os.replace(there, old)
    os.replace(new, there)
    if old.exists():
        shutil.rmtree(old)


def install(home, owner=None, carried=CARRIED):
    """Puts the carried pack in place (or brings it up to date) and selects it in Audio Loader's config.json."""
    try:
        if status(home, carried)['state'] != 'current':
            _put(home, owner, carried)
        cfg = {**CONFIG_DEFAULTS, **(_config(home) or {}), 'selected_pack': NAME}
        proc.write_whole(_sounds(home) / 'config.json', json.dumps(cfg, ensure_ascii=False), owner=owner)
    except (OSError, ValueError) as e:
        return {'ok': False, 'error': str(e)[:200], **status(home, carried)}
    return {'ok': True, **status(home, carried)}


def _former(home):
    """The folders of ~/homebrew/sounds that hold our pack under another name (an earlier version's)."""
    out = []
    try:
        folders = sorted(p for p in _sounds(home).iterdir() if p.name != NAME and not p.name.startswith('.') and p.is_dir() and not p.is_symlink())
    except OSError:
        return out
    for p in folders:
        try:
            pack = json.loads((p / 'pack.json').read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        if isinstance(pack, dict) and str(pack.get('id') or '').endswith(f'-{SERIAL}'):
            out.append((p, {p.name, str(pack.get('name') or '')}))
    return out


def move(home, owner=None, carried=CARRIED):
    """Our pack under a former name becomes this one: the carried pack put in place, Audio Loader's choice followed when it was
    ours, the former folder taken away last. True when something moved."""
    former = _former(home)
    if not former:
        return False
    try:
        if status(home, carried)['state'] != 'current':
            _put(home, owner, carried)
        cfg = _config(home)
        if cfg and any(cfg.get('selected_pack') in names for _, names in former):
            proc.write_whole(_sounds(home) / 'config.json', json.dumps({**cfg, 'selected_pack': NAME}, ensure_ascii=False), owner=owner)
        for folder, _ in former:
            shutil.rmtree(folder)
    except (OSError, ValueError):
        return False
    return True


def refresh(home, owner=None, carried=CARRIED):
    """At ConsoleDeck's start: a pack of ours already there but older is brought up to date; True when it was."""
    if move(home, owner, carried):
        return True
    if status(home, carried)['state'] != 'old':
        return False
    try:
        _put(home, owner, carried)
    except (OSError, ValueError):
        return False
    return True


__all__ = ['CARRIED', 'NAME', 'digest', 'install', 'move', 'refresh', 'status']
