"""The sound of the console, run as its user (PipeWire lives in the user's session): the volume from the web remote, the
mute of the rest mode, and the speaker test.

- Volume and mute: `wpctl` (PipeWire), else `pactl` (pipewire-pulse), on the default output. Lists of arguments, no shell,
  in the user's environment (updates.as_user: runuser, the user's XDG_RUNTIME_DIR), with LC_ALL=C so that the answers read
  the same in every language.
- Speaker test: the default output's channels are read from `pactl -f json list sinks` (stereo, 5.1, 7.1…), then a short
  burst of pink noise is played on each channel in turn (« Avant gauche »…), then on all of them together. The sound is
  made here (a WAV with as many channels as the output, silent but for the one tested), written to a temporary file and
  played by `paplay --channel-map=…` (else `pw-play`), at the volume chosen (30 % by default). Never during a game; one
  test at a time; « Arrêter » stops it at once.
"""
import array
import asyncio
import io
import json
import os
import random
import signal
import subprocess
import tempfile
import wave

from . import proc, updates
from .i18n import tr

WPCTL, PACTL, PAPLAY, PW_PLAY = '/usr/bin/wpctl', '/usr/bin/pactl', '/usr/bin/paplay', '/usr/bin/pw-play'
SINK_WP, SINK_PA = '@DEFAULT_AUDIO_SINK@', '@DEFAULT_SINK@'
STEP = 5                         # percent per press of the remote
RATE = 48000
BURST_S, ALL_S, GAP_S = 1.2, 2.0, 0.35

# The order of a speaker test (as speaker-test walks round the room), PulseAudio's names, PipeWire's (SPA) names.
ORDER = ('front-left', 'front-center', 'front-right', 'side-right', 'rear-right', 'rear-center', 'rear-left', 'side-left', 'lfe')
SPA = {'mono': 'MONO', 'front-left': 'FL', 'front-right': 'FR', 'front-center': 'FC', 'lfe': 'LFE', 'rear-left': 'RL',
       'rear-right': 'RR', 'rear-center': 'RC', 'side-left': 'SL', 'side-right': 'SR'}
LABELS = {
    'mono': ('Mono', 'Mono'), 'front-left': ('Avant gauche', 'Front left'), 'front-right': ('Avant droit', 'Front right'),
    'front-center': ('Centre', 'Center'), 'lfe': ('Caisson de basses', 'Subwoofer'), 'rear-left': ('Arrière gauche', 'Rear left'),
    'rear-right': ('Arrière droit', 'Rear right'), 'rear-center': ('Arrière centre', 'Rear center'),
    'side-left': ('Côté gauche', 'Side left'), 'side-right': ('Côté droit', 'Side right'), 'all': ('Tous ensemble', 'All together'),
}


def label(position):
    return tr(*LABELS.get(position, (position, position)))


def _run(cmd, timeout=15, env=None):
    """(returncode, stdout, stderr) of a command, never raising (proc.run), with this module's default delay."""
    return proc.run(cmd, env=env, timeout=timeout)


def user_command(account, argv, exists=os.path.exists):
    """(argv, env) of a command in the console user's session; None without a user or runuser."""
    built = updates.as_user(account, argv, exists=exists)
    if not built:
        return None
    cmd, env = built
    return cmd, {**env, 'LC_ALL': 'C'}


# ---- volume and mute ---------------------------------------------------------------------------------------------------

def volume_argv(tool, step):
    """The command of one press: 'up' / 'down' (5 %, never above 100 %) or 'mute' (toggled)."""
    if tool == WPCTL:
        if step == 'mute':
            return [WPCTL, 'set-mute', SINK_WP, 'toggle']
        return [WPCTL, 'set-volume', '-l', '1.0', SINK_WP, f'{STEP}%{"+" if step == "up" else "-"}']
    if step == 'mute':
        return [PACTL, 'set-sink-mute', SINK_PA, 'toggle']
    return [PACTL, 'set-sink-volume', SINK_PA, f'{"+" if step == "up" else "-"}{STEP}%']


