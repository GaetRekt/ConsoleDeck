"""« Faire de la place », in the Storage card: the installed games not started for `space_months` months, the
biggest first, with what is known of their saves. Read only: ConsoleDeck never deletes a file. The uninstall goes through
Steam's own wizard (a Steam game) or GameDeck's `uninstall_game` (a GameDeck game), both started by the frontend.

- Steam: every appmanifest_*.acf of every library (storage.py): `LastPlayed`, `SizeOnDisk`. A game never started counts
  from its `LastUpdated`. Steam's own tools (Proton, the runtimes, the redistributables) are left out.
- GameDeck: its library, read by the frontend from GameDeck's own `get_library` (when GameDeck is there), with the last
  time played Steam keeps for its shortcut; a size GameDeck does not give is measured here (read only, bounded).
- Saves: the Steam Cloud when Steam's userdata says the game keeps files there (remotecache.vdf), and Ludusavi's preview
  (`ludusavi backup --preview --api <game>`, as the console's user, when its Flatpak is installed) — « saved », « changed
  since the last backup », « never backed up », « no save found », or « unknown ».
"""
import json
import os
import re
import time
from pathlib import Path

from . import proc, storage, updates

MONTHS = (1, 3, 6, 12)
MONTH_S = 30.44 * 86400
LIMIT = 40
TOOLS = re.compile(r'^(proton\b|steam linux runtime|steamworks common redistributables|steamvr\b)', re.I)
TOOL_IDS = {228980, 1070560, 1391110, 1628350, 1493710, 2180100, 1826330, 1161040, 2348590, 3658110, 4183110}
LUDUSAVI_APP = 'com.github.mtkennerly.ludusavi'
FLATPAK = '/usr/bin/flatpak'
MEASURE_MAX_FILES = 300_000
_COUNT = re.compile(r'^\s*"([^"]+)"\s*$')


def cutoff(months, now=None):
    months = months if months in MONTHS else 3
    return (time.time() if now is None else now) - months * MONTH_S


def steam_games(libraries, before):
    """[{key, kind: 'steam', appid, name, size, last_played, library}] of the Steam games not started since `before`."""
    rows = []
    for lib in libraries:
        try:
            manifests = sorted(Path(lib, 'steamapps').glob('appmanifest_*.acf'))
        except OSError:
            continue
        for acf in manifests:
            try:
                info = storage.parse_acf(acf.read_text(errors='replace'))
                appid, size = int(info.get('appid') or 0), int(info.get('SizeOnDisk') or 0)
                played, updated = int(info.get('LastPlayed') or 0), int(info.get('LastUpdated') or 0)
            except (OSError, ValueError):
                continue
            name = info.get('name') or info.get('installdir') or str(appid)
            if appid <= 0 or size <= 0 or appid in TOOL_IDS or TOOLS.match(name):
                continue
            if (played or updated) >= before:
                continue
            rows.append({'key': f'steam:{appid}', 'kind': 'steam', 'appid': appid, 'name': name, 'size': size,
                         'last_played': played, 'library': lib})
    return rows


def measure(folder, max_files=MEASURE_MAX_FILES):
    """The room a folder takes on the disk (its blocks), links not followed; 0 when it is not a folder. Stops counting
    after `max_files` entries (the size found so far is given)."""
    try:
        if not os.path.isabs(folder) or not os.path.isdir(folder) or os.path.realpath(folder) == '/':
            return 0
    except (OSError, TypeError, ValueError):
        return 0
    total, seen, todo = 0, 0, [folder]
    while todo and seen < max_files:
        try:
            with os.scandir(todo.pop()) as it:
                for entry in it:
                    seen += 1
                    try:
                        st = entry.stat(follow_symlinks=False)
                    except OSError:
                        continue
                    total += getattr(st, 'st_blocks', 0) * 512 or st.st_size
                    if entry.is_dir(follow_symlinks=False):
                        todo.append(entry.path)
        except OSError:
            continue
    return total


