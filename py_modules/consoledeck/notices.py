"""The last notifications ConsoleDeck gave (or held during a game), for the small history of the panel.

The panel sends each one here once, already worded in Steam's language; only the last LIMIT are kept, in the plugin's
settings folder. Nothing here reads the system or the network.

the same notification again within MERGE_S (same plugin, same title and body, or the same `key`) does not
take a second place: the entry it joins counts it (« ×3 · dernière à 17:26 ») and moves to the top. A disk alert said at
each reload had pushed every other entry out of the twenty. Each entry may carry the `route` of the screen it is about
(Stockage, the updates, a game's achievements): A on it opens that screen.
"""
import re
import time

from . import i18n

LIMIT = 20
MERGE_S = 24 * 3600
KINDS = ('update', 'achievement', 'complete', 'almost', 'disk', 'other')
TEXT_MAX = {'title': 120, 'body': 240, 'source': 40, 'key': 120, 'route': 160, 'image': 400, 'offer': 200}
# Words the console no longer says, left in the history by older
# versions — a package's name (« (glibc) »), the familiar register (« Touche la manette… », « Ta demande… ») and the trials
# of the page Son and of Apparence (never meant to be kept). An entry saying one of them is dropped when the history is read.
STALE = ('(glibc', 'Touche la manette', 'Ta demande', 'Essai : ', 'Notification d’essai', "Notification d'essai")
# The keys of lines never kept — Decky Toolkit's « remote input » (a remote session at work, which could fill the head
# of the history). The panel no longer sends them; one already in the file is
# dropped when the history is read, and the file is written again once without it.
HIDDEN_KEYS = ('decky-toolkit:remote',)
# Since another plugin's raw toast with a
# warning sign, or Decky Ludusavi's, in its own English — the panel now says them in the console's words (deckyToasts.ts);
# such a line written before is dropped when the history is read.
RAW_ERROR = ('\u26d4', '\u274c', '\U0001f6ab', '\u26a0', '\u2757', '\u203c')


def _text(value, limit):
    return i18n.shown(value, limit)       # the charter's no-break spaces kept


def _route(value):
    """A screen of Steam's own router: an absolute path, no scheme, no way out of the client."""
    route = _text(value, TEXT_MAX['route'])
    if not route.startswith('/') or route.startswith('//') or '://' in route or '..' in route or ' ' in route:
        return ''
    return route


def _image(value):
    """A notification's picture: an https address or one of Steam's own (/assets/…, /customimages/…),
    short; never a data: picture (the history is a small file) nor anything else."""
    image = _text(value, TEXT_MAX['image'] + 1)
    if len(image) > TEXT_MAX['image'] or ' ' in image or '"' in image:
        return ''
    if image.startswith('https://') or (image.startswith(('/assets/', '/customimages/')) and '..' not in image):
        return image
    return ''


def _int(value, default=0):
    try:
        return int(value or default)
    except (TypeError, ValueError):
        return default


def clean_entry(raw, now=None):
    """One entry as the panel may send it: a title, a body, its kind, whether it waited for the end of a game, and the
    plugin it came from (the console's one queue, src/ui/novaNotify.ts; empty: ConsoleDeck's own), its
    `key`, the `route` A opens, and how many times it came (`count`)."""
    if not isinstance(raw, dict):
        return None
    title = _text(raw.get('title'), TEXT_MAX['title'])
    if not title:
        return None
    at = _int(raw.get('at'))
    if at <= 0:
        at = int(time.time() if now is None else now)
    kind = raw.get('kind') if raw.get('kind') in KINDS else 'other'
    entry = {'at': at, 'title': title, 'body': _text(raw.get('body'), TEXT_MAX['body']), 'kind': kind,
             'held': bool(raw.get('held')), 'source': _text(raw.get('source'), TEXT_MAX['source'])}
    key, route, count = _text(raw.get('key'), TEXT_MAX['key']), _route(raw.get('route')), max(1, min(999, _int(raw.get('count'), 1)))
    if key:
        entry['key'] = key
    if route:
        entry['route'] = route
    image = _image(raw.get('image'))
    if image:
        entry['image'] = image
    if count > 1:
        entry['count'] = count
    if raw.get('only') is True:
        entry['only'] = True                  # never shown on screen: written in the history alone
    offer = _text(raw.get('offer'), TEXT_MAX['offer'])
    entry.update(present_place(entry))                # a place that changed its name since
    others = third_party_words(entry)                 # another plugin's own toast, in the console's words
    if others:
        entry.update(others)
    elif offer:
        entry['offer'] = offer
    elif not key.startswith(SYSTEM_KEY):
        worded = offer_words(entry)                   # a line written before with its version in words
        if worded:
            entry.update(worded)
    return entry


