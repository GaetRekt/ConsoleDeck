"""The page « Son »: what the console knows of its sound,
read once when the page opens, never in a loop and never as root for the session's sound server.

  - what the TV says it plays (its ELD, /proc/asound/card*/eld#*, readable by anyone): the channels of plain PCM and the
    compressed formats it decodes. On a TV: PCM in stereo only (AC-3, DTS and E-AC-3 are for a receiver's
    pass-through, which the console does not do) — the reason the page warns against choosing 5.1 or 7.1;
  - the output in use (PipeWire's default sink, through pactl as the console's user): its name, its layout;
  - Audio Loader's pack and volumes (its config.json in the user's homebrew/sounds), shown only: Audio Loader reads them at
    its own start, so writing them here would not change what plays (its panel is one press away).
"""
import json
import re
from pathlib import Path

from . import audio

ASOUND = Path('/proc/asound')
_LINE = re.compile(r'^(\w+)\s+(.*)$')
_CODING = re.compile(r'\[0x[0-9a-f]+\]\s*(.+)$', re.I)


def parse_eld(text):
    """One ELD file: {monitor, connection, pcm_channels, formats: [{coding, channels}]}; None when no monitor is there."""
    fields = {}
    for line in str(text or '').splitlines():
        m = _LINE.match(line.strip())
        if m:
            fields[m.group(1)] = m.group(2).strip()
    if fields.get('monitor_present') != '1' or fields.get('eld_valid') != '1':
        return None
    formats = []
    for i in range(int(fields.get('sad_count', '0') or 0) if str(fields.get('sad_count', '')).isdigit() else 0):
        coding = _CODING.search(fields.get(f'sad{i}_coding_type', '') or '')
        channels = fields.get(f'sad{i}_channels', '')
        if coding and channels.isdigit():
            formats.append({'coding': coding.group(1).strip()[:40], 'channels': int(channels)})
    pcm = [f['channels'] for f in formats if f['coding'].upper() == 'LPCM']
    return {'monitor': fields.get('monitor_name', '')[:60], 'connection': fields.get('connection_type', '')[:20],
            'pcm_channels': max(pcm) if pcm else 0, 'formats': formats}


def screens(root=ASOUND):
    """The ELD of every connected screen (HDMI or DisplayPort) that says one."""
    out = []
    try:
        files = sorted(root.glob('card*/eld#*'))
    except OSError:
        return out
    for f in files:
        try:
            eld = parse_eld(f.read_text(errors='replace'))
        except OSError:
            continue
        if eld:
            out.append(eld)
    return out


def default_output(sound):
    """{name, description, layout, channels} of the default output, through pactl as the console's user; None when unread."""
    code, out, _ = sound._call([audio.PACTL, '-f', 'json', 'list', 'sinks'])
    if code != 0:
        return None
    try:
        sinks = json.loads(out)
    except ValueError:
        return None
    default = sound._call([audio.PACTL, 'get-default-sink'])[1].strip()
    sink = audio.pick_sink(sinks, default)
    if not sink:
        return None
    positions = audio.positions_of(sink)
    return {'name': str(sink.get('name') or '')[:120], 'description': str(sink.get('description') or '')[:120],
            'layout': audio.layout(positions), 'channels': len(positions)}


def audio_loader(home):
    """Audio Loader's choices ({pack, music, sound_volume, music_volume}), or None without its config."""
    try:
        raw = json.loads((Path(home or '/nonexistent') / 'homebrew' / 'sounds' / 'config.json').read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(raw, dict):
        return None

    def vol(x):
        try:
            return max(0.0, min(1.0, float(x)))
        except (TypeError, ValueError):
            return None
    return {'pack': str(raw.get('selected_pack') or '')[:80], 'music': str(raw.get('selected_music') or '')[:80],
            'sound_volume': vol(raw.get('sound_volume')), 'music_volume': vol(raw.get('music_volume'))}


def overview(sound, home, root=ASOUND):
    """What the page shows. `surround_risk`: the output is set to more channels than the TV plays as PCM."""
    tvs = screens(root)
    out = default_output(sound)
    pcm = max((t['pcm_channels'] for t in tvs), default=0)
    return {'screens': tvs, 'output': out, 'audio_loader': audio_loader(home),
            'surround_risk': bool(out and pcm and out['channels'] > pcm)}


__all__ = ['audio_loader', 'default_output', 'overview', 'parse_eld', 'screens']