def gamedeck_games(rows, before, measure=measure):
    """GameDeck's games as the frontend gives them: [{id, title, size?, dir?, last_played?, installed_at?}]. Kept when
    not started since `before` (a game never started counts from its install, when GameDeck says it)."""
    out = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        gid = ''.join(ch for ch in str(row.get('id') or '') if ch.isalnum() or ch in '-_.:')[:80]
        name = ''.join(ch for ch in str(row.get('title') or '') if ch.isprintable()).strip()[:120]
        if not gid or not name:
            continue
        try:
            played, installed = int(row.get('last_played') or 0), int(row.get('installed_at') or 0)
            size = int(row.get('size') or 0)
        except (TypeError, ValueError):
            continue
        if (played or installed) >= before:
            continue
        if size <= 0:
            size = measure(str(row.get('dir') or ''))
        if size <= 0:
            continue
        # its catalogue entry, for GameDeck's question about its saves before the uninstall
        catalog = ''.join(ch for ch in str(row.get('catalog') or '') if ch.isalnum() or ch in '-_.:')[:120]
        # where its saves may be — its prefix and its shortcuts' compatdata (savekeep.prefixes_of)
        ids = []
        for i in row.get('ids') or [] if isinstance(row.get('ids'), list) else []:
            try:
                n = int(i)
            except (TypeError, ValueError):
                continue
            if 0 < n < 2 ** 32 and n not in ids:
                ids.append(n)
        prefix = str(row.get('prefix') or '')[:500] if isinstance(row.get('prefix'), str) else ''
        out.append({'key': f'gamedeck:{gid}', 'kind': 'gamedeck', 'id': gid, 'name': name, 'size': size, 'last_played': played, 'catalog': catalog,
                    'ids': ids[:8], 'prefix': prefix})
    return out


def listing(home, months, gamedeck=None, now=None, measure=measure):
    before = cutoff(months, now)
    rows = steam_games(storage.library_paths(home), before) + gamedeck_games(gamedeck or [], before, measure)
    rows.sort(key=lambda r: r['size'], reverse=True)
    return {'games': rows[:LIMIT], 'total': sum(r['size'] for r in rows), 'count': len(rows), 'months': months if months in MONTHS else 3}


# ---- the saves -------------------------------------------------------------------------------------------------------------

def userdata_dirs(home):
    out = []
    for root in storage.steam_roots(home):
        base = Path(root) / 'userdata'
        try:
            out += [p for p in sorted(base.iterdir()) if p.name.isdigit() and p.name != '0']
        except OSError:
            continue
    return out


def steam_cloud(home, appid):
    """{state: 'yes' | 'no' | 'unknown', files}: whether Steam keeps files of this game in its Cloud for the console's
    account (userdata/<account>/<appid>/remotecache.vdf lists them)."""
    users = userdata_dirs(home)
    if not users:
        return {'state': 'unknown', 'files': 0}
    files = 0
    for user in users:
        try:
            text = (user / str(int(appid)) / 'remotecache.vdf').read_text(errors='replace')
        except (OSError, ValueError):
            continue
        depth = 0
        for line in text.splitlines():
            s = line.strip()
            if s == '{':
                depth += 1
            elif s == '}':
                depth -= 1
            elif depth == 1 and _COUNT.match(line):
                files += 1               # a name alone at the first level opens the block of one file
    return {'state': 'yes' if files else 'no', 'files': files}


def ludusavi_installed(account, exists=os.path.exists):
    places = ['/var/lib/flatpak/app/' + LUDUSAVI_APP]
    if account:
        places.append(os.path.join(account['home'], '.local/share/flatpak/app', LUDUSAVI_APP))
    return exists(FLATPAK) and any(exists(p) for p in places)


def _run(argv, timeout=120, env=None):
    """(returncode, stdout, stderr) of a command, never raising (proc.run), with this module's default delay."""
    return proc.run(argv, env=env, timeout=timeout)


def ludusavi_argv(*args):
    return [FLATPAK, 'run', '--command=ludusavi', LUDUSAVI_APP, '--try-manifest-update', *args]


