"""« Mode de ce jeu »: a profile of BC-250 Performance chosen per game, made active while the game runs.

BC-250 Performance (the plugin `bc250-power` of mix3d, installed apart) keeps its own profiles and the active one in its
settings folder, and applies one to the GPU governor when it is made active. ConsoleDeck never creates, changes nor
applies a profile itself: its frontend asks BC-250 Performance, through Decky, to make one of *its* profiles active
(`set_active_profile`, the same call its own panel makes), and only one whose id it has just read from its list.

This module only keeps two things, both cleaned here:
- the setting `game_modes` (maintenance.DEFAULTS): '<app id>' -> the id of a profile (absent: « Aucun », nothing changes);
- the note of a mode put in place for a game (`gamemode.json`, in the plugin's settings folder, beside its settings):
  the game, the profile active before it, the profile ConsoleDeck made active. It is written *before* the switch, so that
  the profile of before always comes back: at the game's end, or at the next load of ConsoleDeck when the game ended
  meanwhile (a reload of Decky, a reboot during a game: BC-250 Performance keeps its active profile across a reboot, so
  the note is kept across one too). It is taken away once the profile of before is back, or when the player chose
  another profile by hand during the game (that choice is left as it is).
"""
import json
import time
from pathlib import Path

from . import proc

NOTE_FILE = 'gamemode.json'
APPID_MAX = 0xFFFFFFFF
PROFILE_ID_MAX = 64
MAX_GAMES = 500
BC250_PLUGIN = 'BC-250 Performance'      # its name in Decky (plugin.json), through which its methods are called


def appid(value):
    """A Steam app id (non-Steam shortcuts included: 32 bits), else 0."""
    if isinstance(value, bool):
        return 0
    try:
        n = int(str(value).strip())
    except (TypeError, ValueError):
        return 0
    return n if 0 < n <= APPID_MAX else 0


def profile_id(value):
    """The id of a profile of BC-250 Performance as text (it makes them from the time in milliseconds), printable, at most
    64 characters; '' for anything else."""
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        return ''
    text = str(value).strip()
    if not text or len(text) > PROFILE_ID_MAX or not all(ch.isprintable() for ch in text):
        return ''
    return text


def clean_modes(raw):
    """{'<app id>': '<profile id>'}: the games that have a mode of their own (« Aucun » is no entry)."""
    out = {}
    for key, value in (raw.items() if isinstance(raw, dict) else []):
        n, pid = appid(key), profile_id(value)
        if n and pid and len(out) < MAX_GAMES:
            out[str(n)] = pid
    return out


def clean_note(raw):
    """The note of a mode put in place, or None: {'appid', 'before', 'applied', 'at'}. `before` and `applied` are both
    needed (without a profile of before, nothing is switched: it could not be given back)."""
    if not isinstance(raw, dict):
        return None
    n, before, applied = appid(raw.get('appid')), profile_id(raw.get('before')), profile_id(raw.get('applied'))
    if not (n and before and applied):
        return None
    try:
        at = int(raw.get('at') or 0)
    except (TypeError, ValueError):
        at = 0
    return {'appid': n, 'before': before, 'applied': applied, 'at': max(0, at)}


class NoteFile:
    """The note, in one small file written whole (written beside, then renamed)."""

    def __init__(self, folder):
        self.path = Path(folder) / NOTE_FILE

    def read(self):
        try:
            return clean_note(json.loads(self.path.read_text()))
        except (OSError, ValueError):
            return None

    def write(self, raw, now=None):
        note = clean_note({**(raw or {}), 'at': int(time.time() if now is None else now)})
        if note is None:
            return None
        proc.write_whole(self.path, json.dumps(note))
        return note

    def clear(self):
        try:
            self.path.unlink()
        except FileNotFoundError:
            pass
        return None
