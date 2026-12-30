"""The rest mode: the screen goes black, the sound is cut, Steam's downloads pause if chosen, and the first
touch brings everything back. Never a system sleep: S3 does not come back on a BC-250, so nothing
here suspends the machine, and the console keeps doing its updates while it rests.

The screen: the display belongs to gamescope (it holds the DRM master), so nothing here writes to the screen itself.
Two layers, the second over the first:
  - the black page: the frontend draws black over Steam (rest.tsx). A page of Steam's own window stays under its top bar
    and its legend of buttons (seen on a BC-250): the black is therefore a view of Steam's main window
    kept composed above everything (as Steam's notifications and MediaDeck's picture in picture are), loading a black
    page served here, on 127.0.0.1 only, while the console rests (BlackPage). It shows the time, dimmed, moved once a
    minute, and how to wake the console;
  - the signal cut (`rest_screen_off`, on by default): gamescope does have a command for it — the debug
    variable `drm_sleep_external_screen`, set by gamescopectl as the console's user (screen.py; an earlier note here said
    « gamescope gives no DPMS command », which gamescope 3.17 contradicts). The TV then sees no signal and goes to its
    own standby; the wake lights it again before the black page goes, with a fallback when the kernel does not say On.
The backend keeps the state and the sound, and watches the controllers: a press after the grace (the press that put it to
rest is not a wake) ends it, as does any command of the web remote, a button of the black page, or a game starting.

`rest_auto` (off by default): to rest after `rest_minutes` (60 by default, maintenance.DEFAULTS) with no controller
touched and nothing playing — no game, no film or call (the « idle » lock of systemd-logind, as MediaDeck and NovaHome
hold it).

, the full rest (restpower.py): during a game, the rest freezes it (`rest_freeze`, on by default; without it a rest
is refused while a game runs), and the console draws less (`rest_low_power`, on): GPU at its lowest DPM level, CPU in
powersave. Both are given back at the wake, the game thawed before anything else: neither it nor the sound waits for the
TV, whose signal may take seconds to come back (or never does, a TV switched off). The sound is looked at once more when
the signal is back: PipeWire makes the TV's output again with it, muted as it was left.

A rest and a wake never overlap (`turn`): a wake stops a rest that is still beginning, a rest asked during a wake begins
once the wake has given everything back.
"""
import asyncio
import time

from . import page_look

FREEZE_SETTLE_S = 1.5   # the black page on the TV before the game is frozen
REST_MINUTES = 60     # the same default as maintenance.DEFAULTS['rest_minutes'], when the settings say none
RELIGHT_TRIES, RELIGHT_S = 6, 5.0   # gamescopectl that failed at the wake: tried again every 5 s, six times
GRACE_S = 4          # the press that asked for the rest, and its release seen two seconds later, are not a wake


BLACK = (b'<!doctype html><html style="background:#000"><head><meta charset="utf-8"><title>ConsoleDeck</title></head>'
         b'<body style="margin:0;background:#000;cursor:none;overflow:hidden"></body></html>')

# The black page with the time: dimmed (the look's dim words a third lit on black, page_look.py `clock`), the hour written as the console's other clocks write it (« 03:36 »
# on 24 hours, « 3:36 AM » on 12, figures of fixed width) in the drawing of the home's screen saver (Fira Sans, 650), and a short line, moved to another
# place once a minute — one timer per minute, set on the minute; nothing else runs. `{hint}` in the console's language.
CLOCK_PAGE = """<!doctype html><html style="background:#000"><head><meta charset="utf-8"><title>ConsoleDeck</title>
<style>html,body{margin:0;height:100%;background:#000;cursor:none;overflow:hidden;font-family:'Fira Sans',sans-serif}
#c{position:absolute;color:{clock};text-align:center;line-height:1.3}#t{font-size:80px;font-weight:650;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}#p{font-size:.28em;font-weight:400;letter-spacing:0;margin-left:.3em}#h{font-size:18px;margin-top:12px}</style>
</head><body><div id="c"><div id="t"><span id="n"></span><span id="p"></span></div><div id="h">{hint}</div></div><script>
var c=document.getElementById('c'),n=document.getElementById('n'),p=document.getElementById('p'),h24={h24};
function tick(){{var d=new Date(),H=d.getHours(),M=('0'+d.getMinutes()).slice(-2);
n.textContent=h24?('0'+H).slice(-2)+':'+M:((H%12)||12)+':'+M;p.textContent=h24?'':H<12?' AM':' PM';
c.style.left=(10+Math.random()*60)+'%';c.style.top=(12+Math.random()*60)+'%';
setTimeout(tick,60000-d.getSeconds()*1000-d.getMilliseconds()+50);}}tick();</script></body></html>"""


