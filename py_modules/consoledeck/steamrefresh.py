"""Steam's interface restarted at rest when its JavaScript heap stays too high, or after
many plugin updates since Steam started (src/steamRefresh.ts measures and asks; this decides). Never with a game, a
transfer, a film, a remote session (the console's rest, main._at_rest: no controller for `idle_minutes`, no package manager,
nothing holding the console, no Decky Toolkit call), never while the saves are copied, never twice within GAP_S, never
while a new version of Steam's client waits to be applied (a restart would apply it unattended: `client_versions`). Each
restart leaves one line in ConsoleDeck's own history. Setting `steam_refresh` turns it off.

After any change of the client's version, the frontend checks what the plugins reach inside Steam and whether the theme's
class names still exist (src/steamProbe.ts). When everything answers, `probe_entry` is one line of the history; when a piece
is missing, or too many of the theme's class names are gone, the same line is an alert the player sees (a notification that
opens the Updates page, and a line on that page until a later check finds everything again).

A downloaded client that waits is applied by the next start of Steam, so ConsoleDeck never starts Steam or the console
again by itself meanwhile (`decide`, main.want_reboot): the Updates page says the update waits and offers to restart Steam
now, the player choosing the moment."""
import os
import re
import time

from .i18n import tr

GAP_S = 6 * 3600          # at most one restart in six hours
HEAP_MAX_MB = 100000      # a reading above this is not a reading


# a client update waits, downloaded but not applied, and Steam's
# bootstrapper is kept from applying it by `BootStrapperInhibitAll=enable` in steam.cfg. A restart of Steam (or of the
# console) is then not done by ConsoleDeck at all, whatever its settings say: the pages say it is held, and why.
STEAM_CFGS = ('.steam/steam/steam.cfg', '.local/share/Steam/steam.cfg')


def steam_held(home, read=None):
    """True when Steam's own updates are held on this console (steam.cfg: BootStrapperInhibitAll=enable)."""
    def _read(path):
        try:
            with open(path, encoding='utf-8', errors='replace') as f:
                return f.read(65536)
        except OSError:
            return ''
    read = read or _read
    for rel in STEAM_CFGS if home else ():
        for line in read(os.path.join(home, rel)).splitlines():
            key, _, value = line.partition('=')
            if key.strip().lower() == 'bootstrapperinhibitall' and value.strip().lower() in ('enable', 'enabled', '1', 'true'):
                return True
    return False


# Steam's client keeps, in `package/`, the manifest of the version it runs (`steam_client_<channel>.manifest`) and, once it
# has downloaded a newer one, that manifest without the extension (`steam_client_<channel>`): the bootstrapper applies it at
# Steam's next start. The channel is the one named in `package/beta` (Steam Deck's « steamdeck_stable »…).
PACKAGE_DIRS = ('.local/share/Steam/package', '.steam/steam/package')
_VERSION_LINE = re.compile(r'^\s*"version"\s+"(\d{1,20})"', re.M)


def _manifest_version(text):
    m = _VERSION_LINE.search(text or '')
    return m.group(1) if m else ''


def client_versions(home, read=None, listdir=None):
    """{'installed': version Steam runs, 'pending': version downloaded and not applied yet ('' when none)}; both '' when
    the package folder cannot be read. Read only, at most a few kilobytes per file."""
    def _read(path):
        try:
            with open(path, encoding='utf-8', errors='replace') as f:
                return f.read(16384)
        except OSError:
            return ''

    def _list(path):
        try:
            return os.listdir(path)
        except OSError:
            return []
    read, listdir = read or _read, listdir or _list
    for rel in PACKAGE_DIRS if home else ():
        base = os.path.join(home, rel)
        names = listdir(base)
        if not names:
            continue
        channel = read(os.path.join(base, 'beta')).strip().splitlines()
        wanted = [f'steam_client_{channel[0].strip()}'] if channel and channel[0].strip() else []
        wanted += sorted(n[:-len('.manifest')] for n in names if n.startswith('steam_client_') and n.endswith('.manifest'))
        for stem in wanted:
            if stem + '.manifest' not in names:
                continue
            installed = _manifest_version(read(os.path.join(base, stem + '.manifest')))
            if not installed:
                continue
            pending = _manifest_version(read(os.path.join(base, stem))) if stem in names else ''
            return {'installed': installed, 'pending': pending if pending and pending != installed else ''}
    return {'installed': '', 'pending': ''}