def mute_argv(tool, on):
    return [WPCTL, 'set-mute', SINK_WP, '1' if on else '0'] if tool == WPCTL else [PACTL, 'set-sink-mute', SINK_PA, '1' if on else '0']


def muted_argv(tool):
    return [WPCTL, 'get-volume', SINK_WP] if tool == WPCTL else [PACTL, 'get-sink-mute', SINK_PA]


def set_volume_argv(tool, percent):
    """ (the hub « Paramètres › Son », when Steam's own audio is not there): the output's volume, a whole
    percentage bounded 0 to 100 (never above: `-l 1.0`)."""
    p = max(0, min(100, int(round(float(percent)))))
    return [WPCTL, 'set-volume', '-l', '1.0', SINK_WP, f'{p}%'] if tool == WPCTL else [PACTL, 'set-sink-volume', SINK_PA, f'{p}%']


def parse_volume(out):
    """« Volume: 0.40 [MUTED] » (wpctl): 40; None when unreadable (pactl's answer is not read: wpctl is the console's)."""
    text = (out or '').strip()
    if text.startswith('Volume:'):
        try:
            return max(0, min(100, int(round(float(text.split()[1]) * 100))))
        except (IndexError, ValueError):
            return None
    return None


def parse_muted(out):
    """« Volume: 0.40 [MUTED] » (wpctl) or « Mute: yes » (pactl): True / False; None when unreadable."""
    text = (out or '').strip()
    if text.startswith('Volume:'):
        return '[MUTED]' in text
    if text.startswith('Mute:'):
        return text.split(':', 1)[1].strip().lower() == 'yes'
    return None


class Audio:
    def __init__(self, account, run=_run, exists=os.path.exists):
        self.account, self.run, self.exists = account, run, exists

    def tool(self):
        return WPCTL if self.exists(WPCTL) else PACTL if self.exists(PACTL) else ''

    def _call(self, argv, timeout=15):
        built = user_command(self.account, argv, exists=self.exists)
        if not built:
            return -1, '', 'no user session'
        return self.run(built[0], timeout=timeout, env=built[1])

    def volume(self, step):
        tool = self.tool()
        if not tool or step not in ('up', 'down', 'mute'):
            return {'ok': False, 'error': tr('Réglage du son indisponible.', 'Sound control unavailable.')}
        code, _, err = self._call(volume_argv(tool, step))
        return {'ok': code == 0, **({} if code == 0 else {'error': (err or '').strip()[:200]})}

    def muted(self):
        tool = self.tool()
        if not tool:
            return None
        code, out, _ = self._call(muted_argv(tool))
        return parse_muted(out) if code == 0 else None

    def set_mute(self, on):
        tool = self.tool()
        if not tool:
            return False
        return self._call(mute_argv(tool, on))[0] == 0

    def state(self):
        """The output's volume (0-100, None unread) and mute, for the hub « Paramètres › Son »."""
        tool = self.tool()
        if not tool:
            return {'ok': False}
        code, out, _ = self._call(muted_argv(tool))
        if code != 0:
            return {'ok': False}
        return {'ok': True, 'muted': parse_muted(out), 'volume': parse_volume(out) if tool == WPCTL else None}

    def set_volume(self, percent):
        tool = self.tool()
        if not tool:
            return False
        try:
            argv = set_volume_argv(tool, percent)
        except (TypeError, ValueError):
            return False
        return self._call(argv)[0] == 0


# ---- the speaker test ----------------------------------------------------------------------------------------------------

def positions_of(sink):
    """The channels of an output as `pactl -f json` gives them ('front-left,front-right' or a list)."""
    raw = (sink or {}).get('channel_map') or ''
    items = raw if isinstance(raw, list) else str(raw).split(',')
    return [str(p).strip() for p in items if str(p).strip()]


def pick_sink(sinks, default_name=''):
    """The default output among `pactl -f json list sinks`, else the first one; None when there is none."""
    sinks = [s for s in (sinks if isinstance(sinks, list) else []) if isinstance(s, dict) and positions_of(s)]
    return next((s for s in sinks if s.get('name') == default_name), sinks[0] if sinks else None)


