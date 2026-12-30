"""The copies of the games' saves, made by ConsoleDeck with Ludusavi (3
games copied out of 40 found, decky-ludusavi copying only when a game it knows ends).

- When. A first copy of every game Ludusavi finds, during the rest (« Repos »): nobody plays, the console is quiet. Then
  one after each installation — a new Steam game (its appmanifest) or a new non-Steam shortcut (GameDeck, ROMDeck): the
  list of installed games is compared with the one of the last copy, and the copy waits until the list has stayed the
  same for SETTLE seconds without a game (an install that ends adds its shortcut, then its pictures). Then once a day at
  rest, for the games played outside decky-ludusavi's list. Never during a game.
- How. Ludusavi's Flatpak, as the console's user (never root): `backup --preview --api` first (nothing written: how
  much would be copied), then `backup --force --api`, under `nice` and `ionice -c3`. Ludusavi copies only what changed
  since its last copy. Nothing is copied when the disk would keep less than RESERVE free after it.
- What is said. The result goes to the console's one queue of notifications (the frontend): `info` when copies were made
  (« Parties copiées »), `error` when Ludusavi failed or the room was missing; nothing when nothing changed.
- What is known of one game (the page Stockage): `ludusavi backup --preview --api <title>` tells apart a game Ludusavi
  knows without any save yet (« Pas encore de partie ») and a game it does not know at all, whose folder of saves no rule
  covers (« Dossier de sauvegarde non couvert ») — freeroom.read_preview.
"""
import json
import os
import re
import signal
import subprocess
import time
import unicodedata
from pathlib import Path

from . import freeroom, storage, tidy, updates

SETTLE = 120                 # the installed list unchanged this long (and no game) before the copy after an install
DAILY = 24 * 3600            # at rest, a copy at most once a day
RETRY = 3600                 # after a failure, an hour before trying again
RESERVE = 2 * 1024 ** 3      # never copy when less than this would stay free on the disk of the copies
TIMEOUT = 30 * 60            # one copy never runs longer
POLL = 2.0                   # how often a stoppable preview looks whether a game started
NICE = ('/usr/bin/nice', '-n', '10')
IONICE = ('/usr/bin/ionice', '-c', '3')


def installed_signature(home, libraries=None, shortcuts=None):
    """The installed games, as a short list of ids: Steam's fully installed games (appmanifest_*.acf with the « fully
    installed » flag) and the non-Steam shortcuts' ids. Only their identity, never a time: playing changes nothing."""
    ids = set()
    for lib in (storage.library_paths(home) if libraries is None else libraries):
        try:
            manifests = list(Path(lib, 'steamapps').glob('appmanifest_*.acf'))
        except OSError:
            continue
        for acf in manifests:
            try:
                info = storage.parse_acf(acf.read_text(errors='replace'))
                if int(info.get('StateFlags') or 0) & 4:
                    ids.add(f"steam:{int(info.get('appid') or 0)}")
            except (OSError, ValueError):
                continue
    for row in (tidy.read_shortcuts(home) if shortcuts is None else shortcuts):
        if row.get('appid'):
            ids.add(f"shortcut:{int(row['appid'])}")
    return sorted(ids)


def due(record, signature, seen, now, resting, quiet, installed=True):
    """Why a copy is due now ('' when it is not): 'first' (never made: at rest only), 'install' (the installed games
    changed since the last copy, stable for SETTLE seconds, no game), 'daily' (at rest, a day after the last one).
    `seen`: (signature, since when it is so). After a failure (or a lack of room), not before RETRY."""
    if not installed or not quiet:
        return ''
    record = record or {}
    last = int(record.get('at') or 0)
    if record.get('result') in ('failed', 'space') and now - last < RETRY:
        return ''
    if not record.get('first'):
        return 'first' if resting else ''
    sig, since = seen if seen else (None, now)
    if signature != record.get('sig') and sig == signature and now - since >= SETTLE:
        return 'install'
    if resting and now - last >= DAILY:
        return 'daily'
    return ''