def decide(settings, at_rest, busy, copying, last_at, now=None, held=False, client_pending=False):
    """(restart, reason): reason is '' when Steam may be restarted now, else what keeps it — 'held' (Steam's update is
    held, steam_held), 'client-update' (a new version of Steam's client waits: a restart would apply it), 'off', a reason
    of the rest ('game', 'transfer', 'in-use:…', 'input:…', 'plugins', 'remote-session'…), 'saves', 'recent'."""
    now = time.time() if now is None else now
    if held:
        return False, 'held'
    if client_pending:
        return False, 'client-update'
    if not (settings or {}).get('steam_refresh', True):
        return False, 'off'
    if not at_rest:
        return False, busy or 'busy'
    if copying:
        return False, 'saves'
    try:
        last = float(last_at or 0)
    except (TypeError, ValueError):
        last = 0
    if last and 0 <= now - last < GAP_S:
        return False, 'recent'
    return True, ''


def record(why, heap_mb, updates, now=None):
    """What the state keeps of a restart: {at, why, heap_mb, updates}, the numbers bounded."""
    def bounded(value, top):
        try:
            return max(0, min(int(value), top))
        except (TypeError, ValueError):
            return 0
    return {'at': int(time.time() if now is None else now), 'why': 'updates' if why == 'updates' else 'heap',
            'heap_mb': bounded(heap_mb, HEAP_MAX_MB), 'updates': bounded(updates, 1000)}


def history_entry(rec):
    """The line of ConsoleDeck's history (never a toast: the console was at rest, nobody to tell)."""
    body = (tr(f"Après {rec['updates']} mises à jour de plugins, pour libérer la mémoire de son interface.",
               f"After {rec['updates']} plugin updates, to free its interface’s memory.") if rec['why'] == 'updates'
            else tr(f"Sa mémoire était montée à {rec['heap_mb']} Mo : elle repart de zéro.",
                    f"Its memory had risen to {rec['heap_mb']} MB: it starts afresh."))
    return {'source': 'ConsoleDeck', 'title': tr('Steam relancé au repos', 'Steam restarted at rest'), 'body': body, 'kind': 'other',
            'at': rec['at'], 'route': ''}


# ---- the check after a change of Steam's client ----------------------------------------------------------------------

#: The theme is said to need a look when fewer of its class names than this share of the first check's (the base, kept
#: across versions) or of the last check's are found again: a loss spread over several versions adds up against the base.
NOVA_KEEP = 0.9
#: ... or when, whatever the checks before, fewer than this share of the class names its sheets name exist in Steam.
NOVA_SHARE_MIN = 0.75


def nova_missing(result):
    """(class names of the theme not found in Steam, class names it names), (0, 0) without the theme."""
    nova = (result or {}).get('nova') or {}
    classes, found = int(nova.get('classes') or 0), int(nova.get('found') or 0)
    return (max(0, classes - found), classes) if nova.get('sheets') and classes else (0, 0)


def probe_result(raw):
    """The frontend's findings, bounded: {'missing': [names], 'checked': n, 'nova': {'sheets', 'classes', 'found'} | None}."""
    raw = raw if isinstance(raw, dict) else {}

    def count(v):
        try:
            return max(0, min(int(v), 100000))
        except (TypeError, ValueError):
            return 0
    missing = [str(x)[:40] for x in (raw.get('missing') or []) if isinstance(x, str)][:20]
    nova = raw.get('nova') if isinstance(raw.get('nova'), dict) else None
    return {'missing': missing, 'checked': count(raw.get('checked')),
            'nova': {k: count(nova.get(k)) for k in ('sheets', 'classes', 'found')} if nova else None}


