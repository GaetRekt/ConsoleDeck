"""The colours of ConsoleDeck's pages outside Steam: the web remote on the phone (remote_page.py) and the time on the
rest's black (rest.py). Those of the console's look in ConsoleDeck's place, told by the interface at its load and at each
saved change of the look (page_look, src/lookSync.ts pageColours); until then the default palette's own, exported from
src/ui/palettes.ts into look_default.json. No colour is written here: what is not « #rrggbb » or « rgba(…) » is refused
whole, the last good ones stay."""
import json
import re
from pathlib import Path

KEYS = ('ink', 'raised', 'key', 'key2', 'line', 'text', 'dim', 'mute', 'accent', 'onAccent', 'warn', 'clock')
_HEX = re.compile(r'#[0-9a-fA-F]{6}')
_RGBA = re.compile(r'rgba\((\d{1,3}),(\d{1,3}),(\d{1,3}),(0|1|0?\.\d{1,4})\)')


def valid(value):
    """A colour as the pages may write it into their style, or None."""
    value = str(value or '').strip()
    if _HEX.fullmatch(value):
        return value.lower()
    m = _RGBA.fullmatch(value)
    if m and all(int(x) <= 255 for x in m.groups()[:3]):
        return value
    return None


def clean(raw):
    """Every key, each a colour of that form; None when one is missing or wrong (refused whole)."""
    if not isinstance(raw, dict):
        return None
    got = {k: valid(raw.get(k)) for k in KEYS}
    return got if all(got.values()) else None


def _load_default():
    out = clean(json.loads(Path(__file__).with_name('look_default.json').read_text(encoding='utf-8')))
    assert out, 'look_default.json: run node tools/export_page_look.cjs'
    return out


DEFAULT = _load_default()


def colours(raw=None):
    """`raw` when it is a whole look of colours, else the default palette's."""
    return clean(raw) or dict(DEFAULT)


def remote_root(raw=None):
    """The web remote's custom properties (its former names kept: --mint is the accent, --raise the raised surface)."""
    c = colours(raw)
    return (f":root{{--ink:{c['ink']};--raise:{c['raised']};--key:{c['key']};--key2:{c['key2']};--line:{c['line']};"
            f"--text:{c['text']};--dim:{c['dim']};--mute:{c['mute']};--mint:{c['accent']};--on-mint:{c['onAccent']};"
            f"--warn:{c['warn']};--ease:cubic-bezier(.2,.8,.2,1)}}")


__all__ = ['DEFAULT', 'KEYS', 'clean', 'colours', 'remote_root', 'valid']