def stale(entry):
    """True for an entry in words the console no longer says (STALE), of a kind never kept (HIDDEN_KEYS), or another
    plugin's raw toast of an error (RAW_ERROR, 0.30.5)."""
    if not isinstance(entry, dict):
        return False
    key = str(entry.get('key') or '')
    if key.startswith(HIDDEN_KEYS):
        return True
    if key.startswith('toast:'):
        title = str(entry.get('title') or '').lstrip()
        if title.startswith(RAW_ERROR) or 'ludusavi' in title.lower():
            return True
    text = f"{entry.get('title', '')} {entry.get('body', '')}"
    return any(word in text for word in STALE)


# A cycle of the system's updates (planned, installing, then installed or failed, then the restart that finishes it)
# keeps ONE line in the history, its newest: the next step takes the place of the one before, and « Console redémarrée »
# takes the place of « Mises à jour installées · Un redémarrage finira la mise à jour », which it makes untrue. A new cycle
# starts after an end. ConsoleDeck's own lines only (no sender), by their key (system-update:<step>) or, for lines
# written without one, by their words and their screen.
SYSTEM_KEY = 'system-update:'
# The countdown before that restart (« Redémarrage dans 10 s »): only true while it runs, never after a start.
COUNTDOWN_KEY = 'reboot-soon'


def _system_words():
    return (re.compile(r'^\d+ (?:mises? à jour (?:prévues?|disponibles?)|updates? (?:planned|available))$', re.I),
            re.compile(r'^(?:mise à jour du système|system update)$', re.I),
            re.compile(r'^(?:mises à jour installées|mise à jour terminée|updates installed|update finished|la mise à jour a échoué|the update failed)$', re.I),
            re.compile(r'^(?:console redémarrée|console restarted)$', re.I))


_PLANNED, _INSTALLING, _END, _RESTARTED = _system_words()


def system_step(entry):
    """'restart' (the console restarted to finish it), 'end' (installed, finished, failed), 'step' (planned, installing)
    for a line of a cycle of the system's updates, None for any other line."""
    if not isinstance(entry, dict) or str(entry.get('source') or ''):
        return None
    key = str(entry.get('key') or '')
    if key.startswith(SYSTEM_KEY):
        step = key[len(SYSTEM_KEY):]
        return 'restart' if step == 'rebooted' else 'end' if step in ('installed', 'failed') else 'step'
    if key or entry.get('kind') != 'update' or entry.get('route') != '/consoledeck/updates':
        return None
    title = str(entry.get('title') or '').strip()
    if _RESTARTED.match(title):
        return 'restart'
    if _END.match(title):
        return 'end'
    if _PLANNED.match(title) or _INSTALLING.match(title):
        return 'step'
    return None


def one_per_cycle(items):
    """`items` newest first: the same list where each cycle of the system's updates keeps only its newest line."""
    drop, cycle, ended = set(), [], None
    for i in range(len(items) - 1, -1, -1):          # oldest first
        step = system_step(items[i])
        if step is None:
            continue
        drop.update(cycle)                           # the steps before this one in the same cycle
        cycle = [i]
        if step == 'restart':
            if ended is not None:
                drop.add(ended)                      # « Un redémarrage finira la mise à jour » is done
            cycle, ended = [], None
        elif step == 'end':
            cycle, ended = [], i                     # closed: the next line starts another cycle
    return [e for i, e in enumerate(items) if i not in drop]


