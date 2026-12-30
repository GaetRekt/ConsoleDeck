"""The servers the system's updates come from (pacman's mirror lists), how healthy each one is, and the one put first.

pacman takes the first server of a list that answers, and does not go to the next one when that server answers with a
database that does not match its signature (a server that kept an old database and a new signature in its cache): the
whole check fails, and no update is seen until the server catches up. A server is looked at by the headers of one of its
databases and of the database's signature (two HEAD requests, nothing downloaded): healthy when both answer, the two
files were made together (`SIG_GAP_S`), and the database is not older than the newest one seen (`BEHIND_S`).

Putting a server first rewrites its list with that one line moved to the top, the others kept in their order; the list as
it was is copied beside it first (`<list>.bak-AAAAMMJJ`), and nothing else of the system is touched. Only the lists of
the repositories pacman.conf uses, and only lines that are already in them: no server is ever added.
"""
import email.utils
import os
import re
import shutil
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

PACMAN_CONF = Path('/etc/pacman.conf')
SIG_GAP_S = 15 * 60        # a database and its signature made in the same publication
BEHIND_S = 6 * 3600        # a database this much older than most servers': the server has not caught up
PROBE_TIMEOUT_S = 6
PROBE_MAX = 8              # servers looked at per list, from the top: a long list is not walked whole
ARCH = {'$arch': 'x86_64', '$arch_v3': 'x86_64_v3', '$arch_v4': 'x86_64_v4'}
_SERVER = re.compile(r'^\s*Server\s*=\s*(\S+)\s*$')
_SECTION = re.compile(r'^\s*\[([^\]]+)\]\s*$')
_INCLUDE = re.compile(r'^\s*Include\s*=\s*(\S+)\s*$')


def lists_in_use(conf=PACMAN_CONF):
    """{mirror list path: [repository, …]} for the repositories pacman.conf uses (its [options] left out), in order."""
    out, repo = {}, ''
    try:
        lines = Path(conf).read_text().splitlines()
    except OSError:
        return {}
    for line in lines:
        line = line.split('#', 1)[0]
        m = _SECTION.match(line)
        if m:
            repo = '' if m.group(1).strip() == 'options' else m.group(1).strip()
            continue
        m = _INCLUDE.match(line)
        if m and repo:
            out.setdefault(m.group(1), [])
            if repo not in out[m.group(1)]:
                out[m.group(1)].append(repo)
    return out


def servers(path):
    """The active `Server =` lines of a mirror list, in order (their URL templates)."""
    try:
        text = Path(path).read_text()
    except OSError:
        return []
    return [m.group(1) for m in map(_SERVER.match, text.splitlines()) if m]


def host(template):
    """The server's name, as said on the page: « cdn77.cachyos.org »."""
    m = re.match(r'^[a-z]+://([^/:]+)', template)
    return m.group(1) if m else template


def url_for(template, repo):
    """The folder of `repo` on a server (its template with $repo and $arch filled in)."""
    url = template.replace('$repo', repo)
    for key in sorted(ARCH, key=len, reverse=True):
        url = url.replace(key, ARCH[key])
    return url.rstrip('/')


_TLS = None


def _tls():
    """The system's certificates (Decky's own Python may carry none): selfupdate's context, made once."""
    global _TLS
    if _TLS is None:
        from .selfupdate import ssl_context
        _TLS = ssl_context()
    return _TLS


def _head(url, timeout=PROBE_TIMEOUT_S):
    """(HTTP status, Last-Modified as a timestamp or None, seconds it took); status 0 when nothing answered."""
    start = time.monotonic()
    req = urllib.request.Request(url, method='HEAD', headers={'User-Agent': 'pacman/7 (ConsoleDeck mirror check)'})
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_tls() if url.startswith('https:') else None) as r:
            lm = r.headers.get('Last-Modified')
            status = r.status
    except urllib.error.HTTPError as e:
        return e.code, None, time.monotonic() - start
    except (OSError, ValueError):
        return 0, None, time.monotonic() - start
    try:
        stamp = email.utils.parsedate_to_datetime(lm).timestamp() if lm else None
    except (TypeError, ValueError):
        stamp = None
    return status, stamp, time.monotonic() - start


def probe(template, repo, head=_head):
    """One server, by its database of `repo` and the signature of that database:
    {host, template, db, sig, took, why} — `why` '' when it answered, else 'unreachable'; 'mismatch' when the database and
    its signature were not made together. `sig` None when the server keeps no signature (Arch's own repositories)."""
    base = url_for(template, repo)
    code, db, took = head(f'{base}/{repo}.db')
    row = {'host': host(template), 'template': template, 'db': db, 'sig': None, 'took': round(took, 3), 'why': ''}
    if code != 200 or db is None:
        row['why'] = 'unreachable'
        return row
    code, sig, _ = head(f'{base}/{repo}.db.sig')
    if code == 200 and sig is not None:
        row['sig'] = sig
        if abs(db - sig) > SIG_GAP_S:
            row['why'] = 'mismatch'
    return row


