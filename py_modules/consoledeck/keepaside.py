"""What an update made through Decky Loader must not lose.

Decky Loader installs a plugin that is already there by uninstalling it first: the old backend's `_uninstall` runs, then the
new files are unpacked and the new backend starts (the store, DeckyHub, a zip, « Installer » of the Updates page when the
method is Decky's). ConsoleDeck's uninstall cleared its state, its logs, the VPN's settings and Pangolin's identifiers, the
notifications' history: an update looked like a first install, and Pangolin asked for its identifiers again.

Two cases:
- an update handed to Decky Loader by ConsoleDeck itself a short while ago (`decky_pending` in selfupdate.json): nothing is
  cleared and nothing set in the system is given back (the boot menu's delay, snapper's limits, the masked units): the next
  version takes them up as they are;
- any other uninstall (the store, DeckyHub, a zip, or a real uninstall): what was set in the system is given back as before,
  and the player's files are moved aside, root only, under /var/lib/consoledeck-kept/<time>. The next start takes them back
  if it comes within ten minutes; past that they are cleared (at the next start, and by a timer of systemd that clears them
  even when no ConsoleDeck starts again).
"""
import json
import os
import shutil
import subprocess
import time
from pathlib import Path

KEPT_DIR = Path('/var/lib/consoledeck-kept')
TAKE_BACK_S = 600            # a start within ten minutes takes the files back
PENDING_S = 900              # an update handed to Decky Loader within fifteen minutes is the one being installed
MANIFEST = 'manifest.json'


def update_pending(config_path, now=None):
    """True when ConsoleDeck handed an update to Decky Loader less than PENDING_S ago (selfupdate.json's decky_pending)."""
    now = time.time() if now is None else now
    try:
        cfg = json.loads(Path(config_path).read_text())
    except (OSError, ValueError):
        return False
    dp = cfg.get('decky_pending') if isinstance(cfg, dict) else None
    if not isinstance(dp, dict):
        return False
    try:
        at = float(dp.get('at') or 0)
    except (TypeError, ValueError):
        return False
    return at > 0 and -60 <= now - at <= PENDING_S


def _owner(path):
    try:
        st = os.lstat(path)
        return st.st_uid, st.st_gid
    except OSError:
        return None


def _chown_tree(path, owner):
    if not owner:
        return
    uid, gid = owner
    paths = [path]
    if os.path.isdir(path) and not os.path.islink(path):
        for root, dirs, files in os.walk(path):
            paths += [os.path.join(root, n) for n in dirs + files]
    for p in paths:
        try:
            os.lchown(p, uid, gid)
        except OSError:
            pass


def set_aside(items, root=None, now=None):
    """Moves each existing path of `items` ({label: path}) into root/<time>/<label>, root only (0700). Returns the folder,
    or None when there was nothing to keep. A path that cannot be moved is left where it is (never cleared here)."""
    now = time.time() if now is None else now
    present = {label: Path(p) for label, p in items.items() if p and os.path.lexists(p)}
    if not present:
        return None
    root = Path(root or KEPT_DIR)
    root.mkdir(parents=True, exist_ok=True)
    os.chmod(root, 0o700)
    stamp = time.strftime('%Y%m%d-%H%M%S', time.gmtime(now)) + f'-{os.getpid()}'
    folder = root / stamp
    folder.mkdir(mode=0o700)
    os.chmod(folder, 0o700)
    # the manifest first: an uninstall cut in the middle (Decky Loader stops a backend that takes too long) still knows
    # where each file moved so far goes back; a label whose file did not move is skipped at the start
    manifest = {'at': now, 'items': {}}
    for label, path in present.items():
        owner = _owner(path)
        manifest['items'][label] = {'path': str(path), 'owner': list(owner) if owner else None}
    (folder / MANIFEST).write_text(json.dumps(manifest))
    os.chmod(folder / MANIFEST, 0o600)
    for label, path in present.items():
        try:
            shutil.move(str(path), str(folder / label))
        except OSError:
            continue
    return folder


def _move_back(src, dst):
    """src over dst: a folder into a folder child by child, anything else replaces what is there."""
    if src.is_dir() and not src.is_symlink() and dst.is_dir() and not dst.is_symlink():
        for child in list(src.iterdir()):
            _move_back(child, dst / child.name)
        shutil.rmtree(src, ignore_errors=True)
        return
    if dst.is_dir() and not dst.is_symlink():
        shutil.rmtree(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(src), str(dst))


def _age(folder, now):
    try:
        return now - float(json.loads((folder / MANIFEST).read_text()).get('at') or 0)
    except (OSError, ValueError, AttributeError):
        try:
            return now - folder.stat().st_mtime
        except OSError:
            return float('inf')


def take_back(root=None, now=None, within=TAKE_BACK_S):
    """At the start: the newest folder kept less than `within` ago goes back where it was; every other one is cleared.
    Returns the labels taken back."""
    now = time.time() if now is None else now
    root = Path(root or KEPT_DIR)
    try:
        folders = sorted((f for f in root.iterdir() if f.is_dir()), key=lambda f: _age(f, now))
    except OSError:
        return []
    back = []
    for n, folder in enumerate(folders):
        age = _age(folder, now)
        if n == 0 and -60 <= age <= within:
            try:
                items = json.loads((folder / MANIFEST).read_text()).get('items') or {}
            except (OSError, ValueError):
                items = {}
            for label, item in items.items():
                src = folder / label
                if not os.path.lexists(src) or not isinstance(item, dict) or not item.get('path'):
                    continue
                dst = Path(item['path'])
                try:
                    _move_back(src, dst)
                except OSError:
                    continue
                owner = item.get('owner')
                _chown_tree(str(dst), tuple(owner) if owner else None)
                back.append(label)
        shutil.rmtree(folder, ignore_errors=True)
    try:
        root.rmdir()
    except OSError:
        pass
    return back


def purge_later(folder, after=TAKE_BACK_S + 300, run=None):
    """A timer of systemd that clears the folder even when no ConsoleDeck starts again (a real uninstall). True when set."""
    if not folder:
        return False
    run = run or subprocess.run
    try:
        r = run(['systemd-run', '--quiet', '--collect', f'--on-active={int(after)}', '--timer-property=AccuracySec=30s',
                 'rm', '-rf', '--', str(folder)], capture_output=True, timeout=3)
        return r.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False