def identity(entry):
    """What makes two lines the same line of the history: one sender and its key; a line of a cycle of the
    system's updates written without a key gets the key of its step (« Mises à jour installées » and
    system-update:installed are one line)."""
    key = str(entry.get('key') or '')
    if not key and system_step(entry):
        title = str(entry.get('title') or '').strip()
        step = 'rebooted' if _RESTARTED.match(title) else 'failed' if re.search(r'échoué|failed', title, re.I) \
            else 'installed' if _END.match(title) else 'pending' if _PLANNED.match(title) else 'installing'
        key = SYSTEM_KEY + step
    return (str(entry.get('source') or ''), key) if key else None


def fuse(items):
    """0.30.5 (three « Disque presque plein », two offers of ROMDeck under one key, two « Jeux
    gratuits », two « Mises à jour installées » — the merging of `add` only joined lines less than a day apart): `items`
    newest first; each line keeps one place in the history, its newest, which carries the count of all (and the route or
    the picture an older one had). The same words under another key of the same sender are the same line too (`same`)."""
    out = []
    for entry in items:
        mine = identity(entry)
        for kept in out:
            if (mine is not None and identity(kept) == mine) or same(kept, entry):
                kept['count'] = min(999, kept.get('count', 1) + entry.get('count', 1))
                for field in ('route', 'image'):
                    if not kept.get(field) and entry.get(field):
                        kept[field] = entry[field]
                break
        else:
            out.append(dict(entry))
    return out


def clean(items):
    """A stored history read back: the well-formed entries in today's words, newest first, one line per cycle of the
    system's updates, one line per key (fuse), LIMIT at most."""
    out = [e for e in (clean_entry(x) for x in (items if isinstance(items, list) else [])) if e and not stale(e)]
    out.sort(key=lambda e: e['at'], reverse=True)
    return fuse(one_per_cycle(out))[:LIMIT]


def same(a, b):
    """The same notification: one plugin, and the same key (its words may have changed), or the same title and body.
   the same words under another key are the same too — four « Installation terminée · Black Ops
    4 » of one task, each with its own key, had taken four places in a row."""
    if a['source'] != b['source']:
        return False
    if a.get('key') and b.get('key') and a['key'] == b['key']:
        return True
    return a['title'] == b['title'] and a['body'] == b['body']


def add(items, raw, now=None):
    """The history with one more entry in front (the oldest goes past LIMIT); unchanged when the entry is unusable. The
    same one again within MERGE_S joins the former entry (its count, its newest time, words
    and `held`) instead."""
    entry = clean_entry(raw, now)
    if not entry or stale(entry):
        return clean(items)
    kept = clean(items)
    if isinstance(raw, dict) and raw.get('restate'):
        # the same alert with today's figures: its line keeps its place, time and count, and a line the user cleared
        # does not come back
        return [{**old, 'title': entry['title'], 'body': entry['body']} if entry.get('key') and old.get('key') == entry['key'] else old
                for old in kept]
    for i, old in enumerate(kept):
        if same(old, entry) and 0 <= entry['at'] - old['at'] < MERGE_S:
            entry['count'] = old.get('count', 1) + entry.get('count', 1)
            # `held` stays the newest one's, never piled up — « Retenue en jeu » only when the last one was held (an
            # alert held once during a game, then shown at once, was still said held)
            for field in ('route', 'image'):
                if not entry.get(field) and old.get(field):
                    entry[field] = old[field]
            kept.pop(i)
            break
    return clean([entry, *kept])


def forget_keys(items, keys):
    """The history without the lines of these keys (what they said is no longer true). Returns (history, how many went)."""
    wanted = {str(k).strip()[:TEXT_MAX['key']] for k in (keys if isinstance(keys, (list, tuple, set)) else []) if str(k).strip()}
    kept = clean(items)
    out = [e for e in kept if str(e.get('key') or '') not in wanted]
    return out, len(kept) - len(out)