def _argv(*args, exists=os.path.exists):
    lead = [*NICE] if exists(NICE[0]) else []
    lead += [*IONICE] if exists(IONICE[0]) else []
    return [*lead, freeroom.FLATPAK, 'run', '--command=ludusavi', freeroom.LUDUSAVI_APP, *args]


def read_run(out):
    """Ludusavi's answer to `backup --api` (or its preview): {games, bytes, copied, failed}; None when unreadable.
    `copied`: the games new or changed since the last copy; `failed`: the games it could not copy."""
    try:
        data = json.loads(out)
    except (ValueError, TypeError):
        return None
    if not isinstance(data, dict) or not isinstance(data.get('overall'), dict):
        return None
    o = data['overall']
    changed = o.get('changedGames') or {}
    errors = data.get('errors') if isinstance(data.get('errors'), dict) else {}
    failed = []
    games = data.get('games') or {}
    for name, game in games.items() if isinstance(games, dict) else []:
        files = (game or {}).get('files') if isinstance(game, dict) else None
        if isinstance(files, dict) and any(isinstance(f, dict) and f.get('failed') for f in files.values()):
            failed.append(str(name)[:120])
    if errors.get('someGamesFailed') and not failed:
        failed.append('')            # Ludusavi says some failed without naming them
    return {'games': int(o.get('totalGames') or 0), 'bytes': int(o.get('totalBytes') or 0),
            'copied': int(changed.get('new') or 0) + int(changed.get('different') or 0), 'failed': failed[:20]}


def backup_path(account):
    """Where Ludusavi copies to (its config.yaml in the Flatpak's folder), ~/ludusavi-backup when not said."""
    home = (account or {}).get('home') or ''
    conf = Path(home, '.var/app', freeroom.LUDUSAVI_APP, 'config/ludusavi/config.yaml')
    try:
        in_backup = False
        for line in conf.read_text(errors='replace').splitlines():
            if not line.startswith(' '):
                in_backup = line.strip() == 'backup:'
            elif in_backup and line.strip().startswith('path:'):
                path = line.split(':', 1)[1].strip().strip('"\'')
                if path.startswith('/'):
                    return path
    except OSError:
        pass
    return os.path.join(home, 'ludusavi-backup') if home else ''


def free_room(path, statvfs=os.statvfs):
    """The free bytes of the disk `path` lies on (its nearest existing parent); None when unreadable."""
    p = Path(path or '/')
    while not p.exists() and p != p.parent:
        p = p.parent
    try:
        st = statvfs(str(p))
        return st.f_bavail * st.f_frsize
    except OSError:
        return None


def run_until(argv, timeout=TIMEOUT, env=None, stop=None, poll=POLL):
    """(returncode, stdout, stderr) of `argv` like freeroom._run, but given up as soon as `stop()` says so (looked at every
    `poll` seconds): the command and everything it started (its own process group: runuser, nice, flatpak, bwrap, which
    takes Ludusavi with it) are killed, and the answer is (None, '', 'stopped'). (-1, '', why) when it could not run or
    took longer than `timeout`."""
    try:
        p = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, text=True,
                             env=env, start_new_session=True)
    except (OSError, subprocess.SubprocessError) as exc:
        return -1, '', str(exc)
    deadline = time.monotonic() + timeout
    why = ''
    while True:
        try:
            out, err = p.communicate(timeout=max(0.01, min(poll, deadline - time.monotonic())))
            return p.returncode, out, err
        except subprocess.TimeoutExpired:
            pass
        if stop is not None and stop():
            why = 'stopped'
        elif time.monotonic() >= deadline:
            why = f'timed out after {timeout} s'
        if why:
            try:
                os.killpg(p.pid, signal.SIGKILL)
            except OSError:
                pass
            p.communicate()
            return (None, '', why) if why == 'stopped' else (-1, '', why)


