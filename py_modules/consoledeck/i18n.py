"""The language of the messages: Steam's own, French or English (English for every other language).

Read at start from Steam's registry file, then set by the panel from the language Steam's interface is really using,
so a change of language in Steam's settings is followed without restarting anything.
"""
import os
import re

_state = {'fr': False}


def from_registry(home):
    """The language Steam keeps in ~/.steam/registry.vdf ('french', 'english'…), or '' when unreadable."""
    try:
        with open(os.path.join(home, '.steam', 'registry.vdf'), encoding='utf-8', errors='replace') as f:
            m = re.search(r'"language"\s+"([^"]+)"', f.read())
        return m.group(1) if m else ''
    except OSError:
        return ''


def set_language(code):
    """'fr', 'fr-FR' or 'french' give French; anything else English."""
    _state['fr'] = str(code or '').lower().startswith('fr')
    return 'fr' if _state['fr'] else 'en'


def french():
    return _state['fr']


def tr(fr, en):
    return fr if _state['fr'] else en


def colon():
    """The separator before a detail: a space before the colon in French, none in English."""
    return ' : ' if _state['fr'] else ': '


# the charter's no-break space (before « : », inside « ») and its narrow no-break space (before « % ; ! ? »)
# are not « printable » for Python: a filter on isprintable() alone dropped them, and the history said « 7% libres ».
KEPT_SPACES = '\u00a0\u202f\u2009'


def shown(value, limit):
    """A text as the console shows it: printable characters and the charter's spaces, trimmed, `limit` at most."""
    return ''.join(ch for ch in str(value or '') if ch.isprintable() or ch in KEPT_SPACES).strip()[:limit]