def forget_lines(items, lines):
    """The history without these lines, each named by its sender, its title and its time ({'source', 'title', 'at'}): the
    way to take out a line that has no key (a trial of another plugin that went into the history before its mark was
    known). A line is taken out only when all three match. Returns (history, how many went)."""
    wanted = set()
    for line in lines if isinstance(lines, (list, tuple)) else []:
        if isinstance(line, dict) and _text(line.get('title'), TEXT_MAX['title']) and _int(line.get('at')) > 0:
            wanted.add((_text(line.get('source'), TEXT_MAX['source']), _text(line.get('title'), TEXT_MAX['title']), _int(line.get('at'))))
    kept = clean(items)
    out = [e for e in kept if (e.get('source') or '', e['title'], e['at']) not in wanted]
    return out, len(kept) - len(out)


def after_start(items):
    """The history as a new start of the backend finds it: a countdown before a restart (« Redémarrage dans 10 s ») is
    over — the restart happened, or the countdown went with the backend that ran it."""
    return forget_keys(items, [COUNTDOWN_KEY])


LOAD_ERROR = 'decky:load-error:'


def forget_load_errors(items, loaded):
    """The history without « Un plugin n'a pas démarré » for a plugin that runs now — a failed load
    followed by a good one (an installation done twice in a row) is not an alert. Only these lines go; the rest is kept as
    it is. Returns (history, how many went)."""
    names = {str(n).strip()[:60] for n in (loaded if isinstance(loaded, (list, tuple, set)) else []) if str(n).strip()}
    kept = clean(items)
    out = [e for e in kept if not (str(e.get('key') or '').startswith(LOAD_ERROR) and str(e['key'])[len(LOAD_ERROR):] in names)]
    return out, len(kept) - len(out)


# ---- a line that no longer says something true -------------------------------------------------
# The history held « ROMDeck v0.10.0-alpha.466 disponible » under ROMDeck alpha.466, « La mise à jour DeckyHub v3.6.1 est
# disponible. » under DeckyHub 3.6.1, « 2 mises à jour de plugins dans Decky » when Decky offered none, « Un plugin n'a pas
# démarré · Proton Pulse » for a plugin the user turned off on purpose, and « TAB MASTER ERROR » — another
# plugin's error in its own English capitals, from a run of Decky that has ended. The same rules as src/notices.ts
# (outdatedNote), plus the end of that run; a line goes only by one of them.

import re as _re
import subprocess as _subprocess
import unicodedata as _unicodedata
from pathlib import Path as _Path

_VERSION = _re.compile(r'^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.]+))?')
_OFFER = _re.compile(r'\bv?(\d+(?:\.\d+)+(?:-[0-9A-Za-z.]*[0-9A-Za-z])?)\s+(?:est\s+|is\s+(?:now\s+)?)?(?:disponible|available)\b', _re.I)
_ERROR_TITLE = _re.compile(r"^(?:(?:error|erreur)\b\s*(?:de|d’|d'|in|of|from)?\s*[:·–-]?\s*(.+?)|(.+?)\s*[:·–-]?\s*\b(?:error|erreur)s?)\s*[!.:]*$", _re.I)
PLUGIN_ERROR = 'decky:plugin-error:'


def plain_name(value):
    """Letters and digits only, lower case (« TAB MASTER » and « TabMaster » are one name)."""
    text = _unicodedata.normalize('NFD', str(value or ''))
    return _re.sub(r'[^a-z0-9]', '', ''.join(c for c in text if not _unicodedata.combining(c)).lower())


def version_at_least(have, want):
    """Whether the version `have` is `want` or newer (pre-releases before their release, numbers before words)."""
    a, b = _VERSION.match(str(have or '').strip()), _VERSION.match(str(want or '').strip())
    if not a or not b:
        return False
    x, y = [int(n) for n in a.group(1).split('.')], [int(n) for n in b.group(1).split('.')]
    for i in range(max(len(x), len(y))):
        p, q = (x[i] if i < len(x) else 0), (y[i] if i < len(y) else 0)
        if p != q:
            return p > q
    if not a.group(2):
        return True
    if not b.group(2):
        return False
    p, q = a.group(2).split('.'), b.group(2).split('.')
    for i in range(max(len(p), len(q))):
        if i >= len(p):
            return False
        if i >= len(q):
            return True
        if p[i] == q[i]:
            continue
        m, n = p[i].isdigit(), q[i].isdigit()
        if m and n:
            return int(p[i]) > int(q[i])
        if m != n:
            return not m
        return p[i] > q[i]
    return True


