"""The TV's signal cut during the rest (gamescope issue #2597).

gamescope 3.17 (a BC-250's) has a debug variable for it: `drm_sleep_external_screen` — 1 stops the external screen
(the CRTC goes inactive: the TV sees no signal and goes to its own standby), 0 lights it again. `gamescopectl` sets it,
as the console's user, in its session (XDG_RUNTIME_DIR, the socket gamescope-0): no root, no file written.

What the kernel then says of each connector (/sys/class/drm/card*-<connector>/dpms: On or Off) is how the result is
checked, without seeing the TV:
  - off(): asked once; True when every external connector that is connected reads Off within 3 s. Whatever it reads,
    the console's black page stays drawn under it (rest.tsx), so a TV that ignores the cut still shows black.
  - on(): asked once; when a connector does not read On again within 3 s, the fallback « 1 then 0 » is sent (a fresh
    cut and light, as gamescope wants it after a mode it did not finish), and read again. Not when no external screen is
    connected (a TV unplugged, or whose standby drops the link): gamescope, told 0, lights it when it comes back. The state of every attempt is
    returned for the log; the black page goes away only after this, so the picture comes back with the console's.
A screen put to sleep by a rest that a crash of Decky cut short is lit again at the next start (main.py, state file).
Nothing here runs by itself; no command is ever given through a shell.
"""
import os
import time
from pathlib import Path

from . import proc

GAMESCOPECTL = '/usr/bin/gamescopectl'
VARIABLE = 'drm_sleep_external_screen'
DRM = Path('/sys/class/drm')
INTERNAL = ('eDP', 'LVDS', 'DSI')      # a laptop's or a handheld's own panel: never touched here
WAIT_S = 3.0
STEP_S = 0.25


def _run(cmd, env=None, timeout=10):
    """(returncode, stdout, stderr) of a command, never raising (proc.run), with this module's default delay."""
    return proc.run(cmd, env=env, timeout=timeout)


def external_connectors(drm=DRM):
    """{name: dpms} of the external connectors that are connected (« card1-DP-1 »: 'On')."""
    out = {}
    try:
        entries = sorted(drm.iterdir())
    except OSError:
        return out
    for entry in entries:
        name = entry.name
        if not name.startswith('card') or '-' not in name:
            continue
        kind = name.split('-', 1)[1]
        if kind.startswith(INTERNAL):
            continue
        try:
            if (entry / 'status').read_text().strip() != 'connected':
                continue
            out[name] = (entry / 'dpms').read_text().strip()
        except OSError:
            continue
    return out


class Screen:
    """`command(argv)`: (argv, env) as the console's user (audio.user_command), or None without a user."""

    def __init__(self, command, run=_run, drm=DRM, exists=os.path.exists, clock=time.monotonic, sleep=time.sleep,
                 wait=WAIT_S):
        self.command, self.run, self.drm, self.exists = command, run, drm, exists
        self.clock, self.sleep, self.wait = clock, sleep, wait
        self.asleep = False          # asked to sleep by this rest (so the wake lights it again, whatever it read)
        self.last = ''               # what the last attempt gave, for the log

    def available(self):
        return self.exists(GAMESCOPECTL) and bool(external_connectors(self.drm)) and self.command([GAMESCOPECTL]) is not None

    def _set(self, value):
        built = self.command([GAMESCOPECTL, VARIABLE, str(int(value))])
        if not built:
            return False
        argv, env = built
        code, _out, err = self.run(argv, env=env)
        if code != 0:
            self.last = f'gamescopectl {VARIABLE} {value}: exit {code} {err.strip()[:160]}'
        return code == 0

    def _reads(self, want):
        """Waits up to `wait` seconds for every connected external connector to read `want`; True when they do."""
        end = self.clock() + self.wait
        while True:
            now = external_connectors(self.drm)
            if now and all(v == want for v in now.values()):
                return True
            if self.clock() >= end:
                self.last = f'dpms {now or "?"} (wanted {want})'
                return False
            self.sleep(STEP_S)

    def off(self):
        """The signal cut: True when the kernel says the screen is off."""
        if not self.available():
            self.last = 'no gamescopectl or no external screen'
            return False
        self.asleep = True               # whatever happens below, the wake asks for the light
        if not self._set(1):
            return False
        return self._reads('Off')

    def on(self):
        """The signal back: once, then « 1 then 0 » once more if a connector still reads Off. True when lit. `asleep`
        stays True while gamescope was never told 0 (gamescopectl failed or timed out): the caller tries again."""
        if not self.asleep:
            return True
        if self._set(0):
            self.asleep = False          # gamescope was told: the signal comes back with the TV
            if self._reads('On'):
                return True
        first = self.last
        if not external_connectors(self.drm):
            return False
        self._set(1)
        self.sleep(0.5)
        ok = False
        if self._set(0):
            self.asleep = False
            ok = self._reads('On')
        self.last = f'{first}; again: {self.last if not ok else "on"}'
        return ok


__all__ = ['GAMESCOPECTL', 'Screen', 'VARIABLE', 'external_connectors']