def copy_all(account, run=freeroom._run, exists=os.path.exists, statvfs=os.statvfs, stop=None, run_stoppable=run_until):
    """A copy of every game Ludusavi finds, as the console's user: the preview, the room checked, then the copy.
    {result: 'ok'|'failed'|'space'|'missing'|'stopped', games, bytes, copied, failed, error}.
    `stop` (a game started): the preview, which only reads and hashes every folder of saves, is given up at once
    and the copy is not started ('stopped': nothing written, tried again after the game). The copy itself, once started,
    is never killed: Ludusavi rewrites a game's folder of copies in place, a copy cut in the middle could leave it broken."""
    if not freeroom.ludusavi_installed(account, exists):
        return {'result': 'missing'}
    built = updates.as_user(account, _argv('backup', '--preview', '--api', exists=exists), exists)
    if not built:
        return {'result': 'failed', 'error': 'runuser'}
    if stop is None:
        code, out, err = run(built[0], timeout=TIMEOUT, env=built[1])
    else:
        code, out, err = run_stoppable(built[0], timeout=TIMEOUT, env=built[1], stop=stop)
    if (stop is not None and code is None) or (stop is not None and stop()):
        return {'result': 'stopped'}
    plan = read_run(out)
    if plan is None:
        return {'result': 'failed', 'error': (err or out or f'code {code}').strip()[-300:]}
    room = free_room(backup_path(account), statvfs)
    if room is not None and room - plan['bytes'] < RESERVE:
        return {'result': 'space', 'games': plan['games'], 'bytes': plan['bytes'], 'copied': 0, 'failed': [], 'free': room}
    built = updates.as_user(account, _argv('backup', '--force', '--api', exists=exists), exists)
    code, out, err = run(built[0], timeout=TIMEOUT, env=built[1])
    done = read_run(out)
    if done is None:
        return {'result': 'failed', 'error': (err or out or f'code {code}').strip()[-300:]}
    return {'result': 'failed' if done['failed'] else 'ok', **done}


class SaveKeeper:
    """The copies made at the right moments; `record` (the state file's 'saves') says what the last one did."""

    def __init__(self, account, home, record=None, log=lambda msg: None, copy=copy_all,
                 signature=installed_signature, clock=time.time, stop=None):
        self.account, self.home = account, home
        self.record = dict(record or {})
        self.log, self.copy, self.signature, self.clock = log, copy, signature, clock
        self.stop = stop             # says a game started: the copy is given up before it writes (copy_all)
        self.seen = None             # (signature, since when)
        self.running = False

    def look(self):
        """The installed games now, and since when they are so (read once a minute, without a game)."""
        sig = self.signature(self.home)
        if not self.seen or self.seen[0] != sig:
            self.seen = (sig, self.clock())
        return sig

    def why(self, resting, quiet):
        """Why a copy is due now ('' when not)."""
        if self.running or not quiet:
            return ''
        installed = freeroom.ludusavi_installed(self.account)
        if not installed:
            return ''
        sig = self.look()
        return due(self.record, sig, self.seen, self.clock(), resting, quiet, installed)

    def run(self, why):
        """One copy (blocking: in a thread). Returns the record; who asked keeps it, back in its own thread. None when a
        game started before anything was written: the record stays the one of before, the copy is due again after the
        game."""
        self.running = True
        try:
            sig = self.seen[0] if self.seen else self.signature(self.home)
            r = self.copy(self.account, stop=self.stop) if self.stop is not None else self.copy(self.account)
        finally:
            self.running = False
        if r.get('result') == 'stopped':
            self.log(f'saves copy ({why}) given up: a game started')
            return None
        now = int(self.clock())
        record = {**self.record, 'at': now, 'why': why, 'result': r.get('result', 'failed'),
                  **{k: r[k] for k in ('games', 'bytes', 'copied', 'failed', 'error', 'free') if k in r}}
        for k in ('games', 'bytes', 'copied', 'failed', 'error', 'free'):
            if k not in r:
                record.pop(k, None)
        if record['result'] == 'ok':
            record['sig'] = sig
            record['done_at'] = now          # the last copy that went through (« Dernière copie : le … » on Stockage)
            record.setdefault('first', now)
        self.record = record
        self.log(f"saves copied ({why}): {record['result']}, {record.get('copied', 0)} of {record.get('games', 0)} games")
        return record


def game_key(name):
    """A game's name as Ludusavi may know it: GameDeck's « Call of Duty 2 · CB Launcher » is « Call of Duty 2 »."""
    return str(name or '').split(' · ')[0].strip()[:200]