def black_page(hint='', h24=True, french=True, look=None):
    """The black page's bytes: the time and `hint` (« Une touche réveille la console »), or plain black without a hint.
    `look`: the colours of the console's look (page_look.py), the default palette's when it gives none."""
    if not hint:
        return BLACK
    safe = ''.join(ch for ch in str(hint) if ch.isprintable() and ch not in '<>&"\\')[:120]
    page = CLOCK_PAGE.replace('{{', '\x00').replace('}}', '\x01')
    page = page.replace('{hint}', safe).replace('{h24}', 'true' if h24 else 'false').replace('{clock}', page_look.colours(look)['clock'])
    return page.replace('\x00', '{').replace('\x01', '}').encode('utf-8')


class BlackPage:
    """A black page on 127.0.0.1, on a port the system picks, only while the console rests: what the frontend's view
    over Steam loads. It answers the same few bytes to anything, reads nothing, and closes after each answer."""

    def __init__(self, page=lambda: BLACK):
        self.server = None
        self.port = 0
        self.page = page            # the bytes answered, read at each answer (the language may change)

    async def _client(self, reader, writer):
        try:
            await asyncio.wait_for(reader.readuntil(b'\r\n\r\n'), 5)
            try:
                body = self.page() or BLACK
            except Exception:  # noqa: BLE001 — black, whatever the page's words gave
                body = BLACK
            writer.write(b'HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\n'
                         b'Content-Length: %d\r\nConnection: close\r\n\r\n%s' % (len(body), body))
            await writer.drain()
        except (asyncio.TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, ConnectionError, OSError, ValueError):
            pass
        finally:
            try:
                writer.close()
            except Exception:
                pass

    async def start(self):
        if self.server is None:
            self.server = await asyncio.start_server(self._client, host='127.0.0.1', port=0, limit=4096)
            self.port = self.server.sockets[0].getsockname()[1]
        return f'http://127.0.0.1:{self.port}/'

    async def stop(self):
        server, self.server = self.server, None
        if server is not None:
            server.close()
            try:
                await asyncio.wait_for(server.wait_closed(), 3)
            except (asyncio.TimeoutError, Exception):
                pass

    def cut_now(self):
        """At unload: the page no longer listens (its server closed, nothing awaited)."""
        server, self.server = self.server, None
        if server is not None:
            server.close()


def auto_due(settings, idle_s, game, inhibited, resting):
    """Whether the console should go to rest by itself now."""
    if not settings.get('rest_auto') or resting or game or inhibited:
        return False
    return idle_s >= int(settings.get('rest_minutes') or REST_MINUTES) * 60


