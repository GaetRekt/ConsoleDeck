"""« Volume de ce jeu »: the volume of the running game only,
0 to 150 %, kept by AppID and put back when the game's sound appears again. Steam's own sound, the interface's and
MediaDeck's (Steam's browser) are never touched.

Adapted from Guided's gamevol.py (Guided v1.7.1, MIT License, Copyright (c) 2026 Michael Palma and the Guided contributors;
notice in THIRD_PARTY_NOTICES.md): the game's processes carry SteamAppId / SteamGameId in their environment (Proton,
native, non-Steam shortcuts alike); their audio streams (sink inputs) are found by application.process.id, else by the
process's name (a Proton stream that only names itself), and changed with pactl. Changed here: the processes are read by
the console's user, never by root (a short `python3 -I` run under runuser that prints PIDs and names only — no environment
leaves it, nothing is logged); Steam's streams are left out by name; the value is bounded and kept per game.
"""
import json

from . import audio, proc

PACTL = '/usr/bin/pactl'
PYTHON = '/usr/bin/python3'
MAX = 150
# streams that are never a game's: Steam's browser (the interface, MediaDeck), the compositor, recorders
NOT_GAMES = {'steam', 'steamwebhelper', 'steam web helper', 'chromium', 'chrome', 'cef', 'gamescope', 'parec', 'pw-record', 'pw-cat',
             'mediadeck', 'speech-dispatcher'}
# helper processes of Steam, Proton / Wine and the runtime: never the name of the game's own audio stream (Guided's list)
HELPERS = {'steam', 'steam-runtime-l', 'reaper', 'srt-bwrap', 'pv-adverb', 'python3', 'wineserver', 'services', 'winedevice',
           'svchost', 'plugplay', 'explorer', 'rpcss', 'tabtip', 'xalia', 'lsass', 'conhost', 'start', 'winedbg', 'dualsense_wired'}

# Run by the console's user (runuser): the PIDs whose environment names the game, and their names. Prints JSON only.
SCAN = r"""
import json, os, sys
want = {('SteamAppId=' + sys.argv[1]).encode(), ('SteamGameId=' + sys.argv[1]).encode()}
me, out = os.getuid(), []
for n in os.listdir('/proc'):
    if not n.isdigit():
        continue
    try:
        if os.stat('/proc/' + n).st_uid != me:
            continue
        with open('/proc/' + n + '/environ', 'rb') as f:
            env = set(f.read().split(b'\0'))
        if not (env & want):
            continue
        with open('/proc/' + n + '/comm') as f:
            out.append([int(n), f.read().strip()])
    except OSError:
        continue
print(json.dumps(out))
"""


def _run(argv, env=None, timeout=6):
    """(returncode, stdout, stderr) of a command, never raising (proc.run), with this module's default delay."""
    return proc.run(argv, env=env, timeout=timeout)


def clean_volumes(value):
    """{appid (str of digits): percent 0..150}; at most 200 games, anything else dropped."""
    out = {}
    if isinstance(value, dict):
        for k, v in list(value.items())[:200]:
            key = str(k).strip()
            if not key.isdigit() or len(key) > 12:
                continue
            try:
                n = int(v)
            except (TypeError, ValueError):
                continue
            out[key] = max(0, min(MAX, n))
    return out


def _bare(name):
    n = str(name or '').strip().lower()
    return n[:-4] if n.endswith('.exe') else n


def game_processes(account, appid, run=_run):
    """[(pid, name)] of the game's processes, read by the console's user; [] when none or when it cannot be read."""
    if not str(appid).isdigit():
        return []
    built = audio.user_command(account, [PYTHON, '-I', '-c', SCAN, str(appid)])
    if not built:
        return []
    code, out, _ = run(built[0], env=built[1])
    if code != 0:
        return []
    try:
        return [(int(p), str(c)) for p, c in json.loads(out or '[]')][:400]
    except (ValueError, TypeError):
        return []


def streams_of(sink_inputs, procs):
    """The sink inputs (pactl -f json list sink-inputs) that are the game's: by process id, else by its process's name.
    Steam's streams never."""
    pids = {p for p, _ in procs}
    names = {n for n in (_bare(c) for _, c in procs) if len(n) >= 3 and n not in HELPERS}
    found = []
    for s in sink_inputs if isinstance(sink_inputs, list) else []:
        props = (s or {}).get('properties') or {}
        label = _bare(props.get('application.name') or props.get('node.name') or '')
        binary = _bare(props.get('application.process.binary') or '')
        if label in NOT_GAMES or binary in NOT_GAMES:
            continue
        try:
            pid = int(props.get('application.process.id') or 0)
        except (TypeError, ValueError):
            pid = 0
        if pid:
            if pid in pids:
                found.append(s)
            continue
        if label and label in names:
            found.append(s)
    return found


def _sink_inputs(account, run):
    built = audio.user_command(account, [PACTL, '-f', 'json', 'list', 'sink-inputs'])
    if not built:
        return []
    code, out, _ = run(built[0], env=built[1])
    if code != 0:
        return []
    try:
        return json.loads(out or '[]')
    except ValueError:
        return []


def _percent(stream):
    vals = []
    for c in ((stream or {}).get('volume') or {}).values():
        try:
            vals.append(int(str((c or {}).get('value_percent', '100%')).rstrip('%') or 100))
        except ValueError:
            continue
    return round(sum(vals) / len(vals)) if vals else 100


def get(account, appid, run=_run):
    """{'ok', 'streams', 'volume'}: the game's volume now (the mean of its streams), 0 streams when it plays nothing yet."""
    if not str(appid).isdigit():
        return {'ok': False, 'error': 'bad-id'}
    streams = streams_of(_sink_inputs(account, run), game_processes(account, appid, run))
    if not streams:
        return {'ok': True, 'streams': 0}
    return {'ok': True, 'streams': len(streams), 'volume': round(sum(_percent(s) for s in streams) / len(streams))}


def set_volume(account, appid, value, run=_run):
    """Every stream of the game to `value` % (bounded 0..150). ok is false when the game plays nothing yet."""
    if not str(appid).isdigit():
        return {'ok': False, 'error': 'bad-id'}
    try:
        value = max(0, min(MAX, int(value)))
    except (TypeError, ValueError):
        return {'ok': False, 'error': 'bad-value'}
    streams = streams_of(_sink_inputs(account, run), game_processes(account, appid, run))
    done = 0
    for s in streams:
        built = audio.user_command(account, [PACTL, 'set-sink-input-volume', str(int(s['index'])), f'{value}%'])
        if built and run(built[0], env=built[1])[0] == 0:
            done += 1
    return {'ok': done > 0, 'streams': len(streams), 'volume': value}


__all__ = ['MAX', 'clean_volumes', 'game_processes', 'get', 'set_volume', 'streams_of']


# ---- Guided's notice (MIT License), for the parts adapted from its gamevol.py ----------------------------------------------
# MIT License
#
# Copyright (c) 2026 Michael Palma
# Copyright (c) 2026 Guided contributors (formerly Guided360)
#
# Permission is hereby granted, free of charge, to any person obtaining a copy
# of this software and associated documentation files (the "Software"), to deal
# in the Software without restriction, including without limitation the rights
# to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
# copies of the Software, and to permit persons to whom the Software is
# furnished to do so, subject to the following conditions:
#
# The above copyright notice and this permission notice shall be included in all
# copies or substantial portions of the Software.
#
# THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
# IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
# FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
# AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
# LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
# OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
# SOFTWARE.