MAX_TITLES = 200


def known_titles(account, games, run=freeroom._run, exists=os.path.exists):
    """{key: Ludusavi's title, '' when it does not know the game} for the games of the page Stockage, in ONE call of
    Ludusavi's batch API (`ludusavi api`, findTitle; about a second for all, where a preview per game took one each).
    A game it knows without a copy has no save yet; one it does not know is not covered (no rule names its folder).
    `games`: [{key, name, appid, steam}]. None without Ludusavi or when it does not answer."""
    if not freeroom.ludusavi_installed(account, exists):
        return None
    games = [g for g in games or [] if isinstance(g, dict) and str(g.get('key') or '')][:MAX_TITLES]
    if not games:
        return {}
    requests = []
    for g in games:
        name = game_key(g.get('name'))
        ask = {'names': [name] if name else [], 'normalized': True}
        try:
            appid = int(g.get('appid') or 0)
        except (TypeError, ValueError):
            appid = 0
        if appid > 0 and g.get('steam') is True:
            ask['steamId'] = appid
        requests.append({'findTitle': ask})
    built = updates.as_user(account, [freeroom.FLATPAK, 'run', '--command=ludusavi', freeroom.LUDUSAVI_APP, 'api',
                                      json.dumps({'requests': requests})], exists)
    if not built:
        return None
    code, out, _ = run(built[0], timeout=60, env=built[1])
    try:
        answers = (json.loads(out) or {}).get('responses') or []
    except (ValueError, TypeError, AttributeError):
        return None
    if code != 0 or len(answers) != len(games):
        return None
    found = {}
    for g, a in zip(games, answers):
        titles = (((a or {}).get('findTitle') or {}).get('titles') or []) if isinstance(a, dict) else []
        found[str(g['key'])[:200]] = str(titles[0])[:200] if titles else ''
    return found


# ----: « pas encore de partie » only when nothing is found -----------------------------

# Folders of saves that an emulated Steam client writes inside a game's Wine prefix (the « Steam » of a repack): Ludusavi's
# manifest does not name them for a game it knows by a rule of its own (007 First Light: three KntSlotSaveFile in « GSE
# Saves », its custom game with `files: []`, never copied, and the page said « pas encore de partie »).
LOOSE = ('drive_c/users/steamuser/AppData/Roaming/GSE Saves', 'drive_c/users/steamuser/AppData/Roaming/Goldberg SteamEmu Saves',
         'drive_c/users/steamuser/AppData/Roaming/SmartSteamEmu', 'drive_c/users/steamuser/AppData/Roaming/EMPRESS',
         'drive_c/users/steamuser/AppData/Roaming/OnlineFix', 'drive_c/users/Public/Documents/OnlineFix',
         'drive_c/users/Public/Documents/EMPRESS', 'drive_c/users/Public/Documents/Steam')
LOOSE_MAX = 5000             # files counted at most in one game's folders (the count only says « some »)


GAMEDECK_PREFIXES = 'Games/GameDeck/Prefixes'      # GameDeck's own prefixes when a game has none of its own (launch_runtime)
PREFIX_RUNNERS = ('wine', 'umu', 'proton')


def _plain_id(value):
    """A GameDeck id as its folder is named (safety.safe_id keeps a safe id as it is); '' for anything else."""
    text = str(value or '')
    return text if re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,79}', text) else ''