class Rest:
    """`audio`: audio.Audio (mute); `emit(kind, **data)` (async) tells the frontend; `watch`: activity.InputWatch.
    `screen`: screen.Screen (the signal cut), or None. `remember(key, value)`: writes what a restart must know to the
    backend's state file — `muted_by_rest` (the sound cut by this rest: given back at the next start if the rest did not
    end) and `screen_asleep` (the signal cut: lit again at the next start)."""

    def __init__(self, audio, emit, watch, clock=time.time, black=None, freezer=None, power=None, settle=FREEZE_SETTLE_S,
                 screen=None, remember=None, steady=time.monotonic):
        self.audio, self.emit, self.watch, self.clock = audio, emit, watch, clock
        self.settle = settle        # seconds between the black page and the freeze
        self.black = black          # BlackPage, or None (then the frontend draws its own black page only)
        self.freezer = freezer      # restpower.Freezer, or None: no game is ever frozen
        self.power = power          # restpower.PowerSaver, or None: the power drawn is left alone
        self.screen = screen        # screen.Screen, or None: the black page only
        self.remember = remember or (lambda key, value: None)
        self.screen_off = False     # the kernel said the signal is cut
        self.frozen = 0             # processes of the game stopped by this rest
        self.freezing = False       # the black page shown, the game about to be frozen: it does not end the rest
        self.resting = False
        self.since = 0.0
        self.muted_by_us = False
        self.source = ''
        self.steady = steady        # for how long nobody is there: a clock that is never set, and stands still asleep
        self.turn = asyncio.Lock()
        self.woke_at = None         # the last end of a rest (steady clock): the rest by itself waits its minutes after it
        self.relight, self.relight_wait = None, RELIGHT_S   # the signal asked again after a wake where gamescopectl failed
        self.note_activity()        # a command of the remote, or the end of a rest, counts as someone there

    def note_activity(self):
        self.last_activity, self.active_at = self.clock(), self.steady()

    def idle_seconds(self):
        """Since when nobody is there, neither at a controller nor at the phone: the one answer for the rest, the installs
        and the reboots (activity.rest_state takes it as its `watch`)."""
        return min(self.watch.idle_seconds(), max(0, int(self.steady() - self.active_at)))

    def woken(self):
        """A controller touched after the grace."""
        return self.resting and self.watch.last > self.since + GRACE_S

    async def start(self, settings, source='button', game=False, inherit_mute=False):
        """`game`: a game runs. It is frozen when `rest_freeze` is on; the caller refuses the rest otherwise.

        the black page first, the freeze after `settle` seconds. A game stopped while it holds the screen stops
        gamescope's composition too: the TV kept the last picture (the home, a menu) instead of the black page (seen on
        a BC-250: two captures a minute apart, the same to the byte)."""
        if self.resting:
            return {'ok': True, 'resting': True}
        async with self.turn:
            # the rest by itself, decided before a wake that came meanwhile (rest_end from a page, the phone, a tool, while
            # the loop looked at the game): someone is there now, the console stays awake
            if source == 'auto' and self.woke_at is not None \
                    and self.steady() - self.woke_at < int(settings.get('rest_minutes') or REST_MINUTES) * 60:
                return {'ok': True, 'resting': False}
            return await self._start(settings, source, game, inherit_mute)

    async def _start(self, settings, source, game, inherit_mute):
        if self.resting:
            return {'ok': True, 'resting': True}
        if self.relight is not None and not self.relight.done():
            self.relight.cancel()             # a new rest: its own wake lights the signal
        self.resting, self.since, self.source = True, self.clock(), source
        self.frozen = 0
        will_freeze = bool(game and self.freezer is not None and settings.get('rest_freeze', True))
        self.muted_by_us = False
        if inherit_mute and settings.get('rest_mute', True):
            # the rest taken up again after a reboot of maintenance: the sound this rest cut is still cut (WirePlumber
            # keeps the mute across a reboot), and still this rest's to give back
            self.muted_by_us = True
            self.remember('muted_by_rest', True)
        elif settings.get('rest_mute', True):
            # wpctl through runuser: in a thread, the event loop goes on meanwhile
            before = await asyncio.to_thread(self.audio.muted)
            if before is False:
                self.remember('muted_by_rest', True)   # written first: a crash between the two still gives it back
                if await asyncio.to_thread(self.audio.set_mute, True):
                    self.muted_by_us = True       # given back at the wake; a sound already cut stays cut
                else:
                    self.remember('muted_by_rest', False)
        url = ''
        if self.black is not None:
            try:
                url = await self.black.start()
            except OSError:
                url = ''
        await self.emit('rest', on=True, pause_downloads=bool(settings.get('rest_pause_downloads')), source=source, black=url,
                        frozen=will_freeze)
        if will_freeze:
            self.freezing = True
            try:
                await asyncio.sleep(self.settle)  # the black page composed and on the TV before the game stops
            finally:
                self.freezing = False
            if not self.resting:
                return {'ok': True, 'resting': False, 'frozen': False}
            try:
                self.frozen = self.freezer.freeze()
            except OSError:
                self.frozen = 0
        if self.power is not None and settings.get('rest_low_power', True):
            try:
                self.power.lower()
            except OSError:
                pass
        if self.screen is not None and settings.get('rest_screen_off', True) and self.resting:
            self.remember('screen_asleep', True)
            self.screen_off = await asyncio.to_thread(self.screen.off)
            if not self.resting:              # woken while the signal was being cut: lit again at once
                await self._light()
            elif self.muted_by_us and await asyncio.to_thread(self.audio.muted) is False:
                # seen on a BC-250 : the TV's sound goes with its DisplayPort signal, and PipeWire
                # makes its output again, not muted — muted again here, given back at the wake as before
                await asyncio.to_thread(self.audio.set_mute, True)
        return {'ok': True, 'resting': True, 'frozen': bool(self.frozen), 'screen_off': self.screen_off}

    async def _light(self):
        """The signal back (screen.py: with its fallback)."""
        if self.screen is None or not self.screen.asleep:
            return True
        lit = await asyncio.to_thread(self.screen.on)
        if self.screen.asleep:                # gamescope was never told: kept known, and asked again a few times
            if self.relight is None or self.relight.done():
                self.relight = asyncio.ensure_future(self._relight())
            return lit
        self.screen_off = False
        self.remember('screen_asleep', False)
        return lit

    async def _relight(self):
        for _ in range(RELIGHT_TRIES):
            await asyncio.sleep(self.relight_wait)
            if self.resting or self.screen is None or not self.screen.asleep:
                return
            try:
                await asyncio.to_thread(self.screen.on)
            except Exception:  # noqa: BLE001 — tried again
                continue
            if not self.screen.asleep:
                self.screen_off = False
                self.remember('screen_asleep', False)
                return

    async def end(self, reason='input'):
        if not self.resting:
            return {'ok': True, 'resting': False}
        self.resting = False                  # a rest still beginning stops there
        self.note_activity()                  # a wake is someone there, from now: the rest by itself counts again from zero
        self.woke_at = self.steady()
        async with self.turn:
            return await self._end(reason)

    async def _end(self, reason):
        lighting = asyncio.ensure_future(self._light())
        self.release()
        if self.muted_by_us:
            await asyncio.to_thread(self.audio.set_mute, False)
        await lighting
        # the sound given back as _sound_back does, its wpctl calls in a thread
        if self.muted_by_us and await asyncio.to_thread(self.audio.muted) is not False:
            await asyncio.to_thread(self.audio.set_mute, False)
        self.muted_by_us = False
        self.remember('muted_by_rest', False)
        self.note_activity()
        await self.emit('rest', on=False, reason=reason)
        if self.black is not None:
            await self.black.stop()
        return {'ok': True, 'resting': False}

    def _sound_back(self):
        """The signal is back, and the TV's output with it: the sound this rest cut is given back there too."""
        if self.muted_by_us and self.audio.muted() is not False:
            self.audio.set_mute(False)
        self.muted_by_us = False
        self.remember('muted_by_rest', False)

    def end_now(self):
        """At unload (stopping.py, in a thread of its own, cut after a moment): what `end` gives back — the game thawed, the
        power, the sound, then the signal — without telling the frontend (it goes) nor awaiting anything. What is cut short
        is taken up by the next start (`screen_asleep`, `muted_by_rest`)."""
        if not self.resting:
            self.release()
            return
        self.resting = False
        self.release()
        if self.muted_by_us:
            self.audio.set_mute(False)
        if self.screen is not None and self.screen.asleep:
            try:
                self.screen.on()
            except Exception:  # noqa: BLE001 — the next start lights it again (screen_asleep)
                pass
            if not self.screen.asleep:
                self.screen_off = False
                self.remember('screen_asleep', False)
        self._sound_back()

    def release(self):
        """The game thawed first, then the power given back; also what a start after a crash does (state files)."""
        self.frozen = 0
        for part, call in ((self.freezer, 'thaw'), (self.power, 'restore')):
            if part is not None:
                try:
                    getattr(part, call)()
                except OSError:
                    pass

    def status(self):
        return {'resting': self.resting, 'since': int(self.since) if self.resting else 0, 'source': self.source if self.resting else '',
                'frozen': bool(self.frozen) if self.resting else False, 'screen_off': self.screen_off if self.resting else False}


__all__ = ['BLACK', 'BlackPage', 'GRACE_S', 'Rest', 'auto_due', 'black_page']
