"""ConsoleDeck's own way to the console's sounds and to BC250 Nova, for the day Audio Loader or CSS
Loader no longer do it on Steam's new client. Prepared, OFF by default
(`console_sounds_own`, `nova_own`), and refused by the frontend while Audio Loader plays a pack / CSS Loader has Nova on.

Sounds (`sounds_plan`): what the frontend's patch of Steam's PlayAudioURL needs — the files of ~/homebrew/sounds/BC250 Console, its
`mappings` and `ignore` (pack.json) — and, only when asked (`link=True`), the link Audio Loader makes at its start,
~/.steam/steam/steamui/sounds_custom → ~/homebrew/sounds, made again for the console's user (Steam's new client replaces
its steamui folder). Nothing else is written.

Nova (`nova_plan`): the theme's style sheets as CSS Loader would inject them — theme.json's `inject`, plus the files of the
options chosen in config_USER.json (its `patches`) — each with the windows it goes to. Read only.
"""
import json
import os
from pathlib import Path

NAME = 'BC250 Console'
THEME = 'BC250 Nova'
CSS_MAX = 768 * 1024           # one style sheet
TOTAL_MAX = 4 * 1024 * 1024    # all of them
SAFE_FILE = set('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._- ')


def _plain(name):
    return isinstance(name, str) and 0 < len(name) <= 120 and set(name) <= SAFE_FILE and not name.startswith('.') and '/' not in name


def _read_json(path):
    try:
        raw = json.loads(Path(path).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None
    return raw if isinstance(raw, dict) else None


# ---- sounds ----------------------------------------------------------------------------------------------------------------

def sounds_link(home):
    return Path(home or '/nonexistent') / '.steam' / 'steam' / 'steamui' / 'sounds_custom'


def ensure_link(home, owner=None):
    """steamui/sounds_custom → ~/homebrew/sounds, as Audio Loader makes it. Never replaces a real folder or another link.
    Returns 'ok' (already right), 'made', or why not ('no-steamui', 'no-sounds', 'taken')."""
    link, target = sounds_link(home), Path(home or '/nonexistent') / 'homebrew' / 'sounds'
    if not link.parent.is_dir():
        return 'no-steamui'
    if not target.is_dir():
        return 'no-sounds'
    if link.is_symlink():
        try:
            return 'ok' if Path(os.readlink(link)) == target else 'taken'
        except OSError:
            return 'taken'
    if link.exists():
        return 'taken'
    try:
        os.symlink(target, link)
        if owner:
            os.chown(link, owner[0], owner[1], follow_symlinks=False)
    except OSError:
        return 'taken'
    return 'made'


def sounds_plan(home, owner=None, link=False):
    """{ok, files, mappings, ignore, link}: what the frontend's patch plays; link made only when `link`."""
    folder = Path(home or '/nonexistent') / 'homebrew' / 'sounds' / NAME
    pack = _read_json(folder / 'pack.json')
    if not pack or folder.is_symlink():
        return {'ok': False, 'error': 'no-pack'}
    try:
        files = sorted(p.name for p in folder.iterdir() if p.is_file() and not p.is_symlink() and p.suffix.lower() in ('.wav', '.ogg', '.mp3', '.m4a', '.flac'))
    except OSError:
        files = []
    mappings = {}
    for k, v in (pack.get('mappings') or {}).items() if isinstance(pack.get('mappings'), dict) else []:
        if _plain(k) and isinstance(v, list):
            picks = [x for x in v if _plain(x) and x in files]
            if picks:
                mappings[k] = picks[:8]
    ignore = [x for x in (pack.get('ignore') or []) if _plain(x)][:200] if isinstance(pack.get('ignore'), list) else []
    state = ensure_link(home, owner) if link else ('ok' if sounds_link(home).is_symlink() else 'absent')
    return {'ok': True, 'name': NAME, 'files': files[:400], 'mappings': mappings, 'ignore': ignore, 'link': state}


# ---- BC250 Nova --------------------------------------------------------------------------------------------------------------

def nova_files(theme, config):
    """[(file, [targets])] in CSS Loader's order: the theme's `inject`, then each option's chosen value (its default when the
    config does not say)."""
    out = []
    inject = theme.get('inject') if isinstance(theme.get('inject'), dict) else {}
    for f, targets in inject.items():
        if _plain(f) and isinstance(targets, list):
            out.append((f, [str(t) for t in targets if isinstance(t, str)][:12]))
    patches = theme.get('patches') if isinstance(theme.get('patches'), dict) else {}
    cfg = config if isinstance(config, dict) else {}
    for name, patch in patches.items():
        if not isinstance(patch, dict) or not isinstance(patch.get('values'), dict):
            continue
        chosen = cfg.get(name, patch.get('default'))
        files = patch['values'].get(chosen)
        if not isinstance(files, dict):
            continue
        for f, targets in files.items():
            if _plain(f) and isinstance(targets, list):
                out.append((f, [str(t) for t in targets if isinstance(t, str)][:12]))
    return out


def nova_plan(home):
    """{ok, version, sheets: [{file, targets, css}]}: BC250 Nova's sheets as chosen, read from ~/homebrew/themes."""
    folder = Path(home or '/nonexistent') / 'homebrew' / 'themes' / THEME
    theme = _read_json(folder / 'theme.json')
    if not theme or folder.is_symlink():
        return {'ok': False, 'error': 'no-theme'}
    config = _read_json(folder / 'config_USER.json') or {}
    sheets, total = [], 0
    for f, targets in nova_files(theme, config):
        p = folder / f
        try:
            if p.is_symlink() or not p.is_file() or p.stat().st_size > CSS_MAX:
                continue
            css = p.read_text(encoding='utf-8')
        except (OSError, UnicodeDecodeError):
            continue
        total += len(css)
        if total > TOTAL_MAX:
            break
        sheets.append({'file': f, 'targets': targets, 'css': css})
    return {'ok': bool(sheets), 'version': str(theme.get('version') or '')[:20], 'sheets': sheets,
            'nav_patch': 'REQUIRE_NAV_PATCH' in (theme.get('flags') or [])}


__all__ = ['ensure_link', 'nova_files', 'nova_plan', 'sounds_link', 'sounds_plan']