def prefixes_of(home, game, libraries=None):
    """The Wine prefixes (the folders holding drive_c) of one game of the page: GameDeck's own (`prefix`, only under the
    console's user's folder, else GameDeck's folder of prefixes for its `id`), and Steam's compatdata of each of its ids
    (`ids`: its shortcut, the shortcut GameDeck adopted; a Steam game's `appid`). Existing ones only."""
    found = []
    root = os.path.realpath(home) if home else ''

    def add(base):
        real = os.path.realpath(base)
        if root and real.startswith(root + '/'):
            found.append(real if os.path.isdir(os.path.join(real, 'drive_c')) else os.path.join(real, 'pfx'))
    prefix = game.get('prefix') if isinstance(game.get('prefix'), str) else ''
    if prefix:
        add(prefix)
    elif root and _plain_id(game.get('id')):
        for runner in PREFIX_RUNNERS:
            add(os.path.join(root, GAMEDECK_PREFIXES, _plain_id(game.get('id')), runner))
    ids = []
    for i in [*(game.get('ids') or []), *([game.get('appid')] if game.get('steam') else [])]:
        try:
            n = int(i)
        except (TypeError, ValueError):
            continue
        if 0 < n < 2 ** 32 and n not in ids:
            ids.append(n)
    for lib in (storage.library_paths(home) if libraries is None else libraries) if ids else ():
        found += [os.path.join(lib, 'steamapps', 'compatdata', str(n), 'pfx') for n in ids]
    out = []
    for pfx in found:
        if pfx not in out and os.path.isdir(pfx):
            out.append(pfx)
    return out


def loose_files(prefixes):
    """How many saves the emulated Steam clients keep in these prefixes (LOOSE), LOOSE_MAX at most. Only the files under a
    game's own folder count (named by its Steam id: « GSE Saves/3626785983/remote/… », « Steam/<emulator>/620/… »): the
    client's own settings beside them (« GSE Saves/settings/account_name.txt ») are there for every game, played or not."""
    n = 0
    for pfx in prefixes:
        for rel in LOOSE:
            top = os.path.join(pfx, rel)
            for here, _, files in os.walk(top):
                if files and any(part.isdigit() for part in os.path.relpath(here, top).split(os.sep)):
                    n += len(files)
                    if n >= LOOSE_MAX:
                        return LOOSE_MAX
    return n


def preview_files(account, titles, run=freeroom._run, exists=os.path.exists):
    """{Ludusavi's title: files it would copy} for the titles it knows, in ONE preview (nothing written); a title without
    any file found is 0. None without Ludusavi or when it does not answer."""
    titles = [t for t in dict.fromkeys(str(t)[:200] for t in titles or [] if t)][:MAX_TITLES]
    if not titles:
        return {}
    built = updates.as_user(account, [freeroom.FLATPAK, 'run', '--command=ludusavi', freeroom.LUDUSAVI_APP, 'backup', '--preview',
                                      '--api', *titles], exists)
    if not built:
        return None
    code, out, _ = run(built[0], timeout=180, env=built[1])
    try:
        games = (json.loads(out) or {}).get('games')
    except (ValueError, TypeError, AttributeError):
        return None
    if not isinstance(games, dict):
        return None
    return {t: len(((games.get(t) or {}).get('files') or {})) if isinstance(games.get(t), dict) else 0 for t in titles}


def save_name(name):
    """A game's name as both Steam and Ludusavi may write it (space.ts saveKey): no accents, no ®™©, lower case."""
    text = unicodedata.normalize('NFKD', re.sub('[®™©]', '', str(name or '')))
    return re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in text if not unicodedata.combining(c)).lower()).strip()


def has_copy(backups, *names):
    """True when Ludusavi keeps a copy (`backups`: {its name: time}) of a game under one of these names."""
    wanted = {save_name(n) for n in names if n}
    wanted.discard('')
    return any(save_name(k) in wanted for k in (backups or {}))


def save_evidence(account, home, games, known, copied, run=freeroom._run, exists=os.path.exists, libraries=None):
    """What is really there for the games of the page Stockage that have no copy yet: {key: {found, loose}} — `found`, the
    files Ludusavi would copy (None when it was not asked: a game it does not know); `loose`, the files of an emulated
    Steam client in the game's prefixes. `known`: known_titles' answer; `copied(key, title)`: True when Ludusavi keeps a copy
    of the game (nothing is looked at then). The page says « pas encore de partie » only when both are 0."""
    games = [g for g in games or [] if isinstance(g, dict) and str(g.get('key') or '')][:MAX_TITLES]
    todo = [g for g in games if not copied(str(g['key']), (known or {}).get(str(g['key'])) or '')]
    titles = [(known or {}).get(str(g['key'])) for g in todo]
    files = preview_files(account, [t for t in titles if t], run, exists) if any(titles) else {}
    out = {}
    for g, title in zip(todo, titles):
        found = (files or {}).get(title) if title and files is not None else None
        out[str(g['key'])[:200]] = {'found': found, 'loose': loose_files(prefixes_of(home, g, libraries))}
    return out