def rank(rows, behind=BEHIND_S):
    """The rows with their verdict (`why` 'behind' for a database older by `behind` than the one most servers give — the
    median, never the newest: a server that touches its copy of an unchanged database would make all the others look
    late), the healthy ones first, the quickest first among them; the others after, in their order."""
    dates = sorted(r['db'] for r in rows if r['db'] and not r['why'])
    usual = dates[(len(dates) - 1) // 2] if dates else None
    for r in rows:
        if not r['why'] and usual and r['db'] < usual - behind:
            r['why'] = 'behind'
    healthy = sorted((r for r in rows if not r['why']), key=lambda r: r['took'])
    return healthy + [r for r in rows if r['why']]


def survey(conf=PACMAN_CONF, head=_head, limit=PROBE_MAX):
    """[{list, repos, first, rows}] for each mirror list in use: its first server now (`first`) and the servers looked at,
    ranked (`rows`). The servers of one list are looked at together."""
    out = []
    for path, repos in lists_in_use(conf).items():
        templates = servers(path)
        if not templates:
            continue
        looked = templates[:limit]
        with ThreadPoolExecutor(max_workers=min(8, len(looked))) as pool:
            rows = list(pool.map(lambda t: probe(t, repos[0], head), looked))
        out.append({'list': path, 'repos': repos, 'first': templates[0], 'rows': rank(rows)})
    return out


def best(entry):
    """The healthiest server of one list's survey, or None when none is healthy."""
    for r in entry.get('rows') or []:
        if not r['why']:
            return r['template']
    return None


def backup_path(path, now=None):
    """Where the list is copied before it changes: `<list>.bak-AAAAMMJJ`, `-HHMMSS` added when that day's copy exists."""
    stamp = time.localtime(now if now is not None else time.time())
    day = Path(f'{path}.bak-{time.strftime("%Y%m%d", stamp)}')
    return day if not day.exists() else Path(f'{day}-{time.strftime("%H%M%S", stamp)}')


def put_first(path, template, now=None):
    """Moves the line `Server = <template>` of the list `path` to its top (before the first active server), the list copied
    first. {'ok', 'backup', 'changed'}; never adds a server the list does not have."""
    p = Path(path)
    try:
        lines = p.read_text().splitlines(keepends=True)
    except OSError as e:
        return {'ok': False, 'error': 'read', 'detail': str(e)}
    at = [i for i, line in enumerate(lines) if (m := _SERVER.match(line)) and m.group(1) == template]
    if not at:
        return {'ok': False, 'error': 'unknown_server'}
    first = next(i for i, line in enumerate(lines) if _SERVER.match(line))
    if at[0] == first:
        return {'ok': True, 'changed': False, 'backup': ''}
    line = lines.pop(at[0])
    lines.insert(first, line if line.endswith('\n') else line + '\n')
    copy = backup_path(path, now)
    try:
        shutil.copy2(p, copy)
        tmp = p.with_name(f'.{p.name}.consoledeck')
        tmp.write_text(''.join(lines))
        st = p.stat()
        os.chmod(tmp, st.st_mode & 0o7777)
        try:
            os.chown(tmp, st.st_uid, st.st_gid)
        except OSError:
            pass
        os.replace(tmp, p)
    except OSError as e:
        return {'ok': False, 'error': 'write', 'detail': str(e)}
    return {'ok': True, 'changed': True, 'backup': str(copy)}


def first_servers(conf=PACMAN_CONF):
    """[{list, repos, first}] — the server each list in use puts first now, by name (a file read, nothing asked)."""
    out = []
    for path, repos in lists_in_use(conf).items():
        t = servers(path)
        if t:
            out.append({'list': Path(path).name, 'repos': repos, 'first': host(t[0])})
    return out


def public(survey_rows):
    """What the page shows of a survey: per list, the repositories, the server first now and the servers looked at, by
    name, verdict and age of their database — no URL."""
    out = []
    for e in survey_rows:
        out.append({'list': Path(e['list']).name, 'repos': e['repos'], 'first': host(e['first']), 'first_template': e['first'],
                    'rows': [{'host': r['host'], 'template': r['template'], 'why': r['why'], 'db': r['db'], 'took': r['took']} for r in e['rows']]})
    return out


__all__ = ['BEHIND_S', 'SIG_GAP_S', 'backup_path', 'best', 'first_servers', 'host', 'lists_in_use', 'probe', 'public', 'put_first', 'rank', 'servers',
           'survey', 'url_for']
