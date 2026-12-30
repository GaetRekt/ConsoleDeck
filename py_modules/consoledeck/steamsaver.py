"""Whether Steam's screen saver is on screen, seen from the backend: Steam's browser (CEF) lists its windows on its local
debugging port (127.0.0.1:8080, the one Decky Loader itself talks to). On a BC-250 the screen saver is a window of its own
(« Decky Screensaver » with Decky Animations); one of the player's own (config/uioverrides/screensavers) carries its own
title, « BC250 Console » here, and is served from a host of Steam's, <name>.steamscreensavers.host. Either sign means it shows.
Read only, loopback only, 0.4 s at most."""
import json
import re
import urllib.request

CEF = 'http://127.0.0.1:8080/json'
SAVER = re.compile(r'screen\s*saver', re.I)
SAVER_HOST = re.compile(r'https?://([a-z0-9-]+\.)*steamscreensavers\.host(:\d+)?(/|$)', re.I)


def saver_titles(targets):
    """The titles of the screen saver's windows among CEF's targets."""
    out = []
    for t in targets if isinstance(targets, list) else []:
        title = str((t or {}).get('title') or '') if isinstance(t, dict) else ''
        url = str(t.get('url') or '') if isinstance(t, dict) else ''
        if SAVER.search(title) or SAVER_HOST.match(url):
            out.append(title)
    return out


def _fetch(url, timeout):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # never through a proxy
    with opener.open(url, timeout=timeout) as r:
        return json.loads(r.read(512 * 1024).decode('utf-8', 'replace'))


def saver_shown(fetch=_fetch, timeout=0.4):
    try:
        return bool(saver_titles(fetch(CEF, timeout)))
    except (OSError, ValueError):
        return False


__all__ = ['CEF', 'saver_shown', 'saver_titles']