def probe_problems(result, before=None, base=None):
    """What the check says is wrong ([] when all answers): the pieces of Steam the plugins no longer find, the theme no
    longer put in Steam's window although it was at the last check, or far fewer of its class names found again — against
    the last check, against the first one (`base`), or as a share of all the class names it names (NOVA_SHARE_MIN)."""
    out = [('internals', name) for name in result.get('missing') or []]
    nova = result.get('nova')
    was = (before or {}).get('nova') if isinstance(before, dict) else None
    first = (base or {}).get('nova') if isinstance(base, dict) else None
    if isinstance(was, dict) and was.get('sheets') and (not nova or not nova.get('sheets')):
        out.append(('nova', 'absent'))
    elif nova and nova.get('sheets'):
        found = nova.get('found', 0)
        lost = any(isinstance(ref, dict) and ref.get('sheets') and ref.get('found') and found < NOVA_KEEP * ref['found']
                   for ref in (was, first))
        if lost or (nova.get('classes') and found < NOVA_SHARE_MIN * nova['classes']):
            out.append(('nova', 'classes'))
    return out


def probe_entry(result, before=None, now=None, base=None):
    """The line of a check made after Steam's client changed. Everything answering, it is information for the history;
    something missing, it is an alert (`level` 'action', shown as a notification that opens the Updates page). `before`:
    the last check's result, on the former version; `base`: the first check's."""
    problems = probe_problems(result, before, base)
    nova = result.get('nova') or {}
    # said for a player, who has nothing to do about it — no count of the theme's anchors nor names of Steam's internals; those
    # stay in the log and on the Technical page (the result is kept as it is)
    if not problems:
        body = tr('Les plugins de la console trouvent tout ce qu’il leur faut dans la nouvelle interface',
                  'The console’s plugins find everything they need in the new interface')
        body += tr(', et le thème s’applique.', ', and the theme applies.') if nova.get('sheets') else '.'
    else:
        parts = []
        lost = [name for kind, name in problems if kind == 'internals']
        if lost:
            parts.append(tr('Une partie des plugins ne trouve plus ce qu’il lui faut dans cette version de Steam : certaines fonctions peuvent ne plus répondre.',
                            'Some plugins no longer find what they need in this version of Steam, so a few features may stop working.'))
        if ('nova', 'absent') in problems:
            parts.append(tr('Le thème de la console ne s’applique plus.', 'The console’s theme no longer applies.'))
        elif ('nova', 'classes') in problems:
            parts.append(tr('Le thème ne s’applique plus qu’en partie : certains écrans peuvent perdre leur style.',
                            'The theme now only partly applies, so some screens may lose their style.'))
        parts.append(tr('Une mise à jour devrait suivre ; rien à faire d’ici là.', 'An update should follow; nothing to do until then.'))
        body = ' '.join(parts)
    entry = {'source': 'ConsoleDeck', 'title': tr('Steam mis à jour', 'Steam updated') if not problems
             else tr('Steam mis à jour : à vérifier', 'Steam updated: needs a look'), 'body': body,
             'kind': 'update' if not problems else 'other', 'at': int(time.time() if now is None else now),
             'route': '' if not problems else '/consoledeck/updates', 'key': 'steam-client:probe'}
    if problems:
        entry['level'] = 'action'
    return entry


__all__ = ['GAP_S', 'NOVA_KEEP', 'NOVA_SHARE_MIN', 'client_versions', 'decide', 'history_entry', 'nova_missing',
           'probe_entry', 'probe_problems', 'probe_result', 'record', 'steam_held']