def offer_in(text):
    """(version offered, the words just before it), or None when the line offers no version."""
    m = _OFFER.search(str(text or ''))
    return (m.group(1), str(text)[max(0, m.start() - 48):m.start()]) if m else None


def offer_subject(before, entry, facts):
    """The installed plugin (or « Decky ») an offer is about: the name the words before the version end with, else the
    update module's (key update:<name>:), else the sender; '' when none is installed."""
    installed = facts.get('installed') or {}
    tail = plain_name(before)
    names = sorted([*installed, *(['Decky'] if facts.get('loader') else [])], key=lambda n: -len(plain_name(n)))
    for name in names:
        if plain_name(name) and tail.endswith(plain_name(name)):
            return name
    up = _re.match(r'^update:([^:]+):', str(entry.get('key') or ''))
    if up and up.group(1) in installed:
        return up.group(1)
    source = str(entry.get('source') or '').strip()
    return source if source in installed else ''


def plugin_error_of(title, names=()):
    """The plugin another plugin's error names (« TAB MASTER ERROR » → « TabMaster »), '' when the title is not one."""
    whole = str(title or '').strip()
    m = _ERROR_TITLE.match(whole)
    said = ((m.group(1) or m.group(2)) if m else '') or ''
    said = said.strip()
    if not said or len(said) > 48:
        return ''
    for name in names:
        if plain_name(name) and plain_name(name) == plain_name(said):
            return name
    if whole != whole.upper() or not any(c.isalpha() for c in said):
        return ''
    return _re.sub(r'(^|[\s-])(\w)', lambda g: g.group(1) + g.group(2).upper(), said.lower())


def outdated(entry, facts):
    """True for a line that no longer says something true (and only by these rules):
    - an offer of a version the installed one has reached (Decky's own too);
    - « N mises à jour de plugins dans Decky » once Decky offers none (`pending` 0; None: not known, kept);
    - DeckyHub's updates once each plugin of its list is installed in that version;
    - a failed load of a plugin turned off on purpose (`disabled`);
    - another plugin's error (its raw toast, or the neutral line of 0.29.4) from before the start of Decky that runs now
      (`since`, an epoch; that run of the plugin is over);
    - the Catalog's offer of the update of a game the user turned down (`declined`, the setting declined_updates)."""
    if not isinstance(entry, dict) or not isinstance(facts, dict):
        return False
    key = str(entry.get('key') or '')
    if key == 'decky:plugin-updates':
        return facts.get('pending') == 0
    if key == HUB_UPDATES:
        wanted = _HUB_ITEM.findall(str(entry.get('offer') or ''))
        have = {plain_name(n): v for n, v in (facts.get('installed') or {}).items()}
        return bool(wanted) and all(version_at_least(have.get(plain_name(name)), v) for name, v in wanted)
    if key.startswith(LOAD_ERROR):
        name = plain_name(key[len(LOAD_ERROR):])
        return bool(name) and any(plain_name(d) == name for d in facts.get('disabled') or ())
    since = facts.get('since')
    raw_error = key.startswith('toast:') and str(entry.get('source') or '') == str(entry.get('title') or '') \
        and bool(plugin_error_of(entry.get('title'), facts.get('installed') or {}))
    if (raw_error or key.startswith(PLUGIN_ERROR)) and isinstance(since, (int, float)) and since > 0:
        return _int(entry.get('at')) < since
    if declined_game(entry, facts.get('declined')):
        return True
    offer = offer_in(entry.get('offer') or f"{entry.get('title', '')} · {entry.get('body', '')}")
    if not offer:
        return False
    who = offer_subject(offer[1], entry, facts)
    installed = facts.get('installed') or {}
    have = facts.get('loader') if who == 'Decky' and 'Decky' not in installed else installed.get(who)
    return bool(who) and bool(have) and version_at_least(have, offer[0])