def layout(positions):
    """'stereo', '5.1', '7.1', 'mono', else 'N' (the number of channels)."""
    have, n = set(positions), len(positions)
    if n == 1:
        return 'mono'
    if have == {'front-left', 'front-right'}:
        return 'stereo'
    if n == 6 and 'lfe' in have and 'front-center' in have:
        return '5.1'
    if n == 8 and 'lfe' in have and 'front-center' in have:
        return '7.1'
    return str(n)


def test_order(positions):
    """The channels in the order they are played: round the room from the front left, the subwoofer last; any
    channel this list does not know comes after, as the output gives it."""
    known = [p for p in ORDER if p in positions]
    return known + [p for p in positions if p not in known and p != 'mono'] + (['mono'] if 'mono' in positions else [])


def pink_noise(count, seed=7):
    """Pink noise (Paul Kellet's filter on white noise), from -1 to 1."""
    rnd = random.Random(seed)
    b0 = b1 = b2 = b3 = b4 = b5 = b6 = 0.0
    out = []
    for _ in range(count):
        white = rnd.uniform(-1, 1)
        b0 = 0.99886 * b0 + white * 0.0555179
        b1 = 0.99332 * b1 + white * 0.0750759
        b2 = 0.96900 * b2 + white * 0.1538520
        b3 = 0.86650 * b3 + white * 0.3104856
        b4 = 0.55000 * b4 + white * 0.5329522
        b5 = -0.7616 * b5 - white * 0.0168980
        out.append((b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11)
        b6 = white * 0.115926
    return out


def wav_bytes(channels, active, seconds, rate=RATE, seed=7):
    """A WAV of `channels` channels (16 bits) holding a burst of pink noise on the channels whose index is in `active`,
    silence on the others, faded in and out over 30 ms (no click)."""
    count = max(1, int(seconds * rate))
    fade = max(1, int(0.03 * rate))
    noise = pink_noise(count, seed)
    samples = array.array('h', bytes(2 * count * channels))
    active = [i for i in active if 0 <= i < channels]
    for n, value in enumerate(noise):
        gain = min(1.0, n / fade, (count - 1 - n) / fade)
        sample = int(max(-1.0, min(1.0, value * gain)) * 32767)
        base = n * channels
        for i in active:
            samples[base + i] = sample
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(samples.tobytes())
    return buf.getvalue()


def play_argv(tool, sink, positions, volume_pct, path):
    """The command that plays `path` (a WAV with one channel per position) on output `sink`, at `volume_pct`."""
    pct = max(0, min(100, int(volume_pct)))
    if tool == PAPLAY:
        return [PAPLAY, f'--device={sink}', f'--channel-map={",".join(positions)}', f'--volume={round(65536 * pct / 100)}', path]
    return [PW_PLAY, f'--target={sink}', f'--channel-map={",".join(SPA.get(p, p.upper()) for p in positions)}',
            f'--volume={pct / 100:.2f}', path]


class SpeakerTest:
    """One test at a time: `start()` reads the output and plays in the background; `status()` says where it is."""

    def __init__(self, audio, game_running, exists=os.path.exists, sleep=asyncio.sleep):
        self.audio, self.game_running, self.exists, self.sleep = audio, game_running, exists, sleep
        self.task = None
        self.proc = None
        self.now = {'running': False, 'step': '', 'layout': '', 'error': ''}

    def player(self):
        return PAPLAY if self.exists(PAPLAY) else PW_PLAY if self.exists(PW_PLAY) else ''

    def read_output(self):
        """(sink name, positions) of the default output; (None, error text) when it cannot be read."""
        code, out, err = self.audio._call([PACTL, '-f', 'json', 'list', 'sinks'])
        if code != 0:
            return None, tr('Les sorties audio ne sont pas lisibles (pactl).', 'The audio outputs cannot be read (pactl).')
        try:
            sinks = json.loads(out)
        except ValueError:
            return None, tr('Réponse de pactl illisible.', 'Unreadable answer from pactl.')
        default = self.audio._call([PACTL, 'get-default-sink'])[1].strip()
        sink = pick_sink(sinks, default)
        if not sink:
            return None, tr('Aucune sortie audio.', 'No audio output.')
        return sink.get('name', ''), positions_of(sink)

    async def start(self, volume_pct):
        if self.running():
            return {'ok': False, 'error': tr('Un test est déjà en cours.', 'A test is already running.')}
        if self.game_running():
            return {'ok': False, 'error': tr('Un jeu est lancé : le test attendra.', 'A game is running: the test will wait.')}
        player = self.player()
        if not player or not self.audio.account:
            return {'ok': False, 'error': tr('Aucun lecteur audio (paplay ou pw-play).', 'No audio player (paplay or pw-play).')}
        name, positions = await asyncio.to_thread(self.read_output)
        if name is None:
            return {'ok': False, 'error': positions}
        self.now = {'running': True, 'step': '', 'layout': layout(positions), 'error': ''}
        self.task = asyncio.get_event_loop().create_task(self._play(player, name, positions, volume_pct))
        return {'ok': True, 'layout': self.now['layout'], 'channels': [{'id': p, 'label': label(p)} for p in test_order(positions)]}

    def running(self):
        return self.task is not None and not self.task.done()

    async def _play_one(self, player, name, positions, active, seconds, volume_pct):
        fd, path = tempfile.mkstemp(prefix='consoledeck-speakers-', suffix='.wav')
        try:
            with os.fdopen(fd, 'wb') as f:
                f.write(await asyncio.to_thread(wav_bytes, len(positions), active, seconds))
            os.chmod(path, 0o644)       # read by the console's user
            built = user_command(self.audio.account, play_argv(player, name, positions, volume_pct, path), exists=self.exists)
            if not built:
                raise OSError('runuser')
            self.proc = await asyncio.create_subprocess_exec(*built[0], env=built[1], stdin=subprocess.DEVNULL,
                                                             stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                                                             start_new_session=True)   # « Arrêter » stops the player too
            _, err = await self.proc.communicate()
            if (self.proc.returncode or 0) > 0:        # < 0: stopped by « Arrêter »
                raise OSError((err or b'').decode('utf-8', 'replace').strip()[:200] or f'exit {self.proc.returncode}')
        finally:
            self.proc = None
            try:
                os.unlink(path)
            except OSError:
                pass

    async def _play(self, player, name, positions, volume_pct):
        try:
            for position in test_order(positions):
                if self.game_running():
                    break
                self.now['step'] = position
                await self._play_one(player, name, positions, [positions.index(position)], BURST_S, volume_pct)
                await self.sleep(GAP_S)
            if not self.game_running():
                self.now['step'] = 'all'
                await self._play_one(player, name, positions, list(range(len(positions))), ALL_S, volume_pct)
        except asyncio.CancelledError:
            raise
        except OSError as exc:
            self.now['error'] = str(exc)
        finally:
            self.now.update(running=False, step='')

    def cut_now(self):
        """At unload (stopping.py): the player killed and its task cancelled, nothing awaited."""
        proc, task = self.proc, self.task
        if proc is not None:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                try:
                    proc.kill()
                except ProcessLookupError:
                    pass
        if task is not None and not task.done():
            task.cancel()
        self.now.update(running=False, step='')

    async def stop(self):
        proc, task = self.proc, self.task
        if proc is not None:
            try:
                os.killpg(proc.pid, signal.SIGKILL)   # runuser and the player under it
            except (ProcessLookupError, PermissionError):
                try:
                    proc.kill()
                except ProcessLookupError:
                    pass
        if task is not None and not task.done():
            task.cancel()
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
        self.now.update(running=False, step='')
        return {'ok': True}

    def status(self):
        step = self.now.get('step') or ''
        return {**self.now, 'label': label(step) if step else ''}


__all__ = ['Audio', 'LABELS', 'ORDER', 'SpeakerTest', 'layout', 'mute_argv', 'parse_muted', 'pick_sink', 'pink_noise',
           'play_argv', 'positions_of', 'test_order', 'volume_argv', 'wav_bytes', 'user_command']