# ----: restoring a copy from ConsoleDeck, in French ---------------------------------------

COPIES_MAX = 50              # dated copies listed per game at most


def read_copies(out, kept=False):
    """Ludusavi's `backups --api` as [{game, copies: [{id, at}]}]: every dated copy of each game, the newest first, the
    games with the newest copy first. A copy without a readable time is left out (it could not be named). `kept`: the
    listing of the folder of the saves kept before a restore (before_restore_path) — each of its copies says so."""
    try:
        games = (json.loads(out) or {}).get('games') or {}
    except (ValueError, TypeError, AttributeError):
        return []
    found = []
    for name, game in games.items() if isinstance(games, dict) else []:
        if not isinstance(name, str) or not name or not isinstance(game, dict):
            continue
        copies = []
        for b in game.get('backups') or []:
            at = freeroom._epoch(b.get('when')) if isinstance(b, dict) else 0
            ident = str(b.get('name') or '') if isinstance(b, dict) else ''
            if at and ident and len(ident) <= 200:
                copies.append({'id': ident, 'at': at, **({'kept': True} if kept else {})})
        if copies:
            copies.sort(key=lambda c: c['at'], reverse=True)
            found.append({'game': name[:200], 'copies': copies[:COPIES_MAX]})
    found.sort(key=lambda g: (-g['copies'][0]['at'], g['game'].lower()))
    return found


KEPT_LIMIT = 10              # the saves kept before a restore: at least this many per game, never one that is listed dropped


def before_restore_path(account):
    """Where the saves in place are kept before a restore puts a copy over them: a folder of its own beside Ludusavi's
    copies — never among them, where Ludusavi's own limits (3 full copies and 4 partial ones on the console) could drop the
    very copy the player is about to restore. '' when the console's user is unknown."""
    main = backup_path(account)
    return main.rstrip('/') + '-before-restore' if main else ''


def _listing(account, run, exists, path=None):
    args = ['backups', '--api'] + (['--path', path] if path else [])
    built = updates.as_user(account, [freeroom.FLATPAK, 'run', '--command=ludusavi', freeroom.LUDUSAVI_APP, *args], exists)
    if not built:
        return None
    code, out, _ = run(built[0], env=built[1])
    if code != 0 and not out.strip():
        return None
    return read_copies(out, kept=bool(path))


def copies(account, run=freeroom._run, exists=os.path.exists, isdir=os.path.isdir):
    """Every game Ludusavi keeps a copy of, with its dated copies (read_copies); None without Ludusavi or when it does not
    answer. The saves kept before a restore join their game's list (`kept`), so a restore made by mistake is undone from
    the same page. A listing of the folders: nothing is written."""
    if not freeroom.ludusavi_installed(account, exists):
        return None
    found = _listing(account, run, exists)
    if found is None:
        return None
    kept_dir = before_restore_path(account)
    kept = _listing(account, run, exists, kept_dir) if kept_dir and isdir(kept_dir) else None
    if not kept:
        return found
    games = {g['game']: g for g in found}
    for g in kept:
        if g['game'] in games:
            both = sorted(games[g['game']]['copies'] + g['copies'], key=lambda c: c['at'], reverse=True)
            games[g['game']]['copies'] = both[:COPIES_MAX]
        else:
            games[g['game']] = g
            found.append(g)
    found.sort(key=lambda g: (-g['copies'][0]['at'], g['game'].lower()))
    return found