def forget_outdated(items, facts):
    """The history without the lines `outdated` judges no longer true; the rest kept as it is. (history, how many went)."""
    kept = clean(items)
    out = [e for e in kept if not outdated(e, facts)]
    return out, len(kept) - len(out)


def decky_facts(decky_home, run=None):
    """What the backend reads of Decky itself: {'installed': {name: version}} from each plugin's plugin.json (its name) and
    package.json (its version, the one Decky shows), {'disabled': [...]} from loader.json, {'since': epoch} the start of
    plugin_loader.service (None when systemd does not say). Files only, and one `systemctl show`."""
    home = _Path(decky_home or '')
    installed = {}
    try:
        folders = sorted(p for p in (home / 'plugins').iterdir() if p.is_dir())
    except OSError:
        folders = []
    import json as _json
    for folder in folders:
        try:
            name = str(_json.loads((folder / 'plugin.json').read_text(encoding='utf-8')).get('name') or '').strip()
        except (OSError, ValueError, AttributeError):
            continue
        try:
            version = str(_json.loads((folder / 'package.json').read_text(encoding='utf-8')).get('version') or '').strip()
        except (OSError, ValueError, AttributeError):
            version = ''
        if name and version:
            installed[name[:60]] = version[:40]
    try:
        loader = _json.loads((home / 'settings' / 'loader.json').read_text(encoding='utf-8'))
        disabled = [str(n)[:60] for n in loader.get('disabled_plugins') or [] if str(n).strip()]
    except (OSError, ValueError, AttributeError):
        disabled = []
    return {'installed': installed, 'disabled': disabled, 'since': loader_since(run)}


def loader_since(run=None):
    """The epoch at which plugin_loader.service last became active, or None."""
    try:
        if run is None:
            r = _subprocess.run(['/usr/bin/systemctl', 'show', 'plugin_loader.service', '--timestamp=unix', '-p', 'ActiveEnterTimestamp', '--value'],
                                capture_output=True, text=True, timeout=10, stdin=_subprocess.DEVNULL)
            out = r.stdout
        else:
            out = run()
        value = str(out or '').strip().lstrip('@')
        return int(float(value)) if value and value != '0' else None
    except (OSError, ValueError, _subprocess.SubprocessError):
        return None


# ---- ----------------------------------------------------------------------------------------
# The same rules as src/notices.ts (offerWords, declinedGame), for the lines already in the history.

PLACES = {'NovaHome': ('Accueil', 'Home'), 'MediaDeck': ('Vidéos et directs', 'Videos & live'), 'GameDeck': ('Catalogue', 'Catalog'),
          'ROMDeck': ('Consoles', 'Consoles'), 'DeckLink': ('Salons', 'Rooms'), 'SplitDeck': ('Jeu à plusieurs', 'Play together'),
          'Decky Toolkit': ('Outils', 'Tools'), 'Free Loader': ('Jeux gratuits', 'Free games')}
# A place's former name at the head of a line kept before (« Jeu à deux : nouvelle version disponible »), by its sender.
_FORMER_PLACES = {'SplitDeck': (_re.compile(r'^(offer:)?Jeu à deux(?=\s*:|$)'), r'\g<1>Jeu à plusieurs')}
_NO_NAME = _re.compile(r'^(?:la\s+)?(?:nouvelle\s+)?(?:mise\s+à\s+jour|version|update|new\s+version|the\s+update)$', _re.I)
_UPDATE_LEAD = _re.compile(r'^(?:la\s+mise\s+à\s+jour|the\s+update|update|mise\s+à\s+jour)\s+', _re.I)
_GAME_UPDATE = _re.compile(r'^(?:mise à jour disponible|update available)$', _re.I)
# A path into the sender's own settings (« Paramètres › À propos »): it reads as a rubric of the console's hub, which has
# none of that name; A on the line opens the sender's page instead.
ABOUT_PATH = _re.compile(r'(?:paramètres|réglages|settings)\s*[›>]\s*(?:à\s+propos|about)\b', _re.I)