def ludusavi_title(account, appid, run=_run, exists=os.path.exists):
    """Ludusavi's own name of a Steam game (`find --api --steam-id`); '' when it does not know it."""
    built = updates.as_user(account, ludusavi_argv('find', '--api', '--backup', '--steam-id', str(int(appid))), exists)
    if not built:
        return ''
    code, out, _ = run(built[0], env=built[1])
    try:
        names = list((json.loads(out).get('games') or {}).keys()) if code == 0 else []
    except (ValueError, AttributeError):
        names = []
    return names[0] if names else ''


def read_preview(out):
    """Ludusavi's answer for one game: 'saved' (the backup is up to date), 'changed' (the saves changed since the last
    backup), 'new' (never backed up), 'none' (no save found), 'ignored' (turned off in Ludusavi), 'unknown'."""
    try:
        data = json.loads(out)
    except (ValueError, TypeError):
        return 'unknown'
    if not isinstance(data, dict) or (data.get('errors') or {}).get('unknownGames'):
        return 'unknown'
    games = data.get('games') or {}
    if not games:
        return 'none'
    game = next(iter(games.values())) or {}
    if game.get('decision') == 'Ignored':
        return 'ignored'
    if not game.get('files') and not game.get('registry'):
        return 'none'
    return {'Same': 'saved', 'Different': 'changed', 'New': 'new'}.get(game.get('change'), 'unknown')


def ludusavi_state(account, name, appid=0, run=_run, exists=os.path.exists):
    """{state, name}: the preview of a backup of one game (nothing is written). 'missing' without Ludusavi's Flatpak."""
    if not ludusavi_installed(account, exists):
        return {'state': 'missing', 'name': ''}
    title = (ludusavi_title(account, appid, run, exists) if appid else '') or name
    built = updates.as_user(account, ludusavi_argv('backup', '--preview', '--api', title), exists)
    if not built:
        return {'state': 'unknown', 'name': title}
    code, out, _ = run(built[0], env=built[1])
    return {'state': read_preview(out) if out.strip() else 'unknown', 'name': title}


def _epoch(when):
    """« 2026-12-08T17:44:20.275275285Z » (Ludusavi's time, nanoseconds) as seconds since the epoch; 0 when unreadable."""
    import datetime
    m = re.match(r'^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$', str(when or '').strip())
    if not m:
        return 0
    zone = m.group(2) or 'Z'
    zone = '+00:00' if zone == 'Z' else (zone if ':' in zone else zone[:3] + ':' + zone[3:])
    try:
        return int(datetime.datetime.fromisoformat(m.group(1) + zone).timestamp())
    except ValueError:
        return 0


def read_backups(out):
    """Ludusavi's `backups --api`: {game's name in Ludusavi: the time of its newest backup}."""
    try:
        games = (json.loads(out) or {}).get('games') or {}
    except (ValueError, TypeError, AttributeError):
        return {}
    found = {}
    for name, game in games.items() if isinstance(games, dict) else []:
        times = [_epoch(b.get('when')) for b in (game or {}).get('backups') or [] if isinstance(b, dict)]
        times = [t for t in times if t]
        if times and isinstance(name, str):
            found[name[:200]] = max(times)
    return found


def ludusavi_backups(account, run=_run, exists=os.path.exists):
    """Every game Ludusavi keeps a copy of, with the time of the newest, in one call (it reads its
    backup folder; nothing is written, no game is scanned). None without Ludusavi or when it does not answer."""
    if not ludusavi_installed(account, exists):
        return None
    built = updates.as_user(account, [FLATPAK, 'run', '--command=ludusavi', LUDUSAVI_APP, 'backups', '--api'], exists)
    if not built:
        return None
    code, out, _ = run(built[0], env=built[1])
    if code != 0 and not out.strip():
        return None
    return read_backups(out)


__all__ = ['LIMIT', 'MONTHS', 'cutoff', 'gamedeck_games', 'listing', 'ludusavi_argv', 'ludusavi_installed', 'ludusavi_state',
           'ludusavi_backups', 'ludusavi_title', 'measure', 'read_backups', 'read_preview', 'steam_cloud', 'steam_games', 'userdata_dirs']