def keep_before_restore(account, game, entry, run=freeroom._run, exists=os.path.exists):
    """The saves of `game` in place now, copied by Ludusavi into before_restore_path before a restore replaces them
    (as the console's user, under nice and ionice; never through the cloud). {ok, kept: whether there was anything to keep};
    {ok: False} when the copy failed — the restore is then refused. Enough copies are allowed that none listed is dropped."""
    path = before_restore_path(account)
    if not path:
        return {'ok': False}
    listed = sum(1 for c in (entry or {}).get('copies') or [] if c.get('kept'))
    limit = min(255, max(KEPT_LIMIT, listed + 1))
    built = updates.as_user(account, _argv('backup', '--force', '--api', '--no-cloud-sync', '--path', path, '--full-limit', str(limit),
                                           '--differential-limit', '0', '--', game, exists=exists), exists)
    if not built:
        return {'ok': False}
    code, out, _ = run(built[0], timeout=900, env=built[1])
    done = read_run(out)
    if code != 0 or done is None or done['failed']:
        return {'ok': False}
    return {'ok': True, 'kept': done['games'] > 0}


def restore(account, game, copy_id, listed, run=freeroom._run, exists=os.path.exists, kept=False):
    """Puts one dated copy of one game back in place (`ludusavi restore --force --api --backup <id> -- <game>`, as the
    console's user). `listed`: copies()' answer — only a game and a copy it lists are restored (nothing else ever reaches
    the command line); `kept`: a copy of the saves kept before an earlier restore. The saves in place are kept first
    (keep_before_restore): when that fails, nothing is restored. {ok, files, failed, kept} or {ok: False, error: 'unknown'
    | 'missing' | 'safety' | 'failed'}; the files that could not be written are counted, never named."""
    entry = next((g for g in listed or [] if g.get('game') == game), None)
    if not entry or not any(c.get('id') == copy_id and bool(c.get('kept')) == bool(kept) for c in entry.get('copies') or []):
        return {'ok': False, 'error': 'unknown'}
    where = ['--no-cloud-sync', '--path', before_restore_path(account)] if kept else []
    built = updates.as_user(account, [freeroom.FLATPAK, 'run', '--command=ludusavi', freeroom.LUDUSAVI_APP, 'restore', '--force', '--api',
                                      *where, '--backup', copy_id, '--', game], exists)
    if not built:
        return {'ok': False, 'error': 'missing'}
    safety = keep_before_restore(account, game, entry, run, exists)
    if not safety['ok']:
        return {'ok': False, 'error': 'safety'}
    code, out, _ = run(built[0], timeout=900, env=built[1])
    try:
        data = json.loads(out) or {}
    except (ValueError, TypeError):
        data = {}
    files = ((data.get('games') or {}).get(game) or {}).get('files') if isinstance(data, dict) else None
    files = files if isinstance(files, dict) else {}
    failed = sum(1 for f in files.values() if isinstance(f, dict) and f.get('failed'))
    if code != 0 or (isinstance(data, dict) and data.get('errors')) or not files or failed:
        return {'ok': False, 'error': 'failed', 'files': len(files), 'failed': failed, 'kept': safety['kept']}
    return {'ok': True, 'files': len(files), 'failed': 0, 'kept': safety['kept']}


def tell(record, first=False):
    """What the queue of notifications is told of a copy: {result, level, games, copied, bytes, failed, first}; None when
    there is nothing to say (no game changed, Ludusavi absent)."""
    result = record.get('result')
    if result == 'ok':
        if not record.get('copied') and not first:
            return None
        return {'result': 'ok', 'level': 'info', 'first': bool(first), 'games': record.get('games', 0),
                'copied': record.get('copied', 0), 'bytes': record.get('bytes', 0)}
    if result in ('failed', 'space'):
        return {'result': result, 'level': 'error', 'first': bool(first), 'failed': list(record.get('failed') or [])[:3],
                'bytes': record.get('bytes', 0), 'free': record.get('free', 0)}
    return None


__all__ = ['DAILY', 'KEPT_LIMIT', 'LOOSE', 'RESERVE', 'RETRY', 'SETTLE', 'SaveKeeper', 'run_until', 'backup_path', 'before_restore_path', 'copy_all', 'due', 'free_room', 'game_key',
           'installed_signature', 'keep_before_restore', 'known_titles', 'copies', 'loose_files', 'read_copies', 'restore', 'prefixes_of', 'preview_files', 'read_run', 'save_evidence', 'tell']