def present_place(entry):
    """The title and the key of a line kept under its place's former name, with the present one; {} for any other line."""
    former = _FORMER_PLACES.get(entry.get('source'))
    if not former:
        return {}
    return {field: former[0].sub(former[1], entry[field]) for field in ('title', 'key') if entry.get(field)}


def offer_words(entry):
    """An offer of a new version in words without its number: {'title': « Consoles : nouvelle version disponible », 'body':
    what it says to do without the version, 'offer': the sender's words}; None when the line offers no version."""
    raw = f"{entry.get('title', '')} · {entry.get('body', '')}"
    found = offer_in(raw)
    if not found:
        return None
    source = str(entry.get('source') or '').strip()
    place = PLACES.get(source)
    named = _UPDATE_LEAD.sub('', _re.split(r'[·:|]', found[1])[-1].strip()).strip()
    if place:
        who = i18n.tr(*place)
    elif named and not _NO_NAME.match(named) and len(named) <= 40:
        who = named
    elif source and source != 'ConsoleDeck':
        who = source
    else:
        who = i18n.tr('La console', 'The console')
    body = str(entry.get('body') or '')
    if offer_in(body) or ABOUT_PATH.search(body):
        body = ' · '.join(part for part in _re.split(r'(?<=[.!?])\s+|\s+·\s+', body)
                          if not offer_in(part) and not ABOUT_PATH.search(part)).strip()
    return {'title': i18n.tr(f'{who}\u00a0: nouvelle version disponible', f'{who}: new version available')[:TEXT_MAX['title']],
            'body': body[:TEXT_MAX['body']], 'offer': raw[:TEXT_MAX['offer']]}


# Two plugins whose toasts fill the history: DeckyHub (« Updates available: 4 », a new line for each new list, in English when
# its French is not loaded yet) and SteamGridDB (one line per picture: « Bannière a été appliquée avec succès! », then the
# cover, the logo, the icon). Their toasts on the screen stay theirs; the history says each once, in the console's words.
HUB_UPDATES = 'deckyhub:updates'
_HUB_TITLE = _re.compile(r'^(?:updates available|mises à jour disponibles)\s*:\s*(\d+)$', _re.I)
_HUB_ITEM = _re.compile(r'(?:^|, )([^,()]+?) \((v?\d[^()\s]*)\)')
_ARTWORK = _re.compile(r'^(?:(?:couverture(?: large)?|bannière|marque|icône) a été appliquée avec succès'
                       r'|(?:capsule|wide capsule|hero|logo|icon) has been successfully applied)\s*!$', _re.I)


def third_party_words(entry):
    """What the history says of a raw toast of DeckyHub or SteamGridDB (the fields to replace), None for any other line.
    One key for each: the newest list of updates, or a game's pictures, takes the place of the one before (fuse)."""
    if not str(entry.get('key') or '').startswith('toast:'):
        return None
    hub = _HUB_TITLE.match(str(entry.get('title') or ''))
    body = str(entry.get('body') or '')
    if hub:
        n, listed = int(hub.group(1)), _HUB_ITEM.findall(body)
        whole = len(listed) == n and len(body) <= TEXT_MAX['offer']
        return {'title': i18n.tr(f'{n} plugins à mettre à jour' if n > 1 else 'Un plugin à mettre à jour',
                                 f'{n} plugins to update' if n > 1 else 'A plugin to update'),
                'body': ', '.join(name for name, _ in listed) if whole else body, 'kind': 'update',
                'source': 'DeckyHub', 'key': HUB_UPDATES, **({'offer': body} if whole else {})}
    if _ARTWORK.match(body):
        return {'body': i18n.tr('Images du jeu changées', 'Game artwork changed'), 'key': 'artwork'}
    return None


def declined_game(entry, declined):
    """The Catalog's « Mise à jour disponible · <game> · … » for a game whose update the user turned down."""
    if not isinstance(entry, dict) or str(entry.get('source') or '').strip() != 'GameDeck':
        return False
    if not _GAME_UPDATE.match(str(entry.get('title') or '').strip()):
        return False
    game = plain_name(str(entry.get('body') or '').split(' · ')[0])
    return bool(game) and any(plain_name(d) == game for d in (declined or ()) if isinstance(d, str))
