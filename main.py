"""ConsoleDeck — Decky backend (root): system updates while the console rests, maintenance during sleep, Wake on LAN."""
import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

# Decky Loader is one packed file (PyInstaller): the path to the libraries it unpacked for itself is not for the system's
# commands started from here (pacman, systemctl…). What was set before Decky, if anything, is put back.
if 'LD_LIBRARY_PATH_ORIG' in os.environ:
    os.environ['LD_LIBRARY_PATH'] = os.environ['LD_LIBRARY_PATH_ORIG']
else:
    os.environ.pop('LD_LIBRARY_PATH', None)

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'py_modules'))

import decky  # noqa: E402

# the self-update first (standard library only, shared with MediaDeck and NovaHome): a release whose own modules
# are broken still starts this much, and is rolled back (see selfupdate.py). Not to be confused with `updates`, the
# system's own updates.
from consoledeck.selfupdate import SelfUpdateRpc, SelfUpdater, owned_like_folder  # noqa: E402

try:
    from consoledeck import __version__, activity, i18n, maintenance, notices, system, updates, wol  # noqa: E402
    from consoledeck import audio, health, nettest, remote, remote_page, rest, steamsaver, storage, vkeyboard  # noqa: E402
    from consoledeck import vpn  # noqa: E402  (the VPN page)
    from consoledeck import proc  # noqa: E402
    from consoledeck import overlay  # noqa: E402 (the launch curtain, the compact toast)
    from consoledeck import freeroom, lan, nosleep, restpower  # noqa: E402
    from consoledeck import gamemode  # noqa: E402  (« Mode de ce jeu »)
    from consoledeck import screen, shaders, sound, tidy  # noqa: E402 (the signal cut, the page Son, caches and shortcuts of games gone)
    from consoledeck import remoteproc  # noqa: E402  (the remote's server under the console's user, not root)
    from consoledeck import upkeep  # noqa: E402 (Btrfs, snapper, Limine's delay)
    from consoledeck import soundpack  # noqa: E402 (the console's sound pack, carried for Audio Loader)
    from consoledeck import steamlogs  # noqa: E402 (« Journaux de Steam » on the page Stockage)
    from consoledeck import page_look  # noqa: E402 (the colours of the pages outside Steam: the remote, the rest's time)
    from consoledeck import uioverrides  # noqa: E402 (the console's screensaver given back to the user)
    from consoledeck import savekeep  # noqa: E402 (the copies of the games' saves, by Ludusavi)
    from consoledeck import ludusaviquiet  # noqa: E402 (Decky Ludusavi's own toasts, quiet meanwhile)
    from consoledeck import keepaside  # noqa: E402 (what an update through Decky Loader must not lose)
    from consoledeck import steamrefresh, userunits  # noqa: E402
    from consoledeck import gamevol, planb, sunshine  # noqa: E402 (game volume, plan B of the switch, Moonlight)
    from consoledeck import bluetooth  # noqa: E402 (the hub « Paramètres », Bluetooth read only)
    from consoledeck import drivers  # noqa: E402 (the controllers' drivers built beside the kernel: which ones are used here)
    from consoledeck import lastboot  # noqa: E402 (a start after the console went off without a clean shutdown)
    from consoledeck import mirrors  # noqa: E402 (the servers of the system's updates)
    from consoledeck import consolename  # noqa: E402 (the console's name on the network)
    from consoledeck.i18n import colon, tr  # noqa: E402
    BROKEN = ''
except Exception as _exc:  # noqa: BLE001 — told to the updater, which puts the previous version back
    BROKEN = f'{type(_exc).__name__}: {_exc}'

# The default source of ConsoleDeck's own updates: its public repository, where its versions are published.
UPDATES = {'provider': 'github', 'server': '', 'owner': 'GaetRekt', 'repo': 'ConsoleDeck'}

TICK = 60
REBOOT_NOTICE_S = 60          # « Redémarrage dans 1 min », a press puts it off
NOTICE_SHOWN_S = 10           # the countdown must be on screen within this, else no reboot
UNINSTALL_S = 4.2             # the stop and the uninstall together: Decky kills the plugin five seconds after it asked
REBOOTED_KEEP_S = 2 * 86400   # « Redémarrée à … » is said at the next starts until the screen shows it, two days at most
BOOT_QUIET_S = 120            # nothing to say in the first two minutes after a start
OLD_REASONS = {'repos': 'idle', 'demandée': 'manual'}   # the reason was stored as a French word


def held_reboot_words():
    """Why a restart asked from the panel is refused while Steam's update is held (steam.cfg)."""
    return tr('Redémarrage suspendu : une mise à jour de Steam est en attente. La console ne redémarre pas tant qu’elle est retenue.',
              'Restart paused: a Steam update is on hold. The console does not restart while it is held.')


def _read_json(path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def _write_json(path, data, mode=0o644):
    """Written whole beside `path`, under a name of its own (two threads may write the same file), then put in its place."""
    proc.write_whole(path, json.dumps(data, ensure_ascii=False, indent=1), mode)     # its folder's owner's: never root's in the user's settings


async def _emit(payload):
    await decky.emit('selfupdate', payload)


class Plugin(SelfUpdateRpc):
    boot_id, booted_at_system = '', 0     # this run of the system (_look_at_last_run, _start): unknown until read
    reboot_refused = ''                   # why the last « systemctl reboot » was refused (_reboot), '' when it was not
    async def _main(self):
        if not BROKEN:
            from consoledeck import stopping
            self.late_stop = stopping.LateStop(lambda limit: Plugin._stop_now(self, limit), lambda: Plugin._uninstall_now(self), decky.logger.info)
            self.late_stop.install()
        self.updater = SelfUpdater.for_plugin(decky, 'ConsoleDeck', UPDATES, required=('py_modules/consoledeck/selfupdate.py',))
        # at rest for ConsoleDeck itself as for the system: no game, no transfer, nobody at a controller or at the phone lately
        rest = lambda: activity.rest_state(getattr(self, 'rest', None) or self.watch, self.settings['idle_minutes'] * 60)  # noqa: E731
        # Plugin._start(self): the same call whether Decky gives an instance or the class itself
        await self.updater.start_plugin(lambda: Plugin._start(self), BROKEN, emit=_emit, rest=rest)

    async def _start(self):
        i18n.set_language(i18n.from_registry(decky.DECKY_USER_HOME))
        self.settings_path = Path(decky.DECKY_PLUGIN_SETTINGS_DIR) / 'settings.json'
        self.state_path = maintenance.STATE_DIR / 'state.json'
        # an install through Decky Loader moved the state, the logs, the VPN's settings and the history aside: back first
        try:
            back = keepaside.take_back()
            if back:
                decky.logger.info(f"files kept by the uninstall before this install taken back: {', '.join(sorted(back))}")
        except Exception as exc:  # noqa: BLE001 — never stops the start
            decky.logger.warning(f'files kept by the uninstall: {exc}')
        self.settings = maintenance.clamp_settings(_read_json(self.settings_path, {}))
        # the last notifications, for the panel's small history (in the plugin's settings folder, beside its settings)
        self.notices_path = Path(decky.DECKY_PLUGIN_SETTINGS_DIR) / 'notices.json'
        stored = _read_json(self.notices_path, [])
        self.notices, countdowns = notices.after_start(stored)
        # the steps of a cycle of the system's updates gone too (one line per cycle), once
        if isinstance(stored, list) and (countdowns or any(isinstance(x, dict) and notices.stale(x) for x in stored) or len(self.notices) < min(len(stored), notices.LIMIT)):
            try:
                _write_json(self.notices_path, self.notices)   # the old words go from the file too, once
            except OSError:
                pass
        # Files an older version wrote as root:root in the user's settings folder are given back to
        # the folder's owner (deck:deck), once at the start; each later write keeps them so (_write_json, selfupdate.py)
        for name in ('notices.json', 'selfupdate.json', 'settings.json', 'health.json'):
            if (Path(decky.DECKY_PLUGIN_SETTINGS_DIR) / name).is_file():
                owned_like_folder(Path(decky.DECKY_PLUGIN_SETTINGS_DIR) / name)
        # « Mode de ce jeu »: the note of a profile of BC-250 Performance put in place for a game (gamemode.py)
        self.game_note = gamemode.NoteFile(decky.DECKY_PLUGIN_SETTINGS_DIR)
        self.state = _read_json(self.state_path, {})
        await self._look_at_last_run()
        self.system = system.detect()
        # the console's user, whose own Flatpak installation (--user) is looked after beside the system's.
        self.account = updates.session_account(getattr(decky, 'DECKY_USER', ''), getattr(decky, 'DECKY_USER_HOME', ''))
        if self.system['engine'] not in system.SYSTEM_ENGINES:
            self.state.pop('check_error', None)      # 0.3.x said « repositories unreachable » on systems it did not handle
            self.state['packages'] = []
        self._restart_wishes_kept()
        run = self.state.get('last_run') or {}
        if run.get('reason') in OLD_REASONS:
            run['reason'] = OLD_REASONS[run['reason']]
        self.hook = {'ok': True, 'via': '', 'error': ''}
        self.watch = activity.InputWatch()
        self.watch.start()
        self.wol = wol.Cached()
        self.checking = False
        self.maintenance_since = 0
        self.booted_at = time.time()
        self._hook_next = None
        self._armed = 0
        self._asleep = maintenance.asleep_seconds()
        self._arm()
        self.loop = asyncio.get_event_loop().create_task(self._loop())
        # the web remote, the rest mode, the health alerts, the speaker test.
        self.home = (self.account or {}).get('home') or getattr(decky, 'DECKY_USER_HOME', '')
        # The console's screensaver left to root by a root shell, given back to the console's user (uioverrides.py)
        try:
            given = uioverrides.repair(self.home, (self.account or {}).get('uid'))
            if given:
                decky.logger.info(f'screensavers: {len(given)} paths given back to the console\'s user')
        except Exception as exc:  # noqa: BLE001 — never stops the start
            decky.logger.warning(f'screensavers: {exc}')
        self.audio = audio.Audio(self.account)
        # the full rest. A game frozen or a power level lowered by a rest that a crash of Decky cut short is given
        # back first (state files of this boot only), then « Empêcher la mise en veille » is put in place as set.
        self.freezer, self.power = restpower.Freezer(), restpower.PowerSaver()
        thawed, restored = self.freezer.thaw(), self.power.restore()
        if thawed or restored:
            decky.logger.info(f'rest left behind: {thawed} processes resumed, {restored} power values given back')
        self.nosleep = nosleep.apply(self.settings['no_suspend'])
        if not self.nosleep['ok']:
            decky.logger.warning(f"no-suspend file: {self.nosleep['error']}")
        self.space_saves = {}
        self.space_rows = {}            # where each game of « Faire de la place » keeps its prefixes
        # the signal cut by gamescopectl (screen.py); what a restart must know of a
        # rest (the sound it cut, the signal) is written to the state file, and taken up at the next start.
        self.screen = screen.Screen(lambda argv: audio.user_command(self.account, argv))
        page = lambda: rest.black_page(tr('Une touche réveille la console', 'Any button wakes the console'), i18n.french(), i18n.french(),  # noqa: E731
                                       getattr(self, 'state', {}).get('page_look'))
        self.rest = rest.Rest(self.audio, self._emit, self.watch, black=rest.BlackPage(page), freezer=self.freezer, power=self.power,
                              screen=self.screen, remember=self._remember)
        self.frontend_seen = asyncio.Event()       # the frontend asked for its settings: it hears what is told
        self.reboot_countdown = None
        self.reboot_dismissed, self.reboot_put_off_until = False, 0.0     # put off by a press on the countdown's notification
        self.asks_id, self.asks = 0, {}            # the questions to the frontend that wait for its answer (_ask)
        self.extra_boot = asyncio.get_event_loop().create_task(self._after_start())
        self.sounds_refresh = asyncio.get_event_loop().create_task(self._refresh_console_sounds())
        self.units_tend = asyncio.get_event_loop().create_task(self._tend_units())
        self.speakers = audio.SpeakerTest(self.audio, activity.game_running)
        self.lan = lan.LanOnly()      # « Réseau local seulement »
        self.remote_ends = []         # when the server under the console's user ended by itself (restarted, 3 an hour)
        # the digests of the paired phones (never a token), in the plugin's settings folder, apart from its settings
        self.phones_path = Path(decky.DECKY_PLUGIN_SETTINGS_DIR) / 'phones.json'
        self.phones = remote.clean_phones(_read_json(self.phones_path, {}))
        self.remote = self._make_remote()
        self.remote_error = ''
        self.now_at, self.now_seen, self.phone_text = 0.0, None, None
        self.recent, self.recent_at, self.recent_event = [], 0.0, asyncio.Event()
        # the health alerts already said, kept on disk (a reload of the plugin said the disk alert again)
        self.health_path = Path(decky.DECKY_PLUGIN_SETTINGS_DIR) / 'health.json'
        self.health_sent = _read_json(self.health_path, {})
        self.testing_net = False
        self.vkbd = vkeyboard.VirtualKeyboard()    # Shift alone, only while the remote is on (vkeyboard.py)
        self._vpn_init(Path(decky.DECKY_PLUGIN_SETTINGS_DIR))
        # the launch curtain and the compact toast, pages over everything (overlay.py)
        self.curtain = overlay.Curtain()
        # kept listening while the curtain is on: the frontend makes its view at the first sign of a launch, on this address
        self.overlay = overlay.OverlayPages(self.home, self.curtain, keep=lambda: self.settings['curtain_enabled'])
        self.curtain_b = None
        # the upkeep of the system (upkeep.py), at rest only; snapper's and Limine's settings are put in
        # place at the first minute without a game, and again after each change of them
        self.disk_upkeep = upkeep.DiskUpkeep(storage.btrfs, self._upkeep_busy, self._upkeep_saved, last=self.state.get('upkeep_disk'),
                                             log=decky.logger.info)
        self.upkeep_dirty, self.upkeep_applied, self.snapper_cleaned = True, {}, 0.0
        # the copies of the games' saves (savekeep.py): the first at rest, then after each installation
        self.saves = savekeep.SaveKeeper(self.account, self.home, record=self.state.get('saves'),
                                         log=decky.logger.info, stop=activity.game_running)
        self.saves_task = None
        self.extra = [asyncio.get_event_loop().create_task(self._rest_loop()),
                      asyncio.get_event_loop().create_task(self._health_loop()),
                      asyncio.get_event_loop().create_task(self._vpn_loop()),
                      asyncio.get_event_loop().create_task(self._sunshine_loop()),
                      asyncio.get_event_loop().create_task(self._alive_loop())]
        await self._sync_remote()
        decky.logger.info(f"ConsoleDeck {__version__} started on {self.system['name']} "
                          f"({self.system['id']}, engine {self.system['engine']})")

    async def _unload(self):
        """The stop awaits nothing, each step bounded (stopping.py, MediaDeck's). Under
        Decky 3.3.1 the former stop's first await (the remote's end) never came back once the loader had closed the socket:
        Decky killed the plugin at 5 s and the steps after it — the rest's end (the game thawed, the sound back), the
        curtain's B watch, the disk's balance cancelled — never ran. The cancels and closes of asyncio's own objects first,
        in the event loop's thread; what can wait (a process, a file, the screen) in daemon threads, the essential first.
        When the event loop does not even come here, the same stop is done beside it (stopping.LateStop, _main)."""
        late = getattr(self, 'late_stop', None)
        if late is not None and not late.begin():
            late.wait()
            return
        report = Plugin._stop_now(self)
        if report is not None:
            from consoledeck import stopping
            stopping.watch_exit(1.0, decky.logger.warning)   # what still holds the process, if anything, after the stop
        return report

    def _stop_now(self, budget=None):
        self.stop_began = time.monotonic()
        if getattr(self, 'updater', None):
            self.updater.stop()
        if not hasattr(self, 'watch'):
            return                         # it never started
        from consoledeck import stopping
        tasks = [getattr(self, 'loop', None), *getattr(self, 'extra', []), getattr(self, 'extra_boot', None),
                 getattr(self, 'reboot_countdown', None), getattr(self, 'units_tend', None)]
        remote_proc = []
        speakers, rest_, overlay_ = getattr(self, 'speakers', None), getattr(self, 'rest', None), getattr(self, 'overlay', None)
        upkeep_ = getattr(self, 'disk_upkeep', None)
        steps = [
            ('tasks', lambda: [t.cancel() for t in tasks if t is not None], 'sync'),
            ('remote', lambda: remote_proc.append(self.remote.cut_now()) if getattr(self, 'remote', None) else None, 'sync'),
            ('speakers', speakers.cut_now if speakers else (lambda: None), 'sync'),
            ('overlay', overlay_.cut_now if overlay_ else (lambda: None), 'sync'),
            ('rest-page', rest_.black.cut_now if rest_ is not None and rest_.black is not None else (lambda: None), 'sync'),
            ('watch', self.watch.stop, 'sync'),
            ('curtain-b', lambda: self.curtain_b.stop() if getattr(self, 'curtain_b', None) else None, 'sync'),
            ('vpn-sso', lambda: self.vpn_sso.stop() if getattr(self, 'vpn_sso', None) else None, 'sync'),
            # the sound back and the game thawed when ConsoleDeck goes during a rest, the signal lit again
            ('rest', rest_.end_now if rest_ is not None else (lambda: None), 'thread', 1.2),
            # never a balance left running without ConsoleDeck to stop it (a game could start)
            ('disk-upkeep', lambda: upkeep_.cancel_now() if upkeep_ is not None and upkeep_.running else None, 'thread', 0.8),
            ('vkbd', lambda: self.vkbd.close() if getattr(self, 'vkbd', None) else None, 'thread', 0.3),
            ('remote-process', lambda: [self.remote.reap_now(p) for p in remote_proc if p is not None and hasattr(self.remote, 'reap_now')], 'thread', 0.8),
        ]
        report = stopping.stop_now(steps, budget=budget, watch=3.0,
                                   on_late=lambda where: decky.logger.warning('stop still running after 3 s, waiting in:\n' + where))
        line = stopping.summary(report)
        if line:
            decky.logger.info(line)
        return report

    async def _uninstall(self):
        """What was set in the system is given back, the sleep hook and the no-suspend file go, Decky Ludusavi's toasts are
        as they were. Decky Loader comes through here for an update too (it uninstalls before it installs): the player's
        files are never cleared here (keepaside.py). An update ConsoleDeck itself handed to Decky Loader a short while ago
        leaves everything in place, the values set in the system included; any other uninstall gives those back
        (_give_back) and moves the state, the logs, the VPN's settings and the history aside, root only: the next start
        takes them back within ten minutes, past that they are cleared."""
        Plugin._uninstall_now(self)

    def _uninstall_now(self):
        from consoledeck import stopping
        try:
            ludusaviquiet.restore_file(getattr(decky, 'DECKY_USER_HOME', ''), (getattr(self, 'state', None) or {}).get('ludusavi_toasts'))
        except Exception:  # noqa: BLE001 — an uninstall goes on
            pass
        maintenance.remove_hook()
        nosleep.apply(False)                          # the system's own sleep rules come back
        restpower.Freezer().thaw()
        restpower.PowerSaver().restore()
        shutil.rmtree(vpn.RUN_DIR, ignore_errors=True)   # temporary copies and the setup key, made again when needed
        updater = getattr(self, 'updater', None)
        config = getattr(updater, 'config_path', None) or Path(getattr(decky, 'DECKY_PLUGIN_SETTINGS_DIR', '')) / 'selfupdate.json'
        if keepaside.update_pending(config):
            decky.logger.info('uninstall: an update handed to Decky Loader, everything stays in place')
            return
        state_path = Path(getattr(self, 'state_path', maintenance.STATE_DIR / 'state.json'))
        left = self._give_back(stopping, state_path)
        # what is still set in the system (given back at the next uninstall) is all the kept state knows of it
        state = _read_json(state_path, None)
        if isinstance(state, dict):
            for key in ('upkeep_kept', 'masked_units'):
                state.pop(key, None)
            state.update(left)
            try:
                _write_json(state_path, state, mode=0o600)
            except OSError:
                pass
        settings_dir = Path(getattr(decky, 'DECKY_PLUGIN_SETTINGS_DIR', '') or '/nonexistent')
        items = {'state': maintenance.STATE_DIR, 'logs': updates.LOGS,
                 'vpn.json': getattr(self, 'vpn_conf_path', None) or settings_dir / 'vpn.json',
                 'pangolin.env': settings_dir / 'pangolin.env',      # a version before's; today's is in the state's folder
                 'notices.json': getattr(self, 'notices_path', None) or settings_dir / 'notices.json'}
        try:
            folder = keepaside.set_aside(items)
            keepaside.purge_later(folder)
        except OSError as exc:
            folder = None
            decky.logger.warning(f'uninstall: files not set aside: {exc}')
        if left and not state_path.exists():  # tried again by the next install; the copies of before (*.before) stay too
            kept_state = (folder / 'state') if folder else None
            maintenance.STATE_DIR.mkdir(parents=True, exist_ok=True)
            if kept_state and kept_state.is_dir():
                for path in kept_state.glob('*.before'):
                    shutil.copy2(path, maintenance.STATE_DIR / path.name)
            _write_json(state_path, left)
            decky.logger.warning(f"uninstall: not given back: {', '.join(sorted(left.get('upkeep_kept', {})) + left.get('masked_units', []))}")

    def _give_back(self, stopping, state_path):
        """The boot menu's delay, snapper's limits and the units of the session, as they were before ConsoleDeck. Nothing is
        awaited (stopping.py) and each has its share of the time Decky leaves. Returns what could not be given back, as the
        state file keeps it ({} when all was)."""
        state = getattr(self, 'state', None)
        if not isinstance(state, dict):
            state = _read_json(state_path, {})
        kept, units = dict(state.get('upkeep_kept') or {}), list(state.get('masked_units') or [])
        account = getattr(self, 'account', None) or updates.session_account(getattr(decky, 'DECKY_USER', ''), getattr(decky, 'DECKY_USER_HOME', ''))
        done = {}
        steps = []
        if 'limine_before' in kept:
            steps.append(('limine', lambda: done.update(limine=upkeep.limine_apply(0, {'limine_before': kept['limine_before']}).get('ok')), 'thread', 1.5))
        if 'snapper_before' in kept:
            steps.append(('snapper', lambda: done.update(snapper=upkeep.snapper_apply(0, {'snapper_before': kept['snapper_before']}).get('ok')), 'thread', 1.5))
        if units:
            steps.append(('units', lambda: done.update(units=userunits.undo(account, units)), 'thread', 1.0))
        began = getattr(self, 'stop_began', None)
        report = stopping.stop_now(steps, budget=max(1.0, UNINSTALL_S - (time.monotonic() - began if began else 0)))
        line = stopping.summary(report)
        if line:
            decky.logger.info(f'uninstall: {line}')
        left = {'upkeep_kept': {k: v for k, v in kept.items() if k in ('limine_before', 'snapper_before') and not done.get(k.split('_')[0])},
                'masked_units': done.get('units', units)}
        return {k: v for k, v in left.items() if v}

    # ---- state ------------------------------------------------------------------------------------------------

    def _save_state(self):
        _write_json(self.state_path, self.state)

    def _refresh_hook(self, owner=None):
        """The sleep hook exists only while maintenance during sleep is on and systemd's own sleep runs; it is
        written once, told the next time when that changes, and removed (with what 0.3.x left in /usr) otherwise."""
        owner = owner or maintenance.sleep_owner()
        want = self.settings['sleep_maintenance'] and owner == 'systemd'
        conf = (True, maintenance.next_maintenance(self.settings['maintenance_hour'])) if want else (False, 0)
        if conf == self._hook_next:
            return
        if want:
            self.hook = maintenance.write_hook(self.settings, immutable=self.system['engine'] in ('steamos', 'rpm-ostree'))
            if not self.hook['ok']:
                decky.logger.warning(f"sleep hook ({self.hook['via'] or 'state'}): {self.hook['error']}")
        else:
            maintenance.remove_hook()
            self.hook = {'ok': True, 'via': '', 'error': ''}
        self._hook_next = conf        # a failure is tried again with the next maintenance time or a new setting

    def _arm(self):
        """Asks the clock for the next maintenance hour, the way the Sleep button in place allows."""
        owner = maintenance.sleep_owner()
        self._refresh_hook(owner)
        if owner == 'bc250-sleep':
            self._armed = maintenance.arm_bc250(self.settings)
        else:
            self._armed = self._hook_next[1] if self._hook_next and self._hook_next[0] and self.hook['ok'] else 0

    def _flatpaks(self):
        """(system, user) Flatpak refs waiting — none when « Flatpak too » is off, whatever an older check found."""
        if not self.settings['flatpaks']:
            return [], []
        return list(self.state.get('flatpaks') or []), list(self.state.get('flatpaks_user') or [])

    def _pending(self):
        return bool(self.state.get('packages')) or any(self._flatpaks())

    def _count(self):
        return len(self.state.get('packages') or []) + sum(len(f) for f in self._flatpaks())

    def _restart_wishes_kept(self):
        """What the kept state says of a restart, judged against this run of the system, before anything is decided."""
        self.state.pop('staged', None)     # read again from rpm-ostree a minute after the start: never a restart on an old word
        self.booted_at_system = lastboot.booted_at()
        self._refused_run_read_again()
        self._forget_restart_done()
        if not updates.kernel_replaced():
            self.state.pop('reboot_when_done', None)

    def _refused_run_read_again(self):
        """A former version noted « refused » a pass that took more than 30 s and went on without it: its record is written
        again from what the console kept of it (updates.run_taken_for_refused), with the restart it asks for unless the
        console started again since. A true refusal goes beside the last pass, where refusals are kept now."""
        old = self.state.get('last_run') or {}
        if old.get('result') != 'refused':
            return
        run = updates.run_taken_for_refused(old)
        if run is None:
            self.state.pop('last_run', None)
            self.state['last_refusal'] = {'at': old.get('started') or 0, 'error': old.get('error')}
            return
        if maintenance.before_this_start('', run['started'], self.boot_id, self.booted_at_system):
            run['reboot'] = []
        self.state['last_run'] = run
        if run['reboot']:
            self.state['reboot_after'], self.state['reboot_boot'] = run['reboot'], self.boot_id
        decky.logger.info(f"the update of {time.strftime('%Y-%m-%d %H:%M', time.localtime(run['started']))} noted as refused had run: "
                          f"{run['result']}, {run['count']} package(s){', a restart to finish it' if run['reboot'] else ''}")
        try:
            self._save_state()
        except OSError as exc:        # read-only for a moment: right in memory, read again at the next start
            decky.logger.warning(f'state not written: {exc}')

    def _forget_restart_done(self):
        """The restart an update asked for, made since (by the player, a power cut, anybody): asked no more."""
        if not maintenance.restart_done(self.state, self.boot_id, self.booted_at_system):
            return
        decky.logger.info(f"restart after an update already done: {', '.join(map(str, self.state['reboot_after']))[:200]}")
        for key in ('reboot_after', 'reboot_boot', 'reboot_when_done', 'reboot_wait'):
            self.state.pop(key, None)
        if self.state.get('busy_wait') == 'tray':
            self.state.pop('busy_wait')
        try:
            self._save_state()
        except OSError as exc:        # read-only for a moment: forgotten in memory at least, and again at the next start
            decky.logger.warning(f'state not written: {exc}')

    def _drivers_hold(self):
        """A driver this console uses is not built for the next kernel (or DKMS did not answer): no restart at rest."""
        missing = self.state.get('dkms_missing') or {}
        return bool(missing) and (bool(missing.get('error')) or bool(missing.get('used', missing.get('kernels'))))

    def _reboot_due(self):
        return updates.kernel_replaced() or bool(self.state.get('reboot_after')) or bool(self.state.get('staged'))

    async def _refresh_staged(self):
        """rpm-ostree: a new image staged (by ConsoleDeck or the system's own updater) waits for a reboot."""
        if self.system['engine'] != 'rpm-ostree':
            return
        status = await asyncio.to_thread(updates.ostree_status)
        if status is not None:
            if status.get('pending'):
                self.state['staged'] = status['pending']
            else:
                self.state.pop('staged', None)

    async def _emit(self, kind, **data):
        try:
            await decky.emit('consoledeck', {'kind': kind, **data})
        except Exception:
            pass

    # ---- the minute -------------------------------------------------------------------------------------------

    async def _loop(self):
        try:
            await self._look_at_dkms(False)     # the drivers of the kernel in use, before anything is decided
        except Exception as exc:      # noqa: BLE001
            decky.logger.warning(f'drivers: {exc}')
        try:
            await self._look_at_last_stop()
        except Exception as exc:      # noqa: BLE001
            decky.logger.warning(f'last stop: {exc}')
        await asyncio.sleep(90)       # let Steam and the network come up after a boot or a reload
        try:
            await self._refresh_staged()
        except Exception as exc:      # noqa: BLE001
            decky.logger.warning(f'rpm-ostree status: {exc}')
        while True:
            try:
                await self._tick()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001 — the loop never dies on one bad minute
                decky.logger.warning(f'maintenance tick: {exc}')
            await asyncio.sleep(TICK)

    async def _tick(self):
        now = time.time()
        asleep = maintenance.asleep_seconds()
        if maintenance.slept(self._asleep, asleep):
            if maintenance.maintenance_wake(self._armed, now):
                self.maintenance_since = now - TICK   # the wake-up is seen up to a minute late
                decky.logger.info('maintenance wake')
            else:
                decky.logger.info('woke up (not the maintenance alarm)')
                self.rest.note_activity()             # somebody woke it: the hours asleep are not a rest
        self._asleep = asleep
        self._arm()
        await self._vpn_follow()
        if await asyncio.to_thread(activity.game_running):
            return                    # nothing else while a game runs
        await self._follow_upgrade()
        if self.disk_upkeep.running:
            return                    # nothing installs while the disk is packed
        await self._saves_tick()
        await self._vpn_next_install()
        due = maintenance.check_due(self.settings, self.state.get('last_check'), now, self._check_failures())
        if (due or (self.maintenance_since and not self.state.get('checked_in_maintenance'))) and not self.checking:
            await self._check()
            if self.maintenance_since:
                self.state['checked_in_maintenance'] = True
        # the reads of /proc, systemd and steam.cfg in a thread: the event loop answers the panel meanwhile
        (at_rest, why), unit, held = await self._rest_reads()
        running = unit['active'] in ('active', 'activating')
        want_install = self.settings['auto_install'] and self._pending() and at_rest and not running and not self.state.get('blocked')
        # never while Steam's update is held (steamrefresh.steam_held), whatever « auto_reboot » says
        want_reboot = self.settings['auto_reboot'] and self._reboot_due() and at_rest and not running \
            and time.time() >= getattr(self, 'reboot_put_off_until', 0) and not held \
            and not self._drivers_hold()   # a controller's driver not built for the new kernel: no reboot into it
        # the player's « Installer et redémarrer »: once the install is over, the countdown (a press puts it off)
        if self.state.get('reboot_when_done') and not running and await self._reboot_when_done():
            return
        # nor while a downloaded client of Steam waits: the start after the reboot would apply it with nobody in front of
        # the screen. The Updates page says so; the player restarts Steam (or the console) when they choose.
        if want_reboot:
            waits = self._client_waits()
            if waits:
                want_reboot = False
                if getattr(self, 'reboot_held_by', '') != waits:
                    decky.logger.info(f'reboot after an update waits: Steam’s client {waits} waits to be applied')
            self.reboot_held_by = waits
        if want_install or want_reboot:
            # a film of MediaDeck, even paused or under the rest (two hours of pause at most),
            # holds the install and the reboot back — never the rest itself. Without an answer from the frontend, nothing
            # is held.
            # for a reboot alone, the frontend also says whether Steam's tray of notifications holds something: a
            # restart would empty it, so the reboot waits until it is empty or asked from the Updates page
            busy = await self._frontend_busy(purpose='reboot' if want_reboot and not want_install else 'install')
            if busy is None and want_reboot and not want_install:
                busy = 'no-answer'        # no screen to show the countdown on, no reboot on a guess
            if not busy:
                steam = await self._steam_downloading()
                if steam:
                    busy = 'steam-download'       # the console left on to download a game: neither under it
                elif steam is None and want_reboot and not want_install:
                    busy = 'no-answer'
            if busy:
                if self.state.get('busy_wait') != busy:
                    self.state['busy_wait'] = busy
                    decky.logger.info(f'update or reboot waits ({busy})')
                return
            self.state.pop('busy_wait', None)
        hold = []
        if want_install:
            # a kernel is installed at rest only when the reboot can follow at once (the running kernel's modules go away
            # with it); else it waits (said on the Updates page) and the rest of the queue goes on without it
            hold = await self._kernel_hold()
            if hold:
                want_reboot = False       # what holds the kernel holds the reboot too (the tray was asked for the install)
            if hold and not [p for p in self.state.get('packages') or [] if p.get('name') not in hold] and not any(self._flatpaks()):
                want_install = False
        if want_install:
            await self._install(reason='idle', hold=hold)
            return
        if not want_reboot and await self._upkeep_tick(now, at_rest and not running):
            return
        if want_reboot:
            if self.rest.resting:
                await self._reboot(again_to_sleep=bool(self.maintenance_since))
            elif not self._countdown_running():
                self.reboot_countdown = asyncio.ensure_future(self._reboot_after_countdown(bool(self.maintenance_since)))
            return
        await self._back_to_sleep(at_rest, running)

    def _client_waits(self):
        """The version of Steam's client downloaded and not applied yet ('' when none): steamrefresh.client_versions."""
        try:
            return steamrefresh.client_versions(self.home).get('pending') or ''
        except Exception as exc:  # noqa: BLE001 — unknown is read as nothing waiting: the other guards still hold
            decky.logger.warning(f'Steam client versions: {exc}')
            return ''

    async def _reboot_blocker(self):
        """Why a reboot could not follow an install at once ('' when it could): the same guards as the reboot at rest —
        « Redémarrer au repos » off, a reboot put off by a press, Steam's update held, a downloaded client of Steam that
        waits, a DKMS module missing, Steam's tray not empty or a film (the frontend's word; no word: not known)."""
        if not self.settings['auto_reboot']:
            return 'auto-reboot-off'
        if time.time() < getattr(self, 'reboot_put_off_until', 0):
            return 'put-off'
        if await asyncio.to_thread(steamrefresh.steam_held, self.home):
            return 'held'
        if self._client_waits():
            return 'client-update'
        if self._drivers_hold():
            return 'dkms'
        busy = await self._frontend_busy(purpose='reboot')
        if busy is None:
            return 'no-answer'
        return busy

    async def _kernel_hold(self):
        """The kernel's packages kept out of an install at rest, [] when none waits or the reboot can follow. What waits
        is kept in the state (`kernel_wait`: names, why, since) for the Updates page."""
        kernels = updates.kernel_packages(self.state.get('packages')) if self.system.get('engine') == 'pacman' else []
        why = await self._reboot_blocker() if kernels else ''
        if not kernels or not why:
            if self.state.pop('kernel_wait', None) is not None:
                self._save_state()
            return []
        before = self.state.get('kernel_wait') or {}
        if before.get('why') != why or before.get('names') != kernels:
            self.state['kernel_wait'] = {'names': kernels, 'why': why, 'since': before.get('since') or int(time.time())}
            self._save_state()
            decky.logger.info(f"kernel update waits for a reboot that can follow ({why}): {', '.join(kernels)}")
        return kernels

    async def _reboot_when_done(self):
        """« Installer et redémarrer »: the install over and a reboot due, the countdown runs (a press puts it off); a
        failed install, a missing module or Steam's held update drops the wish (the page says why)."""
        run = self.state.get('last_run') or {}
        if not run.get('finished'):
            return False
        if run.get('result') != 'success' or self._drivers_hold() or not self._reboot_due() \
                or await asyncio.to_thread(steamrefresh.steam_held, self.home):
            self.state.pop('reboot_when_done', None)
            self._save_state()
            return False
        if self._countdown_running():
            return True
        self.state.pop('reboot_when_done', None)
        self._save_state()
        self.reboot_countdown = asyncio.ensure_future(self._reboot_after_countdown(False))
        return True

    async def _look_at_dkms(self, kernel_installed):
        """The drivers DKMS builds beside the kernel. For the kernel in use: those missing are kept in `drivers_here`,
        for the Updates page. For a kernel just installed (or waiting for its restart): `dkms_missing`, with the ones
        this console uses (`used`) — only these, or DKMS not answering, hold the restart at rest."""
        before = (self.state.get('drivers_here'), self.state.get('dkms_missing'), self.state.get('drivers_seen'))
        self.state['drivers_seen'] = seen = await asyncio.to_thread(drivers.note_seen, self.state.get('drivers_seen'))
        here = await asyncio.to_thread(updates.dkms_missing_here)
        if here:
            self.state['drivers_here'] = {'modules': here, 'used': await asyncio.to_thread(drivers.used, here, seen)}
        elif here is not None:                # not answering: what was known is kept
            self.state.pop('drivers_here', None)
        missing = {}
        if kernel_installed or updates.kernel_replaced() or updates.kernel_packages([{'name': n} for n in self.state.get('reboot_after') or []]):
            missing = await asyncio.to_thread(updates.dkms_missing)
        if missing is None:
            self.state['dkms_missing'] = {'kernels': {}, 'error': True, 'at': int(time.time())}
            decky.logger.warning('dkms status failed after a kernel update: no reboot at rest')
        elif missing:
            names = sorted({m for mods in missing.values() for m in mods})
            used = await asyncio.to_thread(drivers.used, names, seen)
            self.state['dkms_missing'] = {'kernels': missing, 'used': used, 'at': int(time.time())}
            decky.logger.warning(f"DKMS modules missing for the new kernel ({'no reboot at rest' if used else 'none used here'}): {missing}")
        else:
            self.state.pop('dkms_missing', None)
        if here and here != (before[0] or {}).get('modules'):
            decky.logger.info(f"drivers missing for the kernel in use: {', '.join(here)}")
        if before != (self.state.get('drivers_here'), self.state.get('dkms_missing'), self.state.get('drivers_seen')):
            self._save_state()
        return missing

    def _maintenance_touched(self):
        """Woken by the clock for the maintenance, and someone touched the console since: the maintenance is over. True
        when it ended now. The state is changed only in the event loop's thread (the loop may be writing it): from the
        thread of _rest_reads it is only said, and the loop's next look ends it (a touch stays a touch)."""
        if self.maintenance_since and max(self.watch.last, self.rest.last_activity) > self.maintenance_since + 15:
            if threading.current_thread() is not threading.main_thread():
                return True
            self.maintenance_since = 0
            self.state.pop('checked_in_maintenance', None)
            return True
        return False

    async def _rest_reads(self):
        """(_at_rest(), updates.unit_state(), steam_held) read together in one thread (4 walks of /proc, busctl
        and systemctl, up to 10 and 20 s each when systemd is slow, never on the event loop). The state is changed first,
        here in the loop; the thread only reads."""
        if self._maintenance_touched():
            plain = lambda: activity.rest_state(self.rest, self.settings['idle_minutes'] * 60)   # noqa: E731 (as _at_rest)
        else:
            plain = self._at_rest
        return await asyncio.to_thread(lambda: (plain(), updates.unit_state(), steamrefresh.steam_held(self.home)))

    def _at_rest(self):
        if self.maintenance_since:    # woken by the clock: at rest while nobody touched anything since
            if self._maintenance_touched():
                return activity.rest_state(self.rest, self.settings['idle_minutes'] * 60)
            if activity.game_running():
                return False, 'game'      # the same codes as activity.rest_state, which the panel translates
            if activity.transfer_running():
                return False, 'transfer'
            return True, ''
        at_rest, why = activity.rest_state(self.rest, self.settings['idle_minutes'] * 60)
        if at_rest:
            # a plugin installed or removed, a remote session of Decky Toolkit: someone is at work
            used = activity.recent_use(getattr(self, 'home', ''), self.settings['idle_minutes'] * 60)
            if used:
                return False, used
        return at_rest, why

    async def _back_to_sleep(self, at_rest, running):
        again = self.maintenance_since or (self.state.get('sleep_after_boot') and time.time() - self.booted_at < 1800)
        if again and self.settings['no_suspend']:
            self.maintenance_since = 0                # no system sleep on this console; it stays on
            self.state.pop('sleep_after_boot', None)
            self.state.pop('checked_in_maintenance', None)
            return
        if not again or running or not at_rest or self._pending() and self.settings['auto_install']:
            return
        if self.state.get('sleep_after_boot') and self.rest.idle_seconds() < 300:
            return                    # after a reboot of maintenance: five quiet minutes first
        self.maintenance_since = 0
        self.state.pop('sleep_after_boot', None)
        self.state.pop('checked_in_maintenance', None)
        self._save_state()
        decky.logger.info('maintenance done: back to sleep')
        await self._power_call('suspend')

    def _check_failures(self):
        """The failed checks in a row; a state that kept the error without their number counts for one."""
        return int(self.state.get('check_failures') or 1) if self.state.get('check_error') else 0

    async def _check(self, asked=False):
        self.checking = True
        failures = 0 if asked else self._check_failures()     # asked by the player: the quick tries begin again after it
        try:
            packages, error = await asyncio.to_thread(updates.pending_system, self.system['engine'])
            # the first server is not up to date: with « Automatique », the healthiest one goes first and the check again
            if packages is None and error == 'mirror_stale' and self.settings.get('mirror_auto'):
                if await asyncio.to_thread(self._mirror_auto_sync):
                    packages, error = await asyncio.to_thread(updates.pending_system, self.system['engine'])
            flatpaks, flatpaks_user = [], []
            # Bazzite with uupd updates its Flatpaks itself too: none is started beside it
            self.system['uupd'] = self.system['engine'] == 'rpm-ostree' and await asyncio.to_thread(updates.uupd_managed)
            if self.settings['flatpaks'] and not self.system['uupd']:
                flatpaks = await asyncio.to_thread(updates.pending_flatpaks)
                if self.account:
                    flatpaks_user = await asyncio.to_thread(updates.pending_flatpaks, scope='user', account=self.account)
            name = ''                                   # one application alone: the page says which
            if len(flatpaks) + len(flatpaks_user) == 1:
                name = await asyncio.to_thread(updates.flatpak_name, (flatpaks or flatpaks_user)[0], scope='system' if flatpaks else 'user', account=self.account)
            await self._refresh_staged()
        finally:
            self.checking = False
        self.state['last_check'] = int(time.time())
        if packages is None:
            self.state['check_error'] = error   # a code: the panel words it in Steam's current language
            self.state['check_failures'] = min(failures + 1, 99)
        else:
            self.state.pop('check_error', None)
            self.state.pop('check_failures', None)
            before = ({p['name'] for p in self.state.get('packages') or []} | set(self.state.get('flatpaks') or [])
                      | {f'user:{f}' for f in self.state.get('flatpaks_user') or []})
            self.state['packages'] = packages
            now_waiting = {p['name'] for p in packages} | set(flatpaks) | {f'user:{f}' for f in flatpaks_user}
            # Flatpak alone counts too (SteamOS, unsupported systems); once a day at most while some keep waiting
            if updates.pending_due(before, now_waiting, self.state.get('pending_told_at'), int(time.time())):
                self.state['pending_told_at'] = int(time.time())
                await self._emit('pending', count=len(packages) + len(flatpaks) + len(flatpaks_user))
        self.state['flatpaks'] = flatpaks
        self.state['flatpaks_user'] = flatpaks_user
        self.state['flatpak_name'] = name
        since = self.state['last_check'] - int((self.state.get('last_run') or {}).get('finished') or 0)
        if packages is not None or since >= self.settings['interval_hours'] * 3600:
            self.state.pop('blocked', None)     # checks that fail come sooner: a failed install still waits the usual time
        await self._look_at_dkms(False)
        self._save_state()

    async def _install(self, reason, hold=()):
        if self._vpn_job_open():
            return {'ok': False, 'error': tr('Une installation de VPN est en cours : la mise à jour attendra.', 'A VPN install is running: the update will wait.')}
        flatpaks, flatpaks_user = self._flatpaks()
        # systemctl, pacman -Qq (60 s at most) and systemd-run: in a thread; one start at a time, the loop
        # being free meanwhile (the minute's install and « Installer » pressed at once: the second is the refusal)
        if getattr(self, 'install_starting', False):
            return {'ok': False, 'error': tr('Une mise à jour est déjà en cours.', 'An update is already running.')}
        self.install_starting = True
        try:
            result = await asyncio.to_thread(updates.start_upgrade, self.system['engine'], packages=self.state.get('packages') or [],
                                             flatpaks=flatpaks, flatpaks_user=flatpaks_user, account=self.account, hold=hold)
        finally:
            self.install_starting = False
        if not result.get('ok'):
            # beside the last pass, never in its place: its log and the restart it asked for are still true
            self.state['last_refusal'] = {'at': int(time.time()), 'error': result.get('error')}
            self._save_state()
            return result
        self.state.pop('last_refusal', None)
        steps = result.get('steps') or []
        system_step = any(step in updates.SYSTEM_STEPS for step in steps)
        held = list(result.get('held') or [])
        going = [p for p in self.state.get('packages') or [] if p.get('name') not in held]
        self.state['last_run'] = {'started': int(time.time()), 'boot': self.boot_id, 'log': result['log'], 'reason': reason, 'steps': steps,
                                  'reboot': updates.reboot_wanted(going) if system_step else [],
                                  'count': self._count() - (len(self.state.get('packages') or []) - len(going)),
                                  'held': held, 'kernel': bool(system_step and updates.kernel_packages(going))}
        self._save_state()
        await self._emit('installing', count=self.state['last_run']['count'])
        return result

    async def _follow_upgrade(self):
        run = self.state.get('last_run') or {}
        if not run.get('log') or run.get('finished'):
            return
        if (await asyncio.to_thread(updates.unit_state))['active'] in ('active', 'activating') or self.state.get('last_run') is not run:
            return                    # still at work, or another one began meanwhile
        code = updates.last_result()
        if code is None and time.time() - run.get('started', 0) < 120:
            return                    # starting, or the result not yet written
        # one result per step. What succeeded is no longer waiting, whatever the other steps gave.
        planned = run.get('steps') or [*([self.system['engine']] if self.system['engine'] in updates.SYSTEM_STEPS else []),
                                       updates.FLATPAK_SYSTEM]   # a run started by 0.4.3 names no steps
        parts = updates.outcome(planned, code, updates.last_steps())
        ok = not parts['failed']
        run.update({'finished': int(time.time()), 'result': 'success' if ok else 'failed', 'code': code,
                    'failed': parts['failed'], 'cleanup_failed': parts['cleanup_failed']})
        self.state['last_run'] = run
        done = set(parts['done'])
        if maintenance.before_this_start(run.get('boot'), run.get('started'), self.boot_id, self.booted_at_system):
            run['reboot'] = []                 # the console started again since: what was installed is in use already
        if done & set(updates.SYSTEM_STEPS):
            held = set(run.get('held') or [])
            # the kernel held out of this install still waits, its row kept for the page and the next install
            self.state['packages'] = [p for p in self.state.get('packages') or [] if p.get('name') in held]
            if run.get('kernel'):
                await self._look_at_dkms(True)
        else:
            run['reboot'] = []                 # the system was not updated: its packages ask for nothing yet
        if updates.FLATPAK_SYSTEM in done:
            self.state['flatpaks'] = []
        if updates.FLATPAK_USER in done:
            self.state['flatpaks_user'] = []
        reboot = run.get('reboot') or (['kernel'] if updates.kernel_replaced() else [])
        if reboot:
            run['reboot'] = self.state['reboot_after'] = reboot
            self.state['reboot_boot'] = self.boot_id     # another start than this one: the restart is done (_forget_restart_done)
        await self._refresh_staged()
        if not ok:
            self.state['blocked'] = True       # not again on its own until the next check: the log says why
        self._save_state()
        await self._emit('installed' if ok else 'failed', reboot=self._reboot_due(), failed=parts['failed'],
                         left=self._count(), unchecked=bool(self.state.get('check_error')))

    async def _reboot(self, again_to_sleep, why=None, told=True):
        """What the next start must know is written first — that it restarted for an update (the
        notification « Redémarrée à … »), and whether the console was resting (the rest is taken up again).
       never while Steam's own update is held (steamrefresh.steam_held), whoever asks — the last guard."""
        if await asyncio.to_thread(steamrefresh.steam_held, self.home):
            decky.logger.warning('reboot refused: Steam’s update is held (steam.cfg: BootStrapperInhibitAll)')
            return False
        reasons = why if why is not None else (self.state.get('reboot_after') or (['kernel'] if updates.kernel_replaced() else []))
        keys = ('reboot_after', 'reboot_boot', 'sleep_after_boot', 'rebooted_for', 'rest_before_reboot')
        before = {k: self.state[k] for k in keys if k in self.state}
        self.state.pop('reboot_after', None)
        self.state.pop('reboot_boot', None)
        if again_to_sleep:
            self.state['sleep_after_boot'] = True
        if told:      # a reboot asked from the panel is not told again after it
            self.state['rebooted_for'] = {'at': int(time.time()), 'why': [str(x)[:60] for x in (reasons or [])][:6]}
        if self.rest.resting:
            self.state['rest_before_reboot'] = True
        self._save_state()
        decky.logger.info('reboot after an update' + (' (resting)' if self.rest.resting else ''))
        self.reboot_refused = ''
        try:
            done = await asyncio.to_thread(subprocess.run, ['/usr/bin/systemctl', 'reboot'], timeout=30, capture_output=True, text=True)
            code, err = getattr(done, 'returncode', 0), str(getattr(done, 'stderr', '') or '')
        except (OSError, subprocess.SubprocessError) as exc:
            code, err = -1, str(exc)
        if code == 0:
            return True
        # refused (a program holds a « shutdown » lock of logind, for one): the reboot still due, nothing told as done
        for k in keys:
            self.state.pop(k, None)
        self.state.update(before)
        self._save_state()
        self.reboot_refused = err.strip()[:200] or f'exit {code}'
        self.reboot_put_off_until = time.time() + 15 * 60    # asked again later, not each minute
        decky.logger.warning(f'reboot refused: {self.reboot_refused}')
        return False

    def _remember(self, key, value):
        """A fact of the rest a restart must know (rest.Rest): kept in the state file, dropped when it is over."""
        if value:
            self.state[key] = True
        elif key not in self.state:
            return
        else:
            self.state.pop(key, None)
        try:
            self._save_state()
        except OSError as exc:
            decky.logger.warning(f'state: {exc}')

    async def _tend_units(self):
        """Two minutes after the start (the session's units have run), a user unit that
        failed because its program is missing is masked for the console's user — reversible (userunits.py)."""
        try:
            await asyncio.sleep(120)
            before = list(self.state.get('masked_units') or [])
            after = await asyncio.to_thread(userunits.tend, self.account, before)
            if after != before:
                self.state['masked_units'] = after
                self._save_state()
                decky.logger.info(f'user units masked by ConsoleDeck: {after}')
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 — upkeep never stops the plugin
            decky.logger.warning(f'user units: {exc}')

    async def units_undo(self):
        """What ConsoleDeck masked, unmasked (reversible)."""
        left = await asyncio.to_thread(userunits.undo, self.account, self.state.get('masked_units') or [])
        self.state['masked_units'] = left
        self._save_state()
        return {'ok': not left, 'masked': left}

    async def _after_start(self):
        """What a start takes up: the signal a rest cut, lit again; the sound a rest cut, given
        back — unless the console restarted for an update while it rested, then the rest is taken up again (if nobody
        touches a controller first); and, two minutes after the start, « Redémarrée à … pour terminer la mise à jour »."""
        if self.state.pop('screen_asleep', None):
            self.screen.asleep = True
            lit = await asyncio.to_thread(self.screen.on)
            rest_ = getattr(self, 'rest', None)
            if self.screen.asleep:             # gamescopectl failed: known for the next start, and asked again a few times
                self.state['screen_asleep'] = True
                if rest_ is not None and rest_.screen is self.screen and (rest_.relight is None or rest_.relight.done()):
                    rest_.relight = asyncio.ensure_future(rest_._relight())
            decky.logger.info(f'screen left asleep by a rest: lit again ({lit}; {self.screen.last})')
        try:
            await self._follow_sunshine()      # the switch follows Sunshine's real state (systemd starts it)
        except Exception as exc:  # noqa: BLE001
            decky.logger.warning(f'sunshine: {exc}')
        await self._purge_outdated()           # the lines no longer true leave the history at the start
        resume = bool(self.state.pop('rest_before_reboot', None))
        muted = bool(self.state.pop('muted_by_rest', None))
        rebooted = self.state.get('rebooted_for')     # kept until the frontend says it was shown
        if isinstance(rebooted, dict) and time.time() - int(rebooted.get('at') or 0) > REBOOTED_KEEP_S:
            self.state.pop('rebooted_for', None)
            rebooted = None
        self._save_state()
        if muted and not resume:
            await self._unmute_soon()
        if resume:
            try:
                await asyncio.wait_for(self.frontend_seen.wait(), 180)
            except asyncio.TimeoutError:
                pass
            await asyncio.sleep(5)
            touched = self.watch.last > self.booted_at + 1
            if touched or self.rest.resting or await asyncio.to_thread(activity.game_running):
                if muted:
                    await self._unmute_soon()
            else:
                decky.logger.info('rest taken up again after the reboot of an update')
                await self.rest.start(self.settings, 'reboot', inherit_mute=muted)
        if isinstance(rebooted, dict) and rebooted.get('at'):
            try:
                await asyncio.wait_for(self.frontend_seen.wait(), 600)   # told to a frontend that listens
            except asyncio.TimeoutError:
                pass
            await asyncio.sleep(max(0, BOOT_QUIET_S - (time.time() - self.booted_at)))
            await self._emit('rebooted', at=int(rebooted['at']), why=list(rebooted.get('why') or []))
        unclean = self.state.get('unclean_stop')
        if isinstance(unclean, dict):
            try:
                await asyncio.wait_for(self.frontend_seen.wait(), 600)
            except asyncio.TimeoutError:
                pass
            await asyncio.sleep(max(0, BOOT_QUIET_S - (time.time() - self.booted_at)))
            await self._emit('unclean-stop', at=int(unclean.get('at') or 0))

    async def _unmute_soon(self, tries=12):
        """The sound a rest cut, given back once PipeWire answers (it may start after this backend)."""
        for _ in range(tries):
            state = await asyncio.to_thread(self.audio.muted)
            if state is False:
                return True
            if state is True and await asyncio.to_thread(self.audio.set_mute, False):
                decky.logger.info('sound cut by a rest that did not end: given back')
                return True
            await asyncio.sleep(10)
        return False

    async def _frontend_busy(self, wait=3.0, purpose='install'):
        """Asks the frontend what keeps the console busy without a lock of logind (MediaDeck's session, even paused, two
        hours at most; for a reboot, Steam's tray not empty): a short word ('' when nothing), None without an answer."""
        return await self._ask('busy', wait, purpose=purpose)

    async def busy_answer(self, ask_id, why):
        return self._answered(ask_id, str(why or '')[:40])

    async def _ask(self, kind, wait, **data):
        """An event told to the frontend that waits for its answer: what it answered, None without a word in `wait` seconds.
        Each question has its own number and its own place: two asked at once are both answered."""
        self.asks_id += 1
        ask_id, future = self.asks_id, asyncio.get_event_loop().create_future()
        self.asks[ask_id] = future
        try:
            await self._emit(kind, id=ask_id, **data)
            return await asyncio.wait_for(future, wait)
        except asyncio.TimeoutError:
            return None
        finally:
            self.asks.pop(ask_id, None)

    def _answered(self, ask_id, answer):
        """The answer to a question of _ask; a late or stray one is ignored."""
        future = self.asks.get(ask_id) if type(ask_id) is int else None
        if future is not None and not future.done():
            future.set_result(answer)
        return {'ok': True}

    def _countdown_running(self):
        return self.reboot_countdown is not None and not self.reboot_countdown.done()

    async def _reboot_after_countdown(self, again_to_sleep):
        """Out of the rest: « Redémarrage dans 1 min », and a press of a controller puts it off (until the console
        is at rest again). In the rest, the reboot goes at once (nobody watches; the rest is taken up after it).

        The countdown must be on screen — the frontend says so within NOTICE_SHOWN_S, else no reboot —; a press on its notification puts it off
        as a press of a controller does; a plugin installed or removed, a remote session, a game, a film or a transfer
        that begins during it put it off too. Put off: not before `idle_minutes` again."""
        start, t0 = self.watch.last, time.time()
        self.reboot_dismissed = False
        shown = await self._show_countdown(REBOOT_NOTICE_S)
        why = '' if shown else 'not-shown'
        for left in range(REBOOT_NOTICE_S, 0, -1):
            if why:
                break
            await asyncio.sleep(1)
            if self.watch.last > start or self.rest.last_activity > t0:
                why = 'press'
            elif getattr(self, 'reboot_dismissed', False):
                why = 'dismissed'
            elif await asyncio.to_thread(activity.game_running):
                why = 'game'
            elif left == REBOOT_NOTICE_S or left % 5 == 0:      # every five seconds, from the first
                why = await asyncio.to_thread(lambda: activity.recent_use(getattr(self, 'home', ''), self.settings['idle_minutes'] * 60)
                                              or ('transfer' if activity.transfer_running() else ''))
            if not why and left == 11 and not await self._show_countdown(10):
                why = 'not-shown'
        if why:
            self.reboot_put_off_until = time.time() + self.settings['idle_minutes'] * 60
            self.state['reboot_wait'] = why
            decky.logger.info(f'reboot after an update: put off ({why})')
            await self._emit('reboot-soon', seconds=0, postponed=True)
            return False
        self.state.pop('reboot_wait', None)
        await self._reboot(again_to_sleep)
        return True

    async def _show_countdown(self, seconds):
        """Tells the frontend « Redémarrage dans … » and waits for its word that the notification is on screen."""
        return bool(await self._ask('reboot-soon', NOTICE_SHOWN_S, seconds=seconds))

    async def reboot_notice_shown(self, notice_id, shown=True):
        """The frontend's word: the countdown's notification is on screen (or could not be shown)."""
        return self._answered(notice_id, bool(shown))

    async def reboot_put_off(self):
        """A press on the countdown's notification: the reboot waits for the next rest."""
        self.reboot_dismissed = True
        return {'ok': True}

    # ---- the previous run ended without a clean shutdown (lastboot.py) ------------------------------------------

    async def _look_at_last_run(self):
        """At the start, before this run's heartbeat is written: whether the previous run went off without a clean
        shutdown (the login records), and when it was last seen alive (the heartbeat it left). What is found is kept in
        the state until the panel has written it in the history, once."""
        self.alive_path = maintenance.STATE_DIR / 'alive.json'
        self.boot_id = lastboot.boot_id()
        try:
            recs = await asyncio.to_thread(lastboot.records)
            found = lastboot.unclean_stop(recs, lastboot.read_alive(self.alive_path), self.boot_id, int(self.state.get('unclean_told') or 0))
        except Exception as exc:  # noqa: BLE001 — never a reason not to start
            decky.logger.warning(f'last run: {exc}')
            found = None
        if found:
            decky.logger.info(f"the previous run ended without a clean shutdown (last seen alive at {found['at'] or 'an unknown time'})")
            self.state['unclean_stop'] = found
            self.state['unclean_told'] = found['started']
            self.state['last_stop'] = dict(found)      # kept for the technical details; the rest is read in _loop
            self._save_state()
        await asyncio.to_thread(lastboot.write_alive, self.alive_path, self.boot_id)

    async def _alive_loop(self):
        """This run's heartbeat, once a minute: the time a sudden power-off will be said at, at the next start."""
        while True:
            await asyncio.sleep(lastboot.ALIVE_EVERY_S)
            try:
                heat = max((t for t in (await asyncio.to_thread(health.temperatures)).values() if t), default=None)
            except Exception:         # noqa: BLE001 — the heartbeat matters more than the heat
                heat = None
            await asyncio.to_thread(lastboot.write_alive, self.alive_path, self.boot_id, None, heat)

    async def _look_at_last_stop(self):
        """What the interrupted run left (lastboot.stop_facts), read once, during the start that follows it."""
        stop = self.state.get('last_stop')
        if not isinstance(stop, dict) or stop.get('read'):
            return
        stop.update(await asyncio.to_thread(lastboot.stop_facts, stop.get('started') or 0, updates.LOGS), read=True)
        self._save_state()
        decky.logger.info(f"the interrupted run: {stop.get('reason') or 'no reason given'}, {stop.get('temp') or '?'} °C, journal {stop.get('log') or 'not kept'}")

    async def unclean_stop_shown(self):
        """« La console s'est éteinte sans prévenir » is in the history: not said again."""
        if self.state.pop('unclean_stop', None) is not None:
            self._save_state()
        return {'ok': True}

    async def rebooted_shown(self):
        """« Redémarrée à … pour terminer la mise à jour » is on screen (or in the history): not said again."""
        if self.state.pop('rebooted_for', None) is not None:
            self._save_state()
        return {'ok': True}

    # ---- calls from the panel ---------------------------------------------------------------------------------

    async def get_status(self):
        # asked every 3 s during an update: its reads of /proc, systemd and steam.cfg in one thread
        (at_rest, why), unit, held = await self._rest_reads()
        return {'version': __version__, 'settings': self.settings, 'state': self.state, 'checking': self.checking,
                'system': self.system, 'hook': self.hook, 'rtc': maintenance.RTC_ALARM.exists(),
                'unit': unit, 'reboot_due': self._reboot_due(), 'drivers_hold': self._drivers_hold(),
                'next_check': maintenance.next_check(self.settings, self.state.get('last_check'), self._check_failures()),
                'at_rest': at_rest, 'busy': why,
                'package_lock': await asyncio.to_thread(activity.package_lock),
                'mirrors': await asyncio.to_thread(mirrors.first_servers) if self.system.get('engine') == 'pacman' else [],
                'idle_seconds': self.rest.idle_seconds(), 'kernel': os.uname().release,
                'next_maintenance': maintenance.next_maintenance(self.settings['maintenance_hour']),
                'sleep_by': maintenance.sleep_owner(), 'alarm': self._armed, 'wol': await asyncio.to_thread(self.wol.get),
                'notices': self.notices, 'rest': self.rest.status(), 'steam_held': held,
                # the version of Steam's client that runs and the one downloaded that waits for Steam's next start
                'steam_client': await asyncio.to_thread(steamrefresh.client_versions, self.home)}

    async def steam_hold(self):
        """Whether Steam's own update is held (steam.cfg), for the frontend's mask of Decky's
        pending updates — Decky 4 runs only on the new client."""
        home = getattr(self, 'home', '') or getattr(decky, 'DECKY_USER_HOME', '')    # asked before the start set self.home
        return {'ok': True, 'held': await asyncio.to_thread(steamrefresh.steam_held, home)}

    async def check_now(self):
        if self.checking:
            return {'ok': False, 'error': tr('Vérification déjà en cours.', 'A check is already running.')}
        await self._check(asked=True)
        return {'ok': True}

    async def install_now(self, then_reboot=False):
        """« Installer maintenant »: what waits, the kernel kept out (it waits for a reboot chosen);
        « Installer et redémarrer » (`then_reboot`, after the player's answer): everything, the kernel too, then the
        countdown of the reboot once the install is over and the DKMS modules are there."""
        if await asyncio.to_thread(activity.game_running):
            return {'ok': False, 'error': tr('Un jeu est lancé : la mise à jour attendra.', 'A game is running: the update will wait.')}
        self.state.pop('blocked', None)
        kernels = updates.kernel_packages(self.state.get('packages')) if self.system.get('engine') == 'pacman' else []
        if then_reboot:
            result = await self._install(reason='manual')
            if result.get('ok'):
                self.state['reboot_when_done'] = True
                self.state.pop('kernel_wait', None)
                self._save_state()
            return result
        if self.state.get('packages') and not any(self._flatpaks()) and await asyncio.to_thread(activity.package_lock) == 'package-lock':
            return {'ok': False, 'error': tr('La dernière installation a été interrompue : son verrou bloque celle-ci.', 'The last install was cut short: its lock blocks this one.')}
        if kernels and not [p for p in self.state.get('packages') or [] if p.get('name') not in kernels] and not any(self._flatpaks()):
            return {'ok': False, 'error': tr('Seule la mise à jour du système reste : elle demande un redémarrage (« Installer et redémarrer »).',
                                             'Only the system update is left: it needs a restart (“Install and restart”).')}
        return await self._install(reason='manual', hold=kernels)

    async def repair_package_lock(self, sure=False):
        """« Réparer » on the Updates page, once the player answered its question (`sure`): the lock an install cut short
        left behind is taken away (only that one: older than this start, no package manager running), pacman checks its
        database, and the page offers the install again. Never without the question."""
        if not sure:
            return {'ok': False, 'error': tr('Réparation non confirmée.', 'Repair not confirmed.')}
        result = await asyncio.to_thread(updates.repair_lock, activity.package_lock, activity.PACMAN_LOCK)
        if not result.get('ok'):
            if result.get('error') == 'not_orphan':
                return {'ok': False, 'error': tr('Plus rien à réparer : le verrou est parti, ou une installation tourne.', 'Nothing left to repair: the lock is gone, or an install is running.')}
            return {'ok': False, 'error': tr('Le verrou n’a pas pu être retiré.', 'The lock couldn’t be removed.')}
        decky.logger.info(f'package lock left by a cut install removed by the player; pacman -Dk {"clean" if result["db_ok"] else "reports problems"}')
        self.state['lock_repair'] = {'at': int(time.time()), 'db_ok': result['db_ok'], 'detail': result.get('detail', '')}
        self._save_state()
        if not result['db_ok']:
            return {'ok': False, 'error': tr('Verrou retiré, mais la base des paquets signale des erreurs : voir « Détails ».', 'Lock removed, but the package database reports errors: see “Details”.')}
        return {'ok': True}

    async def console_name(self):
        """The console's name on the network (« Paramètres › Système › À propos »)."""
        return {'ok': True, 'name': await asyncio.to_thread(consolename.current)}

    async def set_console_name(self, name='', sure=False):
        """The console renamed, once the player answered the question (`sure`): systemd, /etc/hosts (copied first), Avahi.
        Nothing restarts."""
        if not sure:
            return {'ok': False, 'error': tr('Nom non confirmé.', 'Name not confirmed.')}
        r = await asyncio.to_thread(consolename.rename, name)
        if not r.get('ok'):
            return {'ok': False, 'error': tr('Ce nom ne convient pas : lettres de a à z, chiffres et tirets, 63 caractères au plus.', 'That name won’t do: letters a to z, digits and hyphens, 63 characters at most.')
                    if r.get('error') == 'invalid' else tr('Le système a refusé ce nom.', 'The system refused that name.')}
        if r.get('changed'):
            decky.logger.info(f"console renamed: {r['old']} → {r['new']} (hosts {'updated' if r['hosts'] else 'unchanged'}, avahi {r['avahi']})")
        return {'ok': True, 'name': r['new'], 'changed': r['changed'], 'avahi': r['avahi']}

    async def mirror_survey(self):
        """The servers of the system's updates: per list in use, the one first now and the ones looked at, healthiest
        first (mirrors.py: two HEAD requests each, nothing downloaded)."""
        if self.system.get('engine') != 'pacman':
            return {'ok': False, 'error': 'engine'}
        rows = await asyncio.to_thread(mirrors.survey)
        return {'ok': True, 'lists': mirrors.public(rows), 'auto': bool(self.settings.get('mirror_auto'))}

    def _mirror_auto_sync(self):
        """The healthiest server of each list put first (lists whose first server is already the healthiest unchanged).
        [{list, host, backup}] of what changed."""
        changed = []
        for entry in mirrors.survey():
            pick = mirrors.best(entry)
            if pick and pick != entry['first']:
                r = mirrors.put_first(entry['list'], pick)
                if r.get('ok') and r.get('changed'):
                    changed.append({'list': os.path.basename(entry['list']), 'host': mirrors.host(pick), 'backup': r['backup']})
        if changed:
            decky.logger.info('update servers put first: ' + ', '.join(f"{c['list']} → {c['host']}" for c in changed))
        return changed

    async def mirror_set(self, list_name='', template=''):
        """The player's choice: `template` put first in the list `list_name` (a server the list already has), or, with
        `template` « auto », the healthiest of every list. Then the check is made again."""
        if self.system.get('engine') != 'pacman' or self.checking:
            return {'ok': False, 'error': tr('Une vérification est en cours.', 'A check is running.') if self.checking else 'engine'}
        if template == 'auto':
            changed = await asyncio.to_thread(self._mirror_auto_sync)
        else:
            path = next((p for p in mirrors.lists_in_use() if os.path.basename(p) == list_name), None)
            if not path or template not in mirrors.servers(path):
                return {'ok': False, 'error': tr('Ce serveur n’est pas dans la liste.', 'That server isn’t in the list.')}
            r = await asyncio.to_thread(mirrors.put_first, path, template)
            if not r.get('ok'):
                return {'ok': False, 'error': tr('La liste des serveurs n’a pas pu être modifiée.', 'The server list couldn’t be changed.')}
            changed = [{'list': list_name, 'host': mirrors.host(template), 'backup': r['backup']}] if r.get('changed') else []
            if changed:
                decky.logger.info(f'update server put first by the player: {list_name} → {mirrors.host(template)}')
        await self._check(asked=True)
        return {'ok': True, 'changed': changed, 'check_error': self.state.get('check_error', '')}

    async def reboot_now(self, sure=False):
        """« Redémarrer pour finir la mise à jour »: only once the player answered the question
        (`sure`): a reboot was made by one press of A on the button the Updates page focuses first."""
        if not sure:
            return {'ok': False, 'error': tr('Redémarrage non confirmé.', 'Restart not confirmed.')}
        # while Steam's update is held (steam.cfg:
        # BootStrapperInhibitAll), the button is hidden and the restart refused, even answered — a restart could apply it.
        if await asyncio.to_thread(steamrefresh.steam_held, self.home):
            return {'ok': False, 'held': True, 'error': held_reboot_words()}
        if (await asyncio.to_thread(updates.unit_state))['active'] in ('active', 'activating'):
            return {'ok': False, 'error': tr('Une mise à jour est en cours.', 'An update is running.')}
        if not await self._reboot(again_to_sleep=False, told=False):
            if getattr(self, 'reboot_refused', ''):
                return {'ok': False, 'error': tr('La console a refusé de redémarrer : un programme la retient. Réessayer dans un moment.',
                                                 'The console refused to restart: a program holds it. Try again in a moment.')}
            return {'ok': False, 'held': True, 'error': held_reboot_words()}
        return {'ok': True}

    async def sleep_test(self, seconds=180, sure=False):
        """Puts the console to sleep with the clock set to wake it in `seconds`; notes whether something woke it before
        (the network, a controller) or the clock did. off the panel, and refused unless `sure` — on a BC-250 under
        CachyOS the console never came back from such a sleep and the power had to be cut."""
        if not sure:
            return {'ok': False, 'error': tr('Essai de veille retiré : une veille qui ne revient pas demande de couper le courant.', 'Sleep test removed: a sleep that does not come back needs the power to be cut.')}
        if updates.unit_state()['active'] in ('active', 'activating'):
            return {'ok': False, 'error': tr('Une mise à jour est en cours.', 'An update is running.')}
        if activity.game_running():
            return {'ok': False, 'error': tr('Un jeu est lancé.', 'A game is running.')}
        owner = maintenance.sleep_owner()
        try:
            at = await asyncio.to_thread(maintenance.arm_test, seconds, owner)
        except (OSError, ValueError) as exc:
            return {'ok': False, 'error': tr('Alarme impossible', 'Alarm refused') + f'{colon()}{exc}'}
        self.state['sleep_test'] = {'started': int(time.time()), 'alarm': at, 'by': owner}
        self._save_state()
        asyncio.get_event_loop().create_task(self._watch_test(at))
        decky.logger.info(f'sleep test: alarm in {at - int(time.time())} s ({owner})')
        subprocess.Popen(['/bin/sh', '-c', 'sleep 3; exec /usr/bin/systemctl suspend'], start_new_session=True)
        return {'ok': True, 'alarm': at, 'sleep': owner}

    async def _watch_test(self, alarm):
        before = maintenance.asleep_seconds()
        deadline = time.monotonic() + 1800          # the monotonic clock stands still while asleep
        while time.monotonic() < deadline:
            await asyncio.sleep(2)
            if maintenance.slept(before, maintenance.asleep_seconds(), minimum=5):
                woke = int(time.time())
                test = self.state.get('sleep_test') or {}
                test.update(woke=woke, early=woke < alarm - 5)
                self.state['sleep_test'] = test
                self._save_state()
                decky.logger.info(f"sleep test: awake {woke - test.get('started', woke)} s after it began, "
                                  f"{'before the alarm' if test['early'] else 'by the alarm'}")
                await self._emit('test-woke', early=test['early'], seconds=woke - test.get('started', woke))
                return

    async def save_settings(self, settings):
        before = {k: self.settings.get(k) for k in ('snapshot_limit', 'boot_menu_seconds')}
        self.settings = maintenance.clamp_settings({**self.settings, **(settings or {})})
        if any(self.settings[k] != v for k, v in before.items()):
            if await asyncio.to_thread(activity.game_running):
                self.upkeep_dirty = True          # put in place at the first minute without a game
            else:
                await self._upkeep_apply()
        _write_json(self.settings_path, self.settings)
        self.nosleep = await asyncio.to_thread(nosleep.apply, self.settings['no_suspend'])
        self._hook_next = None
        self._arm()
        await self._remote_config()
        await self._sync_remote()
        if 'declined_updates' in (settings or {}):   # a game's update turned down leaves the history at once
            await self._purge_outdated()
        if 'sunshine_enabled' in (settings or {}):   # only when the switch itself was moved
            await self._set_sunshine(bool(settings['sunshine_enabled']))
        # the frontend keeps its own copy of the settings (the curtain, the toasts read it when Steam tells
        # something): a save made elsewhere than its panel reaches it too (seen on a BC-250: the curtain stayed off).
        await self._emit('settings', settings=self.settings)
        return {'ok': True, 'settings': self.settings, 'hook': self.hook, 'alarm': self._armed}

    async def set_wake_on_lan(self, on):
        result = await asyncio.to_thread(wol.enable, bool(on))
        if result.get('ok') and result.get('state'):
            self.wol.put(result['state'])
        else:
            self.wol.forget()             # a half-done change: read again at the next look
        return result

    async def set_language(self, code):
        """The panel says which language Steam's interface uses; the messages follow it."""
        lang = i18n.set_language(code)
        await self._remote_config()
        return {'ok': True, 'lang': lang}

    async def get_settings(self):
        """the settings alone, read once at load (the quick access tab): nothing is run for them."""
        self.frontend_seen.set()
        return {'ok': True, 'settings': self.settings}

    # ---- « Mode de ce jeu » (gamemode.py): the frontend switches the profiles of BC-250 Performance; only its note is kept here
    async def game_mode_note(self):
        """The note of a mode put in place for a game (None: none), and the name under which BC-250 Performance is called."""
        return {'ok': True, 'note': self.game_note.read(), 'plugin': gamemode.BC250_PLUGIN}

    async def game_mode_note_put(self, note):
        """Written before the switch: the game, the profile of before, the profile made active."""
        try:
            written = await asyncio.to_thread(self.game_note.write, note)
        except OSError as exc:
            return {'ok': False, 'error': str(exc)}
        return {'ok': written is not None, 'note': written, 'error': '' if written else 'invalid note'}

    async def game_mode_note_clear(self):
        try:
            await asyncio.to_thread(self.game_note.clear)
        except OSError as exc:
            return {'ok': False, 'error': str(exc)}
        return {'ok': True, 'note': None}

    async def add_notice(self, entry):
        """A notification the panel gave or held during a game: kept among the last 20."""
        self.notices = notices.add(self.notices, entry)
        _write_json(self.notices_path, self.notices)
        return {'ok': True, 'notices': self.notices}

    async def get_notices(self):
        await self._purge_outdated()       # a line no longer true is never shown on the page
        return {'ok': True, 'notices': self.notices}

    def _decky_home(self):
        return getattr(decky, 'DECKY_HOME', '') or str(Path(self.home or '/home/deck') / 'homebrew')

    async def _purge_outdated(self, pending=None, loader=''):
        """The lines of the history that no longer say something true leave it (notices.outdated):
        an offer of a version already installed, Decky's « N mises à jour de plugins » once it offers none (`pending` from
        the frontend), a disabled plugin's failed load, another plugin's error from a run of Decky that has ended. What
        went is logged by its key only. Returns how many went."""
        if not hasattr(self, 'notices') or not hasattr(self, 'notices_path'):
            return 0
        try:
            facts = await asyncio.to_thread(notices.decky_facts, self._decky_home())
        except Exception as exc:  # noqa: BLE001 — the history is a convenience
            decky.logger.warning(f'notices: facts ({exc})')
            return 0
        if isinstance(pending, int) and pending >= 0:
            facts['pending'] = pending
        if isinstance(loader, str) and loader.strip():
            facts['loader'] = loader.strip()[:40]
        facts['declined'] = list((getattr(self, 'settings', None) or {}).get('declined_updates') or [])   # the games whose update the user turned down
        went = [str(e.get('key') or e.get('title'))[:60] for e in self.notices if notices.outdated(e, facts)]
        self.notices, gone = notices.forget_outdated(self.notices, facts)
        if gone:
            decky.logger.info('notices: no longer true, out of the history: ' + ', '.join(went))
            _write_json(self.notices_path, self.notices)
        return gone

    async def forget_outdated(self, facts=None):
        """called by the panel two minutes after its start and every ten minutes, with what only the frontend knows
        of Decky: how many plugin updates it offers now (`pending`, None while unknown) and its own version (`loader`)."""
        facts = facts if isinstance(facts, dict) else {}
        pending = facts.get('pending')
        gone = await self._purge_outdated(pending if isinstance(pending, int) and not isinstance(pending, bool) else None, str(facts.get('loader') or ''))
        return {'ok': True, 'gone': gone, 'notices': self.notices}

    async def forget_load_errors(self, loaded):
        """The lines « Un plugin n'a pas démarré » of the plugins that run now are taken out of the history."""
        self.notices, gone = notices.forget_load_errors(self.notices, loaded)
        if gone:
            _write_json(self.notices_path, self.notices)
        return {'ok': True, 'gone': gone, 'notices': self.notices}

    async def forget_notices(self, keys):
        """The lines of these keys leave the history (what they said is no longer true)."""
        self.notices, gone = notices.forget_keys(self.notices, keys)
        if gone:
            _write_json(self.notices_path, self.notices)
        return {'ok': True, 'gone': gone, 'notices': self.notices}

    async def forget_lines(self, lines):
        """Lines of the history named by sender, title and time leave it (notices.forget_lines): a trial's lines that came
        before its mark was known. Logged by their count only."""
        self.notices, gone = notices.forget_lines(self.notices, lines)
        if gone:
            decky.logger.info(f'notices: {gone} line(s) taken out of the history on request')
            _write_json(self.notices_path, self.notices)
        return {'ok': True, 'gone': gone, 'notices': self.notices}

    async def clear_notices(self):
        self.notices = []
        _write_json(self.notices_path, self.notices)
        return {'ok': True, 'notices': []}

    async def get_log(self):
        run = self.state.get('last_run') or {}
        summary = {k: run[k] for k in ('result', 'count', 'finished', 'failed', 'code', 'cleanup_failed') if k in run}
        summary['running'] = bool(run.get('log') and not run.get('finished'))
        refused = self.state.get('last_refusal') or {}
        return {'ok': True, 'log': updates.log_tail(run.get('log', ''), 8000) if run.get('log') else '', 'run': summary,
                'refused': {'at': refused.get('at') or 0, 'error': str(refused.get('error') or '')} if refused else None}

    # ----: the web remote ------------------------------------------------------------------------------------

    def _make_remote(self):
        """The remote's HTTP server. By default a process of the console's user (remoteproc.py): the page of the phone,
        the pairing and the rule of the local network run without root; only the commands come back here, checked again.
        `remote_as_root` (off): the former way, the server inside this root backend (a console without python3)."""
        if self.settings['remote_as_root']:
            return remote.RemoteServer(page=lambda: remote_page.page(self.settings['reduced_motion'], getattr(self, 'state', {}).get('page_look')),
                                       on_command=self._remote_command, state=self._remote_state, on_file=self._remote_file,
                                       peer_ok=lambda peer: not self.settings['remote_lan_only'] or self.lan.allows(peer),
                                       portal=self._portal_pages,
                                       pairing=remote.Pairing(kept=self.phones, on_change=self._keep_phones),
                                       manifest=lambda: remote_page.manifest(getattr(self, 'state', {}).get('page_look')))
        return remoteproc.UserServer(remoteproc.account_for(getattr(decky, 'DECKY_USER', '')), on_command=self._remote_command,
                                     state=self._remote_state, on_file=self._remote_file, on_exit=self._remote_ended, log=decky.logger.warning,
                                     home=self.home, phones=lambda: self.phones, on_phones=self._keep_phones)

    def _keep_phones(self, kept):
        """The paired phones as the remote's server tells them: digests and days, kept across restarts; no file when none."""
        self.phones = remote.clean_phones(kept)
        try:
            if self.phones:
                _write_json(self.phones_path, self.phones, mode=0o600)
            else:
                self.phones_path.unlink(missing_ok=True)
        except OSError as exc:
            decky.logger.warning(f'web remote: the paired phones were not kept ({type(exc).__name__})')

    def _remote_as_root(self):
        return not isinstance(self.remote, remoteproc.UserServer)

    async def _remote_config(self):
        """The server under the console's user follows the language, « Animations réduites », « Réseau local seulement »."""
        if isinstance(getattr(self, 'remote', None), remoteproc.UserServer):
            await self.remote.configure('fr' if i18n.french() else 'en', self.settings['reduced_motion'],
                                        self.settings['remote_lan_only'], getattr(self, 'state', {}).get('page_look'))

    async def _remote_ended(self, tail):
        """The server under the console's user ended without being asked: told, and started again (3 times an hour)."""
        decky.logger.warning('web remote: its server ended' + (f' ({tail[-300:]})' if tail else ''))
        self.remote_error = tr('Le serveur de la télécommande s’est arrêté.', 'The remote’s server stopped.')
        now = time.monotonic()
        self.remote_ends = [t for t in self.remote_ends if now - t < 3600] + [now]
        if len(self.remote_ends) <= 3:
            async def again():
                await asyncio.sleep(5)
                await self._sync_remote()
            self.extra.append(asyncio.ensure_future(again()))

    async def _sync_remote(self):
        """The server runs exactly while `remote_enabled` is on, on `remote_port`, under the user `remote_as_root` says. One
        pass at a time, each with the settings of its moment: two starts at once ended each other's server."""
        if getattr(self, 'remote_turn', None) is None:
            self.remote_turn = asyncio.Lock()
        async with self.remote_turn:
            await self._sync_remote_now()

    async def _sync_remote_now(self):
        want = self.settings['remote_enabled']
        port = self.settings['remote_port']
        as_root = self.settings['remote_as_root']
        if not want and (self.phones or self.remote.running()):    # turned off: every phone is forgotten
            await self.remote.forget_phones()
            self._keep_phones({})
        if self.remote.running() and (not want or self.remote.port != port or self._remote_as_root() != as_root):
            await self.remote.stop()
            decky.logger.info('web remote stopped')
        if not self.remote.running() and self._remote_as_root() != as_root:
            await self.remote.stop()
            self.remote = self._make_remote()
        if not want:
            self.vkbd.close()
        if want and not self.remote.running():
            try:
                await self._remote_config()
                await self.remote.start(port)
                self.remote_error = ''
                who = 'root' if as_root else (getattr(decky, 'DECKY_USER', '') or '?')
                decky.logger.info(f'web remote listening on port {port} (server as {who})')
                if not await asyncio.to_thread(self.vkbd.open):
                    decky.logger.warning(f'web remote: no virtual keyboard to wake the screen saver ({self.vkbd.error})')
            except OSError as exc:
                self.remote_error = f'{type(exc).__name__}: {exc}'[:200]
                decky.logger.warning(f'web remote: {self.remote_error}')
        elif not want:
            self.remote_error = ''

    async def _remote_command(self, cmd):
        """One command of the phone. The first press during a rest, or over Steam's screen saver, only wakes the console (as
        a controller would); what the page names — a game to launch, the rest, a game to quit — wakes it, then is done."""
        self.rest.note_activity()
        what = cmd['do']
        if self.rest.resting and what != 'rest':
            await self.rest.end('remote')
            if what == 'press':
                return {'ok': True, 'woke': True, 'resting': False}
        # Steam's screen saver: closed by a real input, Shift typed by the virtual keyboard (no function of Steam closes
        # it) — as a real controller's first press does. Seen from CEF's list of windows here; for the other commands the
        # frontend is asked too (it also resets the « Away » state). A press is looked at by the frontend on its way, which
        # asks for Shift itself (remote_wake_key).
        shown = await asyncio.to_thread(steamsaver.saver_shown)
        if not shown and what != 'press':
            shown = await self._wake_steam()
        if shown:
            await asyncio.to_thread(self.vkbd.tap)
            if what not in ('launch', 'rest', 'quit'):
                return {'ok': True, 'woke': True, 'resting': self.rest.resting}
            if not await self._saver_gone():
                return {'ok': False, 'error': 'saver', 'resting': self.rest.resting}
        if what == 'volume':
            return {**await asyncio.to_thread(self.audio.volume, cmd['step']), 'resting': self.rest.resting}
        game = await asyncio.to_thread(activity.game_running) if what in ('rest', 'launch', 'field', 'text', 'press') else False
        if what == 'rest':
            if game and not self.settings['rest_freeze']:
                return {'ok': False, 'error': 'game', 'resting': False}
            return await self.rest.start(self.settings, 'remote', game=game)
        if what == 'press' and not game:
            await self._emit('remote', **cmd)      # pressed by the frontend, the way Steam's own UI does
            return {'ok': True, 'resting': self.rest.resting}
        if game and what != 'press':           # a launch over a game, a text typed into one
            return {'ok': False, 'error': 'game', 'resting': False}
        # a press during a game: only the frontend knows whether a menu or a page of Steam is over it (remoteInput.ts)
        if what in ('launch', 'quit'):
            self.now_seen = None                   # what the phone reads next is read again in Steam
        self.phone_text = cmd.get('text')          # taken by the frontend (remote_text), never in an event
        try:
            answer = await self._ask_frontend(what, **{k: v for k, v in cmd.items() if k in ('appid', 'enter', 'button', 'repeat')})
        finally:
            self.phone_text = None
        if answer is None:
            return {'ok': False, 'error': 'steam', 'resting': self.rest.resting}
        error = str(answer.get('error') or '')[:20]
        if what == 'field' and answer.get('ok') is True:      # the field's own name, for the phone
            return {'ok': True, 'name': ''.join(ch for ch in str(answer.get('name') or '') if ch.isprintable())[:60], 'resting': self.rest.resting}
        return {'ok': answer.get('ok') is True, 'resting': self.rest.resting,
                **({'error': error} if error else {} if answer.get('ok') is True else {'error': 'steam'})}

    async def _saver_gone(self, wait=4.0, every=0.25):
        """Steam's screen saver closed for a command that is to be done: looked at until it is gone, Shift typed again
        each second meanwhile. False when it still shows after `wait` seconds."""
        started = tapped = time.monotonic()
        while time.monotonic() - started < wait:
            await asyncio.sleep(every)
            if not await asyncio.to_thread(steamsaver.saver_shown) and not await self._wake_steam():
                return True
            if time.monotonic() - tapped >= 1:
                await asyncio.to_thread(self.vkbd.tap)
                tapped = time.monotonic()
        return False

    async def _ask_frontend(self, do, wait=3.0, **data):
        """Asks the frontend something of Steam's interface and waits for its answer (remote_answer): a dict; None without
        one within `wait` seconds."""
        answer = await self._ask('remote', wait, do=do, **data)
        return answer if isinstance(answer, dict) else None

    async def remote_answer(self, ask_id, answer):
        """The frontend's answer to _ask_frontend."""
        return self._answered(ask_id, answer)

    async def remote_text(self):
        """The line the phone typed, taken once by the frontend that writes it into the open field."""
        text, self.phone_text = self.phone_text, None
        return {'text': text or ''}

    async def _wake_steam(self, wait=0.5):
        """Asks the frontend to wake Steam (steamWake.ts); True when its screen saver was on screen. False when the
        frontend does not answer within `wait` seconds."""
        return bool(await self._ask('remote', wait, do='wake'))

    async def remote_wake_key(self):
        """The frontend saw Steam's screen saver on a press of the remote: Shift, typed once."""
        if not self.remote.running():
            return {'ok': False}
        return {'ok': await asyncio.to_thread(self.vkbd.tap), **self.vkbd.status()}

    async def remote_woke(self, wake_id, shown):
        """The frontend's answer to a wake: whether Steam's screen saver was on screen."""
        return self._answered(wake_id, bool(shown))

    async def _remote_state(self):
        """What the phone's page shows, read when it asks and never otherwise. The recent games come from Steam's own list,
        kept by the frontend: asked again after a minute."""
        if time.monotonic() - self.recent_at > 60:
            self.recent_event.clear()
            await self._emit('remote', do='recent')
            try:
                await asyncio.wait_for(self.recent_event.wait(), 1.5)
            except asyncio.TimeoutError:
                pass
        return {'recent': self.recent, 'resting': self.rest.resting, **await self._remote_now()}

    async def _remote_now(self):
        """The game that runs and the downloads (Steam's, GameDeck's when it is there), read again after 5 s — 15 s during
        a game, whatever the number of phones that ask."""
        fresh = 15 if (self.now_seen or {}).get('game') else 5
        if self.now_seen is None or time.monotonic() - self.now_at > fresh:
            told = remote.clean_now(await self._ask_frontend('now', wait=1.5))
            if told['game'] is None and await asyncio.to_thread(activity.game_running):
                told['game'] = {'appid': 0, 'name': ''}        # a game Steam's interface does not name: said, not quit
            self.now_seen, self.now_at = told, time.monotonic()
        return self.now_seen

    async def remote_recent(self, games):
        """The frontend's list of the last games played (Steam's appStore): kept for the phone."""
        out = []
        for g in games if isinstance(games, list) else []:
            try:
                appid = int((g or {}).get('appid'))
            except (TypeError, ValueError, AttributeError):
                continue
            name = ''.join(ch for ch in str(g.get('name') or '') if ch.isprintable()).strip()[:80]
            if 0 < appid < 2 ** 32 and name and all(x['appid'] != appid for x in out):
                out.append({'appid': appid, 'name': name})
        self.recent, self.recent_at = out[:12], time.monotonic()
        self.recent_event.set()
        return {'ok': True, 'count': len(self.recent)}

    async def get_remote(self):
        info = await self.remote.describe() if self.remote.running() else {'running': False}
        # the phone portal: what else the same address offers now (names only, never a page's path)
        portal = [f"{p['from']} · {p['name']}" for p in await self._portal_pages()] if self.remote.running() else []
        return {'ok': True, 'enabled': self.settings['remote_enabled'], 'error': self.remote_error, **info,
                'wake_key': self.vkbd.status(), 'portal': portal, 'as_root': self._remote_as_root(),
                'user': 'root' if self._remote_as_root() else getattr(decky, 'DECKY_USER', '')}

    async def remote_pairing(self, on):
        """« Associer un téléphone » opened (or a new code asked) or closed on the TV: a phone is accepted only while open."""
        if not self.remote.running():
            return {'ok': False, 'running': False}
        info = await self.remote.set_pairing(bool(on))
        return {'ok': bool(info.get('running')), **info}

    async def remote_forget(self):
        """« Oublier les téléphones »."""
        info = await self.remote.forget_phones()
        self._keep_phones({})
        return {'ok': True, **info}

    async def _portal_pages(self):
        """The phone portal: the pages the other plugins offer the phone (phoneportal.py), in the language of Steam. Their
        paths (a one-time key, a pairing code) go to a paired phone only, through remote.py, and never to the log."""
        return await asyncio.to_thread(remoteproc.portal_pages, self.home, self.remote.port)

    # ----: the rest mode ---------------------------------------------------------------------------------------

    async def rest_start(self):
        game = await asyncio.to_thread(activity.game_running)
        if game and not self.settings['rest_freeze']:
            return {'ok': False, 'error': tr('Un jeu est lancé : activer « Geler le jeu pendant le repos » pour le mettre en repos.',
                                             'A game is running: turn on “Freeze the game during rest” to rest with it.')}
        return await self.rest.start(self.settings, 'button', game=game)

    async def rest_end(self, reason='page'):
        return await self.rest.end(str(reason or 'page')[:20])

    async def _rest_loop(self):
        """Every second while resting: a touch ends it; every 5 s, a game that starts (a game frozen by the rest stays frozen);
        every minute, the power-off after N hours. Every 30 s otherwise: the rest by itself, if wanted."""
        since_auto = since_off = since_stream = since_game = 0.0
        while True:
            try:
                if self.rest.resting:
                    if self.rest.woken():
                        await self.rest.end('input')
                    elif not self.rest.frozen and not self.rest.freezing and time.monotonic() - since_game >= 5:
                        # a walk of all /proc (~400 processes): every 5 s and in a thread, so the loop stays free
                        since_game = time.monotonic()
                        if await asyncio.to_thread(activity.game_running) and self.rest.resting and not self.rest.frozen:
                            await self.rest.end('game')
                    elif time.monotonic() - since_stream >= 5 and not self.rest.freezing:
                        # a screen that starts streaming the console (Moonlight) ends the rest: the signal lit, the
                        # game thawed, the sound back — what it streams is the console's own picture
                        since_stream = time.monotonic()
                        if await asyncio.to_thread(sunshine.session_open):
                            await self.rest.end('moonlight')
                    elif self.settings['rest_poweroff_hours'] and time.monotonic() - since_off >= 60:
                        since_off = time.monotonic()
                        await self._poweroff_if_due()
                    await asyncio.sleep(1)
                    continue
                if self.settings['rest_auto'] and time.monotonic() - since_auto >= 30:
                    since_auto = time.monotonic()
                    idle = self.rest.idle_seconds()
                    if idle >= self.settings['rest_minutes'] * 60:   # cheap first; then the game and the « idle » locks
                        game = await asyncio.to_thread(activity.game_running)
                        held = [] if game else await asyncio.to_thread(activity.inhibitors)
                        if rest.auto_due(self.settings, idle, game, bool(held), self.rest.resting):
                            decky.logger.info(f'rest after {idle // 60} min without a touch')
                            await self.rest.start(self.settings, 'auto')
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001 — the loop never dies on one bad look
                decky.logger.warning(f'rest: {exc}')
            await asyncio.sleep(1 if self.rest.resting else 5)

    # ----: the power-off after a long rest, « Empêcher la mise en veille » ----------------------------------------

    async def _poweroff_busy(self):
        """Why the console must stay on now ('' when nothing): the same things as the updates' rest, and Steam downloading."""
        if self.rest.frozen:
            return 'frozen'
        if self.disk_upkeep.running:
            return 'upkeep'
        if await asyncio.to_thread(activity.package_lock) == 'package-manager':     # a lock left behind holds nothing here
            return 'package-manager'
        if await asyncio.to_thread(activity.transfer_running) or await asyncio.to_thread(activity.torrent_writing):
            return 'transfer'
        if (await asyncio.to_thread(updates.unit_state))['active'] in ('active', 'activating') or self._vpn_job_open():
            return 'update'
        if await asyncio.to_thread(activity.inhibitors):
            return 'in-use'
        steam = await self._steam_downloading()
        if steam is not False:
            return 'steam-download' if steam else 'steam-unknown'    # no answer: not off on a guess
        return ''

    async def _steam_downloading(self, wait=3.0):
        """Asks the frontend whether Steam downloads now (its download overview): True, False, or None without an answer."""
        return await self._ask('rest', wait, do='downloads')

    async def rest_downloads(self, ask_id, busy):
        """The frontend's answer: whether Steam downloads (null when Steam did not say)."""
        return self._answered(ask_id, None if busy is None else bool(busy))

    async def _poweroff_if_due(self):
        hours = self.settings['rest_poweroff_hours']
        rested = time.time() - self.rest.since
        if not restpower.poweroff_due(hours, rested, bool(self.rest.frozen), ''):
            return False
        busy = await self._poweroff_busy()
        if busy:
            if self.state.get('poweroff_wait') != busy:
                self.state['poweroff_wait'] = busy
                decky.logger.info(f'power-off after {hours} h of rest: waits ({busy})')
            return False
        self.state.pop('poweroff_wait', None)
        self._save_state()
        decky.logger.info(f'power-off after {int(rested // 60)} min of rest')
        await self.rest.end('poweroff')              # the sound, the power values given back before the console goes
        return not await self._power_call('poweroff')

    async def _power_call(self, what):
        """« systemctl poweroff » or « systemctl suspend »: '' when systemd took it, else why it was refused (a program
        holding a « shutdown » or « sleep » lock of logind, for one). A refusal is logged and told to the player — the
        console stays on, it never looks as if it went off."""
        try:
            done = await asyncio.to_thread(subprocess.run, ['/usr/bin/systemctl', what], timeout=30, capture_output=True, text=True)
            code, err = getattr(done, 'returncode', 0), str(getattr(done, 'stderr', '') or '')
        except (OSError, subprocess.SubprocessError) as exc:
            code, err = -1, str(exc)
        if code == 0:
            return ''
        why = err.strip()[:200] or f'exit {code}'
        decky.logger.warning(f'{what} refused: {why}')
        held = re.search(r'inhibited by "([^"]{1,60})"', err)
        await self._emit('power-refused', what='sleep' if what == 'suspend' else 'poweroff', by=held.group(1) if held else '',
                         at=int(time.time()))
        return why

    async def get_power(self):
        """« Empêcher la mise en veille »: whether ConsoleDeck's file is there, and what systemd-logind answers now."""
        return {'ok': True, 'no_suspend': self.settings['no_suspend'], 'file': await asyncio.to_thread(nosleep.present),
                'path': str(nosleep.CONF), 'error': self.nosleep.get('error', ''), 'can_suspend': await asyncio.to_thread(nosleep.can_suspend),
                'wol': await asyncio.to_thread(self.wol.get), 'poweroff_wait': self.state.get('poweroff_wait', '')}

    # ----: the launch curtain, the compact toast ----------------------------------------------------------------

    def _curtain_b_stop(self):
        watch, self.curtain_b = getattr(self, 'curtain_b', None), None
        if watch is not None:
            watch.stop()

    async def curtain_open(self, spec):
        """The frontend saw a game start (or « Essayer » in the editor): what the curtain shows; the address of its page.
        B on a controller is watched until it closes (a launcher may hold the controller, and Steam hears nothing)."""
        spec = dict(spec) if isinstance(spec, dict) else {}
        if not spec.get('preview'):
            # the backend decides with its own settings, never a copy the frontend may hold from before a save
            if not self.settings['curtain_enabled']:
                return {'ok': False, 'error': 'off'}
            appid = overlay.clean_curtain(spec)['appid']
            if appid in self.settings['curtain_skip']:
                return {'ok': False, 'error': 'skipped'}
            spec['place'] = self.settings['curtain_place_games'].get(str(appid), self.settings['curtain_place'])
        self._curtain_b_stop()
        round_ = self.curtain.open(spec)
        try:
            base = await self.overlay.start()
        except OSError as exc:
            self.curtain.clear(round_)
            return {'ok': False, 'error': str(exc)}
        loop = asyncio.get_event_loop()
        pressed = lambda: loop.call_soon_threadsafe(lambda: loop.create_task(self._curtain_button(round_)))  # noqa: E731
        self.curtain_b = overlay.ButtonWatch(pressed, activity.open_controllers, limit=self.settings['curtain_max_seconds'] + 10)
        self.curtain_b.start()
        return {'ok': True, 'url': base + 'curtain', 'round': round_}

    async def curtain_ready(self):
        """While the curtain is on: the address of its page, kept by the frontend so that its view is made at once when
        Steam says a game starts (the backend's answer comes after)."""
        if not self.settings['curtain_enabled']:
            return {'ok': False, 'error': 'off'}
        try:
            base = await self.overlay.start()
        except OSError as exc:
            return {'ok': False, 'error': str(exc)}
        return {'ok': True, 'url': base + 'curtain'}

    async def _curtain_button(self, round_):
        if self.curtain.shown and self.curtain.round == round_:
            await self._emit('curtain', button=True, round=round_)

    async def curtain_status(self, text):
        """The line under the logo (« Lancement… », then the launcher GameDeck names)."""
        self.curtain.status(text)
        return {'ok': True}

    async def curtain_close(self, reason='closed', round_=0):
        """The page fades out at its next look (250 ms); what it shows is forgotten a moment later. `round_`: the curtain
        meant (a late close of an older one leaves the newer alone)."""
        if round_ and int(round_) != self.curtain.round:
            return {'ok': True, 'stale': True}
        self._curtain_b_stop()
        round_ = self.curtain.round
        if self.curtain.close(str(reason or 'closed')[:20]):
            asyncio.get_event_loop().call_later(2, self.curtain.clear, round_)
        return {'ok': True}

    async def toast_url(self):
        """The address of the compact toast's page (the page reads its words from its own query)."""
        try:
            base = await self.overlay.start()
        except OSError as exc:
            return {'ok': False, 'error': str(exc)}
        return {'ok': True, 'url': base + 'toast'}

    # ----: health, storage, connection, speakers ---------------------------------------------------------------

    async def get_health(self):
        snap = await asyncio.to_thread(health.snapshot, self.home)
        return {'ok': True, **snap, 'system': self.system, 'kernel': os.uname().release,
                'limit': self.settings['health_temp_limit'], 'loader_trend': health.swap_trend(self.state.get('decky_swap'))}

    async def _follow_swap(self, now=None):
        """A reading of the plugins' swap every half hour, kept a day in the state (health.swap_follow); the log says the
        trend every six hours."""
        now = time.time() if now is None else now
        mem = await asyncio.to_thread(health.loader_memory)
        rows = health.swap_follow(self.state.get('decky_swap'), mem, now)
        if rows != self.state.get('decky_swap'):
            self.state['decky_swap'] = rows
            self._save_state()
            trend = health.swap_trend(rows)
            if trend and now - getattr(self, 'swap_logged', 0) >= 6 * 3600:
                self.swap_logged = now
                decky.logger.info(f"plugins' swap: {trend['swap'] // 1048576} MB, {trend['grew'] // 1048576:+d} MB and "
                                  f"{trend['swapins']} pages read back in {trend['hours']} h")
        return rows

    async def _health_check(self, now=None):
        """One look at the disks and temperatures; what was said is written to health.json before it is told."""
        if not self.settings['health_alerts']:
            return []
        snap = await asyncio.to_thread(health.snapshot, self.home)
        said, sent = health.alerts(snap, self.settings['health_temp_limit'], self.health_sent, time.time() if now is None else now)
        if sent != self.health_sent:
            self.health_sent = sent
            try:
                _write_json(self.health_path, sent)
            except OSError as exc:
                decky.logger.warning(f'health: {exc}')
        if said:
            await self._emit('health', alerts=said)
        return said

    async def _health_loop(self):
        await asyncio.sleep(120)
        while True:
            try:
                await self._follow_swap()
                await self._health_check()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001
                decky.logger.warning(f'health: {exc}')
            await asyncio.sleep(300)

    async def get_storage(self):
        """The disks and the biggest games; `saves`: whether the console has its tool of the saves, and `keeper`, its last copy —
        known at once, so that the page draws its tiles with the disks (Ludusavi's own list takes seconds: saves_overview)."""
        read, tool = await asyncio.to_thread(lambda: (storage.snapshot(self.home), freeroom.ludusavi_installed(self.account)))
        return {'ok': True, **read, 'saves': tool, 'keeper': self._keeper()}

    def _keeper(self):
        """The last copy of the saves, for the page Stockage, and whether one runs."""
        if not hasattr(self, 'saves'):
            return {}                 # asked before the start is over
        running = self.saves.running or (self.saves_task is not None and not self.saves_task.done())
        return {**{k: v for k, v in self.saves.record.items() if k != 'sig'}, 'running': running}

    # ----: the upkeep of the system (upkeep.py) -------------------------------------------------------------

    async def _upkeep_busy(self, deep=False):
        """Why the disk's upkeep must not run now ('' when nothing): a game, the package manager, a download or an install,
        an update, a stop asked from the page; `deep`: Steam's downloads too (asked to the frontend)."""
        if self.disk_upkeep.stop_why:
            return self.disk_upkeep.stop_why
        if await asyncio.to_thread(activity.game_running):
            return 'game'
        if await asyncio.to_thread(activity.package_lock) == 'package-manager':
            return 'package-manager'
        if await asyncio.to_thread(activity.transfer_running) or await asyncio.to_thread(activity.torrent_writing):
            return 'transfer'
        if (await asyncio.to_thread(updates.unit_state))['active'] in ('active', 'activating') or self._vpn_job_open():
            return 'update'
        if deep and await self._steam_downloading() is True:
            return 'steam-download'
        return ''

    def _upkeep_saved(self, record):
        self.state['upkeep_disk'] = record
        self._save_state()

    async def _upkeep_apply(self):
        """snapper's limits and Limine's delay as set: each does nothing when it is so already. The values of before are
        kept in the state file ('upkeep_kept'), the files of before copied once into /var/lib/consoledeck."""
        # the threads fill a copy: the state may be written meanwhile by the event loop (json.dumps walks it as it is)
        kept = dict(self.state.get('upkeep_kept') or {})
        snap = await asyncio.to_thread(upkeep.snapper_apply, self.settings['snapshot_limit'], kept)
        boot = await asyncio.to_thread(upkeep.limine_apply, self.settings['boot_menu_seconds'], kept)
        self.state['upkeep_kept'] = kept
        self.upkeep_applied = {'snapper': snap, 'limine': boot}
        for name, r in self.upkeep_applied.items():
            if r.get('changed') or not r.get('ok'):
                decky.logger.info(f"upkeep {name}: {'changed' if r.get('ok') else 'refused: ' + r.get('error', '')}")
        self._save_state()

    async def _upkeep_tick(self, now, at_rest):
        """Each minute without a game: the settings put in place if they changed; at rest, snapper's own cleanup once an
        hour when more snapshots are kept than its limits, then the disk's upkeep when a disk runs short. True when an
        upkeep started."""
        if self.upkeep_dirty:
            self.upkeep_dirty = False
            await self._upkeep_apply()
        if not at_rest:
            return False
        if self.settings['snapshot_limit'] and now - self.snapper_cleaned >= upkeep.CLEANUP_GAP:
            self.snapper_cleaned = now
            st = await asyncio.to_thread(upkeep.snapper_state)
            if upkeep.cleanup_due(st):
                r = await asyncio.to_thread(upkeep.snapper_cleanup)
                decky.logger.info(f"snapper cleanup at rest: {'done' if r['ok'] else r['error']}")
        disks = upkeep.due(await asyncio.to_thread(storage.btrfs), self.disk_upkeep.last, now, self.settings['disk_upkeep'])
        if disks and not await self._upkeep_busy(True):
            return self.disk_upkeep.start('auto', [d['path'] for d in disks], goal=upkeep.GOAL)
        return False

    async def get_upkeep(self):
        """The pages Stockage and Mises à jour: each Btrfs disk, the upkeep going on and the last one, snapper, Limine."""
        btrfs = await asyncio.to_thread(storage.btrfs)
        return {'ok': True, 'btrfs': btrfs, 'disk': self.disk_upkeep.status(), 'auto': self.settings['disk_upkeep'],
                'due': [d['path'] for d in upkeep.due(btrfs, self.disk_upkeep.last, time.time(), True)],
                'snapper': await asyncio.to_thread(upkeep.snapper_state), 'limine': await asyncio.to_thread(upkeep.limine_state),
                'applied': self.upkeep_applied, 'kept': self.state.get('upkeep_kept', {})}

    async def upkeep_now(self):
        """« Entretenir le disque maintenant »: every step (5 to 30 %), on each Btrfs disk; refused during a game, a
        download, an install."""
        if self.disk_upkeep.running:
            return {'ok': False, 'error': tr('L’entretien du disque est déjà en cours.', 'The disk upkeep is already running.')}
        why = await self._upkeep_busy(True)
        if why:
            return {'ok': False, 'busy': why, 'error': tr('La console est occupée : l’entretien attendra.', 'The console is busy: the upkeep will wait.')}
        if not await asyncio.to_thread(storage.btrfs):
            return {'ok': False, 'error': tr('Aucun disque Btrfs à entretenir.', 'No Btrfs disk to look after.')}
        self.disk_upkeep.start('manual')
        return {'ok': True}

    async def upkeep_stop(self):
        """Stops the upkeep going on (what was moved stays moved)."""
        if self.disk_upkeep.running:
            self.disk_upkeep.stop_why = 'asked'
        return {'ok': True}

    # ----: the copies of the games' saves (savekeep.py) -----------------------------------------------------

    def _saves_saved(self, record):
        self.state['saves'] = record
        self._save_state()

    async def _saves_tick(self):
        """Each minute without a game: a copy of the saves when one is due (the first at rest, after an installation, once
        a day at rest), never while something is installed or downloaded."""
        if not hasattr(self, 'saves') or self.saves.running or (self.saves_task is not None and not self.saves_task.done()):
            return
        quiet = not await asyncio.to_thread(activity.transfer_running) and \
            (await asyncio.to_thread(updates.unit_state))['active'] not in ('active', 'activating')
        why = await asyncio.to_thread(self.saves.why, self.rest.resting, quiet)
        if why:
            self.saves_task = asyncio.ensure_future(self._copy_saves(why))

    async def _copy_saves(self, why):
        first = not (self.saves.record or {}).get('first')
        try:
            record = await asyncio.to_thread(self.saves.run, why)
        except Exception as exc:  # noqa: BLE001 — a copy that broke is said, the loop goes on
            decky.logger.warning(f'saves copy: {exc}')
            record = {**self.saves.record, 'at': int(time.time()), 'why': why, 'result': 'failed', 'error': str(exc)[-300:]}
            self.saves.record = record
        if record is None:                      # a game started before anything was written: due again after it
            await self._emit('saves', result='stopped', level='')
            return None
        self._saves_saved(record)              # here, in the event loop: the state is never written from the copy's thread
        said = savekeep.tell(record, first=first)
        # always told: the page Stockage reads its line again; the queue speaks only when `level` is given
        await self._emit('saves', **(said or {'result': record.get('result', ''), 'level': ''}))
        return record

    async def saves_now(self):
        """« Copier les parties maintenant » (the page Stockage): refused during a game or while a copy runs."""
        if self.saves.running or (self.saves_task is not None and not self.saves_task.done()):
            return {'ok': False, 'busy': 'saves', 'error': tr('Une copie des parties est déjà en cours.', 'A copy of the saves is already running.')}
        if await asyncio.to_thread(activity.game_running):
            return {'ok': False, 'busy': 'game', 'error': tr('Un jeu est lancé : la copie attendra sa fin.', 'A game is running: the copy waits until it ends.')}
        if not await asyncio.to_thread(freeroom.ludusavi_installed, self.account):
            return {'ok': False, 'error': tr('Ludusavi n’est pas installé.', 'Ludusavi is not installed.')}
        await asyncio.to_thread(self.saves.look)
        self.saves_task = asyncio.ensure_future(self._copy_saves('manual'))   # its end comes as the event 'saves'
        return {'ok': True, 'started': True}

    # ----: Decky Ludusavi's own toasts, quiet while ConsoleDeck copies the saves (ludusaviquiet.py) ---------

    async def ludusavi_quiet_plan(self, current=None):
        """What the frontend sets in Decky Ludusavi (`auto_backup_toast_enabled`), from what it holds now."""
        managing = await asyncio.to_thread(freeroom.ludusavi_installed, self.account)
        return {'ok': True, 'managing': managing, **ludusaviquiet.plan(managing, current, self.state.get('ludusavi_toasts'))}

    async def ludusavi_quiet_done(self, before=None, now=None):
        """Decky Ludusavi took `now` (it had `before`): ConsoleDeck's copy of the value of before, kept or forgotten."""
        managing = await asyncio.to_thread(freeroom.ludusavi_installed, self.account)
        record = ludusaviquiet.commit(self.state.get('ludusavi_toasts'), managing, before, now)
        if record:
            self.state['ludusavi_toasts'] = record
        else:
            self.state.pop('ludusavi_toasts', None)
        self._save_state()
        decky.logger.info(f'Decky Ludusavi toasts: {before} -> {now} ({"kept" if record else "given back"})')
        return {'ok': True, 'record': record}

    # ----: « Faire de la place » -------------------------------------------------------------------------------------
    # The list only; the uninstall is Steam's wizard or GameDeck's own, started by the frontend. Nothing is deleted here.

    async def gamedeck_sizes(self, rows=None):
        """The room each GameDeck game takes (its folder, measured as « Faire de la place » does), for the
        biggest games of the page Stockage: GameDeck's library gives no size. Only folders of the console's user or of a
        mounted disk are measured; nothing is written."""
        rows = rows if isinstance(rows, list) else []
        places = tuple(p for p in (os.path.realpath(self.home) if self.home else '', '/run/media', '/mnt', '/media') if p and p != '/')

        def sizes():
            out = {}
            for row in rows[:100]:
                if not isinstance(row, dict) or not row.get('id') or not isinstance(row.get('dir'), str):
                    continue
                folder = os.path.realpath(row['dir'])
                if any(folder.startswith(p + '/') for p in places):
                    out[str(row['id'])[:200]] = freeroom.measure(folder)
            return out
        return {'ok': True, 'sizes': await asyncio.to_thread(sizes)}

    async def space_list(self, months=None, gamedeck=None):
        months = int(months) if str(months or '').isdigit() and int(months) in freeroom.MONTHS else self.settings['space_months']
        rows = gamedeck if isinstance(gamedeck, list) else []
        out = await asyncio.to_thread(freeroom.listing, self.home, months, rows[:500])
        for g in out['games']:
            g['save'] = self.space_saves.get(g['key'])
            self.space_rows[g['key']] = {k: g.get(k) for k in ('id', 'ids', 'prefix', 'appid')}
        return {'ok': True, **out, 'ludusavi': await asyncio.to_thread(freeroom.ludusavi_installed, self.account)}

    async def saves_overview(self, wanted=None):
        """The games Ludusavi keeps a copy of, and when the newest was made, for the page Stockage
        and its uninstall question. `installed`: False without Ludusavi's Flatpak (then nothing is known).
       `wanted` ([{key, name, appid, steam}], the games of the page) gives `known` ({key:
        Ludusavi's title, '' when it does not know the game}, one call of its batch API), and `keeper`, the last copy."""
        games = await asyncio.to_thread(freeroom.ludusavi_backups, self.account)
        known = await asyncio.to_thread(savekeep.known_titles, self.account, wanted) if games is not None and isinstance(wanted, list) else None
        return {'ok': True, 'installed': games is not None, 'games': games or {}, 'known': known, 'keeper': self._keeper()}

    async def saves_evidence(self, wanted=None):
        """For the games of the page Stockage without a copy, what is really there —
        the files Ludusavi's preview would copy (nothing written), the saves of an emulated Steam client in the game's
        prefixes (« GSE Saves », Goldberg, OnlineFix, EMPRESS) — so that « pas encore de partie » is said only when nothing
        is found. A second call after saves_overview: the preview takes a while and the dated lines need not wait. Never
        during a game (`later`)."""
        if not isinstance(wanted, list):
            return {'ok': False, 'error': 'wanted'}
        if await asyncio.to_thread(activity.game_running):
            return {'ok': True, 'later': True, 'evidence': None}
        games = await asyncio.to_thread(freeroom.ludusavi_backups, self.account)
        if games is None:
            return {'ok': True, 'evidence': None}
        known = await asyncio.to_thread(savekeep.known_titles, self.account, wanted)
        if known is None:
            return {'ok': True, 'evidence': None}
        names = {str(g.get('key')): g.get('name') for g in wanted if isinstance(g, dict)}
        evidence = await asyncio.to_thread(savekeep.save_evidence, self.account, self.home, wanted, known,
                                           lambda key, title: savekeep.has_copy(games, names.get(key), title))
        return {'ok': True, 'evidence': evidence}

    async def steam_refresh_ask(self, why='', heap_mb=0, updates=0):
        """The frontend found Steam's heap too high, or many plugins updated: may Steam be restarted now? Only at
        rest (steamrefresh.decide); a yes is kept in the state and in ConsoleDeck's history before the frontend restarts."""
        (at_rest, busy), _unit, held = await self._rest_reads()
        copying = self.saves.running or (self.saves_task is not None and not self.saves_task.done())
        last = (self.state.get('steam_refreshed') or {}).get('at') if isinstance(self.state.get('steam_refreshed'), dict) else 0
        client = await asyncio.to_thread(steamrefresh.client_versions, self.home)
        restart, reason = steamrefresh.decide(self.settings, at_rest, busy, copying, last,
                                              held=held,
                                              client_pending=bool(client.get('pending')))
        if not restart:
            if reason == 'client-update' and self.state.get('steam_refresh_wait') != client['pending']:
                self.state['steam_refresh_wait'] = client['pending']
                decky.logger.info(f"Steam not restarted at rest: its client {client['pending']} waits to be applied")
            return {'ok': True, 'now': False, 'reason': reason}
        rec = steamrefresh.record(why, heap_mb, updates)
        self.state['steam_refreshed'] = rec
        self._save_state()
        self.notices = notices.add(self.notices, steamrefresh.history_entry(rec))
        try:
            _write_json(self.notices_path, self.notices)
        except OSError:
            pass
        decky.logger.info(f"Steam restarted at rest: {rec['why']}, {rec['heap_mb']} MB, {rec['updates']} plugin updates")
        return {'ok': True, 'now': True}

    async def steam_client(self):
        """The version of Steam's client that runs, the one downloaded and waiting ('' when none), and the last check made
        after a change of version (steamProbe.ts): {'installed', 'pending', 'probed': {'version', 'result'} | None}."""
        client = await asyncio.to_thread(steamrefresh.client_versions, self.home)
        probed = self.state.get('steam_probe') if isinstance(self.state.get('steam_probe'), dict) else None
        alert = self.state.get('steam_alert') if isinstance(self.state.get('steam_alert'), dict) else None
        return {'ok': True, **client, 'probed': probed, 'alert': bool(alert)}

    async def steam_probe_done(self, version='', result=None):
        """The frontend checked Steam's insides and the theme on `version` of the client. The first check only remembers
        (and is the base the theme's class names are compared with); after a change of version, what was found is said:
        one line of the history when everything answers, an alert the frontend shows (`alert`, the line to say: a
        notification and its line in the history) when something is missing — kept in the state (`steam_alert`, a line of
        the Updates page) until a later check finds everything again. A check of the same version is made again while an
        alert stands (a plugin may have been updated since)."""
        version = str(version or '')[:20]
        if not version.isdigit():
            return {'ok': False}
        found = steamrefresh.probe_result(result)
        before = self.state.get('steam_probe') if isinstance(self.state.get('steam_probe'), dict) else None
        base = self.state.get('steam_probe_base') if isinstance(self.state.get('steam_probe_base'), dict) else None
        if not base:
            # the base is the oldest check with the theme: the last one kept (a console checked before the base existed),
            # else this one
            seed = before if before and ((before.get('result') or {}).get('nova') or {}).get('sheets') else \
                {'version': version, 'result': found} if (found.get('nova') or {}).get('sheets') else None
            if seed:
                base = self.state['steam_probe_base'] = {'version': seed.get('version'), 'result': seed.get('result')}
        standing = self.state.get('steam_alert') if isinstance(self.state.get('steam_alert'), dict) else None
        changed = bool(before and before.get('version') and before.get('version') != version)
        said, alert = False, None
        if changed or standing:
            # against the check of the former version (a check made again on the same version keeps that reference)
            ref = (standing or {}).get('before') if standing and not changed else (before or {}).get('result')
            problems = steamrefresh.probe_problems(found, ref, (base or {}).get('result'))
            if problems:
                entry = steamrefresh.probe_entry(found, ref, base=(base or {}).get('result'))
                fresh = changed or [list(x) for x in problems] != (standing or {}).get('problems')
                self.state['steam_alert'] = {'version': version, 'problems': [list(x) for x in problems], 'at': int(time.time()),
                                             'title': entry['title'], 'body': entry['body'], 'before': ref}
                alert = entry if fresh else None
            else:
                entry = steamrefresh.probe_entry(found, ref, base=(base or {}).get('result'))
                self.notices = notices.add(self.notices, entry)
                try:
                    _write_json(self.notices_path, self.notices)
                except OSError:
                    pass
                self.state.pop('steam_alert', None)
            said = True
            decky.logger.info(f"Steam's client checked ({(before or {}).get('version')} -> {version}): "
                              + ('everything answers' if not problems else f'to look at: {problems}'))
        self.state['steam_probe'] = {'version': version, 'result': found, 'at': int(time.time())}
        self.state.pop('steam_refresh_wait', None)
        self._save_state()
        return {'ok': True, 'said': said, 'alert': alert}

    async def steam_refresh_state(self, why='', heap_mb=0, updates=0, held=''):
        """What the frontend's watch of Steam's memory finds (steamRefresh.ts): a restart due (`why`: 'heap' or
        'updates') and what holds it ('tray', 'client-update', a reason of the rest…), or nothing due (`why` ''). Kept in
        the state for the Updates page, which says a restart due that waits; never a restart from here."""
        why = 'heap' if why == 'heap' else 'updates' if why == 'updates' else ''
        if not why:
            if self.state.pop('steam_refresh_due', None) is not None:
                self._save_state()
            return {'ok': True}
        rec = steamrefresh.record(why, heap_mb, updates)
        was = self.state.get('steam_refresh_due') if isinstance(self.state.get('steam_refresh_due'), dict) else {}
        held = str(held or '')[:40]
        now = {'why': rec['why'], 'heap_mb': rec['heap_mb'], 'updates': rec['updates'], 'held': held,
               'since': int(was.get('since') or rec['at']) if was.get('why') == rec['why'] else rec['at']}
        if now != was:
            if (was.get('held'), was.get('why')) != (held, rec['why']):
                decky.logger.info(f"Steam's restart due ({rec['why']}, {rec['heap_mb']} MB, {rec['updates']} plugin updates)"
                                  + (f' waits: {held}' if held else ''))
            self.state['steam_refresh_due'] = now
            self._save_state()
        return {'ok': True, 'since': now['since']}

    async def steam_restart_asked(self, tray=0):
        """The player chose « Redémarrer Steam maintenant » on the Updates page and answered its question (the frontend
        read Steam's tray first and said how many notifications it holds: `tray`). Refused while Steam's own update is held
        (steam.cfg). Kept in the log and the state; the frontend restarts Steam."""
        if await asyncio.to_thread(steamrefresh.steam_held, self.home):
            return {'ok': False, 'held': True, 'error': held_reboot_words()}
        client = await asyncio.to_thread(steamrefresh.client_versions, self.home)
        try:
            tray = max(0, min(int(tray), 1000))
        except (TypeError, ValueError):
            tray = -1
        self.state['steam_restart_asked'] = {'at': int(time.time()), 'pending': client.get('pending') or '', 'tray': tray}
        self._save_state()
        decky.logger.info(f"Steam restarted by the player (client waiting: {client.get('pending') or 'none'}, "
                          f"tray: {tray if tray >= 0 else 'unknown'})")
        return {'ok': True, **client}

    async def page_look(self, colours=None):
        """The colours of the pages outside Steam — the web remote, the rest's time — from the console's look
        (src/lookSync.ts pageColours): kept (the state file: right from the next start), refused whole when one is not a
        colour (page_look.py), told to the remote's server."""
        got = page_look.clean(colours)
        if not got:
            return {'ok': False}
        if got != getattr(self, 'state', {}).get('page_look'):
            self.state['page_look'] = got
            self._save_state()
            await self._remote_config()
        return {'ok': True}

    async def screensaver_settings(self, language='', h24=True, colours=None):
        """The console's screensaver on Steam's language and 12/24-hour clock, and in the console's colours
        (uioverrides.write_screensaver_settings)."""
        owner = self._sound_owner()
        try:
            done = await asyncio.to_thread(uioverrides.write_screensaver_settings, self.home, owner[0] if owner else None,
                                           language, bool(h24), owner[1] if owner else None, colours)
        except OSError as exc:
            decky.logger.warning(f'screensaver settings: {exc}')
            return {'ok': False}
        if done == 'written':
            decky.logger.info('screensaver settings written (language, clock, colours)')
        return {'ok': True, 'done': done}

    async def saves_copies(self):
        """The page « Restaurer une sauvegarde » — each game Ludusavi keeps a copy of,
        with its dated copies, the newest first. `installed`: False without Ludusavi."""
        listed = await asyncio.to_thread(savekeep.copies, self.account)
        return {'ok': True, 'installed': listed is not None, 'games': listed or []}

    async def saves_restore(self, game='', copy_id='', kept=False):
        """One dated copy of one game put back in place by Ludusavi (after the page's question, focus on « Garder »).
        Never during a game nor while the copy of the saves runs; only a game and a copy Ludusavi lists now. The saves in
        place are kept first (savekeep.keep_before_restore), listed on the same page; `kept`: one of those put back."""
        if await asyncio.to_thread(activity.game_running):
            return {'ok': False, 'error': 'playing'}
        if self.saves.running or (self.saves_task is not None and not self.saves_task.done()):
            return {'ok': False, 'error': 'copying'}
        listed = await asyncio.to_thread(savekeep.copies, self.account)
        if listed is None:
            return {'ok': False, 'error': 'missing'}
        return await asyncio.to_thread(savekeep.restore, self.account, str(game or ''), str(copy_id or ''), listed, kept=kept is True)

    async def space_save(self, key, name=''):
        """What is known of one game's saves: the Steam Cloud (a Steam game), Ludusavi's preview. Never during a game."""
        key = str(key or '')
        kind, _, ident = key.partition(':')
        if kind not in ('steam', 'gamedeck') or not ident:
            return {'ok': False, 'error': 'key'}
        name = ''.join(ch for ch in str(name or '') if ch.isprintable()).strip()[:120]
        appid = int(ident) if kind == 'steam' and ident.isdigit() else 0
        cloud = await asyncio.to_thread(freeroom.steam_cloud, self.home, appid) if appid else {'state': 'unknown', 'files': 0}
        if await asyncio.to_thread(activity.game_running):
            ludusavi = {'state': 'later', 'name': ''}
        else:
            ludusavi = await asyncio.to_thread(freeroom.ludusavi_state, self.account, name, appid)
        save = {'cloud': cloud, 'ludusavi': ludusavi}
        # (one voice with the page Stockage): what Ludusavi does not see — the saves an emulated Steam
        # client keeps in the game's prefixes (« GSE Saves/3626785983/remote/… ») — so that « aucune sauvegarde » is not said
        # of a game that has some
        if ludusavi['state'] in ('none', 'unknown', 'missing', 'ignored'):
            row = {'appid': appid, 'steam': True} if appid else {**(self.space_rows.get(key) or {}), 'steam': False}
            save['loose'] = await asyncio.to_thread(lambda: savekeep.loose_files(savekeep.prefixes_of(self.home, row)))
        if ludusavi['state'] != 'later':
            self.space_saves[key] = save
        return {'ok': True, 'key': key, 'save': save}

    # ----: the caches of games gone, the shortcuts whose program is gone -----------------------

    def _shortcut_ids(self):
        """Steam's shortcut ids, read from shortcuts.vdf; None when no file could be read (no shortcut cache is listed)."""
        files = tidy.shortcut_files(self.home)
        if not files:
            return None
        return [r['appid'] for r in tidy.read_shortcuts(self.home)]

    async def shader_caches(self):
        """Steam's shader caches of games no longer installed (shaders.py). Read only."""
        ids = await asyncio.to_thread(self._shortcut_ids)
        return {'ok': True, **await asyncio.to_thread(shaders.listing, self.home, ids)}

    async def shader_caches_clear(self, appids=None):
        """Removes the caches asked, each one checked absent again first. Never during a game."""
        if await asyncio.to_thread(activity.game_running):
            return {'ok': False, 'error': tr('Un jeu est lancé : réessayer ensuite.', 'A game is running: try again after it.')}
        ids = await asyncio.to_thread(self._shortcut_ids)
        done = await asyncio.to_thread(shaders.remove, self.home, appids if isinstance(appids, list) else [], ids)
        decky.logger.info(f"shader caches of games gone: {len(done['removed'])} removed, {done['freed']} bytes")
        return {'ok': True, **done}

    async def steam_logs(self):
        """What Steam's own logs take on the disk (steamlogs.py: the interface's log, the old copies). Read only."""
        found = await asyncio.to_thread(steamlogs.listing, self.home)
        return {'ok': True, **{k: v for k, v in found.items() if k != 'files'}}

    async def steam_logs_clear(self):
        """Empties Steam's logs, after the player's answer to the page's question: never by itself, never during a game."""
        if await asyncio.to_thread(activity.game_running):
            return {'ok': False, 'error': tr('Un jeu est lancé : réessayer ensuite.', 'A game is running: try again after it.')}
        done = await asyncio.to_thread(steamlogs.clear, self.home)
        decky.logger.info(f"Steam's logs emptied by the player: {len(done['done'])} files, {done['freed']} bytes"
                          + (f", {len(done['failed'])} refused" if done['failed'] else ''))
        return {'ok': not done['failed'] or bool(done['done']), 'freed': done['freed'], 'failed': len(done['failed'])}

    async def shortcuts_missing(self):
        """The shortcuts (shortcuts.vdf, read only) whose program is an absolute path gone: [{appid, name}], how many
        shortcuts there are in all, and apart the ones on a removable disk not plugged in now (never offered for removal)."""
        rows = await asyncio.to_thread(tidy.read_shortcuts, self.home)
        gone, away = (set(x) for x in await asyncio.to_thread(tidy.sort_gone, rows))
        pick = lambda ids: [{'appid': r['appid'], 'name': r['name']} for r in rows if r['appid'] in ids]
        return {'ok': True, 'total': len(rows), 'missing': pick(gone), 'unplugged': pick(away)}

    async def library_review(self, hidden=None):
        """The shortcuts to HIDE (tidy.review: gone, named after a program not there,
        second copies, tools), leaving out the ids Steam already hides (`hidden`, from the frontend); how many in all."""
        rows = await asyncio.to_thread(tidy.read_shortcuts, self.home)
        ids = [int(x) for x in (hidden or []) if isinstance(x, (int, float)) or str(x).isdigit()][:5000]
        hide = await asyncio.to_thread(tidy.review, rows, os.path.exists, os.path.ismount, ids)
        _, away = await asyncio.to_thread(tidy.sort_gone, rows)
        taken = {h['appid'] for h in hide}     # one hidden for its name (« Outbound.exe ») is not « kept » too
        return {'ok': True, 'total': len(rows), 'hide': hide, 'unplugged': len([a for a in away if a not in taken])}

    LIBRARY_BEFORE = 'library-before.json'

    async def library_save(self, before):
        """Before the frontend hides anything or retires a collection: what it will do and the collections' content, kept
        as the way back (« library-before.json », the newest first, ten kept), with a dated copy of every shortcuts.vdf."""
        folder = Path(decky.DECKY_PLUGIN_SETTINGS_DIR) / 'backups'
        entry = {'at': int(time.time()), 'hidden': [], 'collections': []}
        for h in (before or {}).get('hidden') or []:
            try:
                entry['hidden'].append({'appid': int(h['appid']), 'name': str(h.get('name', ''))[:200], 'why': str(h.get('why', ''))[:20]})
            except (KeyError, TypeError, ValueError):
                continue
        for c in (before or {}).get('collections') or []:
            try:
                entry['collections'].append({'id': str(c['id'])[:80], 'name': str(c.get('name', ''))[:200],
                                             'apps': [int(a) for a in (c.get('apps') or [])][:5000]})
            except (KeyError, TypeError, ValueError):
                continue

        def write():
            folder.mkdir(parents=True, exist_ok=True)
            if folder.is_symlink():
                raise OSError(f'{folder.name} is a link')
            path = folder / self.LIBRARY_BEFORE
            try:
                kept = json.loads(path.read_text(encoding='utf-8'))
                kept = kept if isinstance(kept, list) else []
            except (OSError, ValueError):
                kept = []
            _write_json(path, [entry, *kept][:10])
            return tidy.backup(self.home, folder)
        try:
            copies = await asyncio.to_thread(write)
        except OSError as exc:
            return {'ok': False, 'error': str(exc)}
        return {'ok': True, 'copies': len(copies)}

    async def library_last(self):
        """The last apps hidden by « Contrôle de la bibliothèque », for « Rendre visibles »."""
        def read():
            try:
                kept = json.loads((Path(decky.DECKY_PLUGIN_SETTINGS_DIR) / 'backups' / self.LIBRARY_BEFORE).read_text(encoding='utf-8'))
            except (OSError, ValueError):
                return None
            return kept[0] if isinstance(kept, list) and kept and isinstance(kept[0], dict) else None
        last = await asyncio.to_thread(read)
        return {'ok': True, 'last': last}

    async def library_shown(self, at):
        """« Rendre visibles » done: the entry of `at` keeps its list but says it was undone."""
        path = Path(decky.DECKY_PLUGIN_SETTINGS_DIR) / 'backups' / self.LIBRARY_BEFORE

        def mark():
            try:
                kept = json.loads(path.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                return False
            for e in kept if isinstance(kept, list) else []:
                if isinstance(e, dict) and e.get('at') == at:
                    e['shown_again'] = int(time.time())
            _write_json(path, kept)
            return True
        return {'ok': await asyncio.to_thread(mark)}

    async def shortcuts_backup(self):
        """A dated copy of every shortcuts.vdf, before the frontend removes anything through Steam."""
        try:
            written = await asyncio.to_thread(tidy.backup, self.home, Path(decky.DECKY_PLUGIN_SETTINGS_DIR) / 'backups')
        except OSError as exc:
            return {'ok': False, 'error': str(exc)}
        return {'ok': bool(written), 'files': written, 'error': '' if written else 'no shortcuts.vdf'}

    async def net_test(self, with_download=False):
        if self.testing_net:
            return {'ok': False, 'error': tr('Un test est déjà en cours.', 'A test is already running.')}
        self.testing_net = True
        try:
            return {'ok': True, **await asyncio.to_thread(nettest.run, bool(with_download))}
        finally:
            self.testing_net = False

    async def speaker_start(self):
        return await self.speakers.start(self.settings['speaker_volume'])

    async def speaker_stop(self):
        return await self.speakers.stop()

    async def speaker_status(self):
        return {'ok': True, **self.speakers.status()}

    async def sound_overview(self):
        """The page « Son » — what the TV plays, the output in use, Audio Loader's choices. Read once."""
        return {'ok': True, **await asyncio.to_thread(sound.overview, self.audio, self.home)}

    async def video_encoder(self):
        """Affichage, « Enregistrement de parties »: whether the graphics chip compresses a video (system.py)."""
        return {'ok': True, 'hardware': await asyncio.to_thread(system.video_encoder)}

    async def audio_state(self):
        """ (the hub « Paramètres › Son »): the output's volume and mute, as the console's user hears them."""
        return await asyncio.to_thread(self.audio.state)

    async def audio_set(self, volume=None, mute=None):
        """The hub's volume when Steam's own audio is not there (a whole percentage, 0-100), and its « Sourdine ». Nothing
        else: the output itself is Steam's (SetDefaultDeviceOverride, in the frontend)."""
        ok = True
        if volume is not None:
            ok = await asyncio.to_thread(self.audio.set_volume, volume) and ok
        if mute is not None:
            ok = await asyncio.to_thread(self.audio.set_mute, bool(mute)) and ok
        return {'ok': ok, **await asyncio.to_thread(self.audio.state)}

    async def bluetooth_overview(self):
        """The adapter and the paired devices, read only (bluetooth.py: no address leaves it)."""
        return await asyncio.to_thread(bluetooth.overview)

    async def input_pads(self):
        """Which controllers the kernel sees as made by a program (bluetooth.pads: vendor and
        product numbers only), so that the hub never calls a virtual controller « USB »."""
        return await asyncio.to_thread(bluetooth.pads)

    async def _refresh_console_sounds(self):
        """The console's sound pack already in ~/homebrew/sounds but older than the one carried is brought up to
        date at the start (never installed nor selected here: the page « Son » does that on demand)."""
        try:
            if await asyncio.to_thread(soundpack.refresh, self.home, self._sound_owner()):
                decky.logger.info('console sound pack brought up to date')
        except Exception as e:  # noqa: BLE001  (a start never fails for the sounds)
            decky.logger.warning(f'console sound pack not refreshed: {e}')

    def _sound_owner(self):
        """(uid, gid) of the console's user, who owns ~/homebrew/sounds; None when unknown (the files stay root's)."""
        try:
            import pwd
            entry = pwd.getpwuid(int((self.account or {}).get('uid')))
            return entry.pw_uid, entry.pw_gid
        except (KeyError, TypeError, ValueError):
            return None

    # ---- -----------------------------------------------------------------------------------------

    async def _set_sunshine(self, on):
        """« Diffusion vers Moonlight »: on = Sunshine enabled and started (it starts
        with the console), off = disabled and stopped. The setting then says what systemd says, whatever was asked."""
        r = await asyncio.to_thread(sunshine.apply, self.account, on)
        if not r.get('ok'):
            decky.logger.warning(f"sunshine: {'enable' if on else 'disable'} refused ({r.get('error', '')})")
        self._sunshine_setting(r)
        return r

    def _sunshine_setting(self, st):
        """`sunshine_enabled` follows the unit's real state (is-enabled); written only when it changed."""
        if not st.get('installed') or bool(st.get('enabled')) == self.settings.get('sunshine_enabled'):
            return
        self.settings = maintenance.clamp_settings({**self.settings, 'sunshine_enabled': bool(st.get('enabled'))})
        _write_json(self.settings_path, self.settings)

    async def _follow_sunshine(self):
        """At a start of the plugin: the setting follows what systemd says (nothing is started nor stopped here)."""
        st = await asyncio.to_thread(sunshine.status, self.account)
        self._sunshine_setting(st)
        return st

    async def _sunshine_encoder(self):
        """The encoder of Sunshine's current run ({'pid', 'probed', 'encoder'}, None when it does not run) and
        whether a screen is lit."""
        uid = (self.account or {}).get('uid')
        known = getattr(self, 'sunshine_known', None)
        state = await asyncio.to_thread(sunshine.encoder_state, self.home, uid, **({'known': known} if known else {}))
        self.sunshine_known = state if state and state.get('encoder') else None
        lit = await asyncio.to_thread(sunshine.display_lit)
        return state, lit

    async def _sunshine_loop(self):
        """Sunshine started before the screen was lit (a cold start) has no encoder; once a screen
        is lit and nobody streams, its user unit is started again — once per run, RESTARTS_MAX times per start of the plugin.
        Every 20 s for the first ten minutes (a cold start), then every minute; files only, systemctl only to restart. Once
        the run has its encoder (or without Sunshine), every five minutes, and the log is not read again for the same run."""
        self.sunshine_tried, self.sunshine_restarts, said = set(), 0, None
        started = time.monotonic()
        await asyncio.sleep(20)
        while True:
            if not await asyncio.to_thread(sunshine.installed):
                await asyncio.sleep(300)
                continue
            try:
                state, lit = await self._sunshine_encoder()
                if state and state.get('probed') and not state.get('encoder'):
                    streaming = await asyncio.to_thread(sunshine.session_open)
                    if sunshine.should_restart(state, lit, streaming, self.sunshine_tried, self.sunshine_restarts):
                        self.sunshine_tried.add(state.get('pid'))
                        self.sunshine_restarts += 1
                        ok = await asyncio.to_thread(sunshine.restart, self.account)
                        decky.logger.info(f'sunshine: no encoder in its run, the screen is lit now: started again ({ok}; '
                                          f'{self.sunshine_restarts}/{sunshine.RESTARTS_MAX})')
                    elif said != (state.get('pid'), lit):
                        decky.logger.info(f"sunshine: no encoder in its run ({'screen lit' if lit else 'waiting for a lit screen'})")
                    said = (state.get('pid'), lit)
            except Exception as exc:  # noqa: BLE001 — never worth stopping the loop
                decky.logger.warning(f'sunshine: {exc}')
            await asyncio.sleep(300 if getattr(self, 'sunshine_known', None) else 20 if time.monotonic() - started < 600 else 60)

    async def sunshine_status(self):
        """« Diffusion vers Moonlight »: Sunshine's real state (enabled at the console's start, running, starting, failed)
        and the port of its page. Its switch shows `enabled`, read from systemd each time."""
        st = await self._follow_sunshine()
        out = {'ok': True, **st, 'enabled': bool(st['enabled']) if st.get('installed') else bool(self.settings.get('sunshine_enabled')),
               'port': sunshine.WEB_PORT, 'encoder': None, 'probed': False}
        if st.get('running'):
            # « Prête » only with an encoder found in Sunshine's current run (its log), never on systemd alone
            enc, lit = await self._sunshine_encoder()
            out.update({'probed': bool(enc and enc.get('probed')), 'encoder': (enc or {}).get('encoder'), 'lit': lit,
                        'retrying': getattr(self, 'sunshine_restarts', 0) < sunshine.RESTARTS_MAX})
            # where to type Moonlight's PIN, read now and said on screen only (never kept, never logged)
            address = await asyncio.to_thread(remote.lan_address)
            if address and not address.startswith('127.'):
                out['page'] = f'https://{address}:{sunshine.WEB_PORT}'
            out['streaming'] = await asyncio.to_thread(sunshine.session_open)
        return out

    async def game_volume_get(self, appid):
        """« Volume de ce jeu »: the game's volume now, and the one kept for it."""
        r = await asyncio.to_thread(gamevol.get, self.account, str(appid))
        return {**r, 'kept': self.settings['game_volumes'].get(str(appid))}

    async def game_volume_set(self, appid, value):
        """Sets the game's own volume now and keeps it for that game (100 % forgets it)."""
        key = str(appid)
        if not key.isdigit():
            return {'ok': False, 'error': 'bad-id'}
        # one step at a time per game, in the order they came: a slider held sends them without waiting
        locks = getattr(self, 'game_volume_locks', None)
        if locks is None:
            locks = self.game_volume_locks = {}
        async with locks.setdefault(key, asyncio.Lock()):
            return await self._game_volume_step(key, value)

    async def _game_volume_step(self, key, value):
        r = await asyncio.to_thread(gamevol.set_volume, self.account, key, value)
        kept = dict(self.settings['game_volumes'])
        if r.get('volume') == 100:
            kept.pop(key, None)
        elif 'volume' in r:
            kept[key] = r['volume']
        if kept != self.settings['game_volumes']:
            self.settings = maintenance.clamp_settings({**self.settings, 'game_volumes': kept})
            _write_json(self.settings_path, self.settings)
        return {**r, 'kept': self.settings['game_volumes'].get(key)}

    async def game_volume_apply(self, appid):
        """A game started: its kept volume put back once its sound appears (looked for every 10 s, two minutes at most)."""
        key = str(appid)
        value = self.settings['game_volumes'].get(key)
        if value is None:
            return {'ok': True, 'kept': None}
        for _ in range(12):
            r = await asyncio.to_thread(gamevol.set_volume, self.account, key, value)
            if r.get('ok'):
                return {**r, 'kept': value}
            await asyncio.sleep(10)
        return {'ok': False, 'kept': value, 'error': 'no-sound'}

    async def console_sounds_plan(self, link=False):
        """Plan B: what ConsoleDeck's own patch of Steam's sounds plays (planb.py); the link only when it is turned on."""
        want = bool(link) and bool(self.settings.get('console_sounds_own'))
        return await asyncio.to_thread(planb.sounds_plan, self.home, self._sound_owner(), want)

    async def nova_plan(self):
        """Plan B: BC250 Nova's style sheets as chosen, for ConsoleDeck to inject when CSS Loader no longer does."""
        return await asyncio.to_thread(planb.nova_plan, self.home)

    async def console_sounds_status(self):
        """The console's sound pack — absent, older or the same as the one carried, selected or not."""
        started = getattr(self, 'sounds_refresh', None)
        if started is not None:                    # the pack may be moving to its present name at this very start
            await asyncio.wait([started], timeout=20)
        return {'ok': True, **await asyncio.to_thread(soundpack.status, self.home)}

    async def console_sounds_install(self):
        """Puts the console's sound pack in ~/homebrew/sounds/BC250 Console (or brings it up to date) and selects it in Audio Loader."""
        r = await asyncio.to_thread(soundpack.install, self.home, self._sound_owner())
        decky.logger.info(f"console sound pack: {'in place' if r.get('ok') else 'failed: ' + str(r.get('error'))}")
        return r

    # ---- the VPN page -----------------------------------------------------------------------------------------------------
    # WireGuard and OpenVPN through NetworkManager, NetBird and Pangolin through their own command line (vpn.py). Only the
    # actions of vpn.ACTIONS are done; a profile is named by a key checked against what is there now: `nm:<uuid>`,
    # `netbird` or `pangolin`. Keys and secrets never reach an argument nor a log (vpn.mask).

    def _vpn_init(self, settings_dir):
        self.vpn_conf_path = settings_dir / 'vpn.json'
        # Pangolin's identifiers, 0600: systemd gives them to a service run by root, so where only root writes
        self.vpn_env_path = maintenance.STATE_DIR / 'pangolin.env'
        try:
            vpn.take_over_pangolin(settings_dir / 'pangolin.env', self.vpn_env_path)
        except OSError as exc:
            decky.logger.warning(f'vpn: identifiers not moved: {type(exc).__name__}')
        self.vpn_conf = self._vpn_clean(_read_json(self.vpn_conf_path, {}))
        self.vpn_errors, self.vpn_busy, self.vpn_imported = {}, set(), {}
        self.vpn_sso = vpn.SsoLogin()
        self.vpn_game = None
        creds = vpn.read_pangolin(self.vpn_env_path)
        if creds.get('secret'):
            vpn.remember_secret(creds['secret'])                  # blanked from any message that would repeat it

    def _vpn_clean(self, raw):
        raw = raw if isinstance(raw, dict) else {}
        url = str(raw.get('management_url') or '')
        keys = [k for k in raw.get('pause_in_game') or [] if isinstance(k, str) and self._vpn_key_shape(k)]
        return {'management_url': url if vpn.URL.match(url) else '', 'pause_in_game': keys[:32], 'warned': raw.get('warned') is True}

    def _vpn_save_conf(self):
        _write_json(self.vpn_conf_path, self.vpn_conf, mode=0o600)

    @staticmethod
    def _vpn_key_shape(key):
        return key in ('netbird', 'pangolin') or (key.startswith('nm:') and bool(vpn.UUID.match(key[3:])))

    def _vpn_log(self, text):
        decky.logger.info(vpn.mask(text))

    def _vpn_job_open(self):
        job = self.state.get('vpn_install') or {}
        return bool(job.get('log')) and not job.get('finished')

    def _vpn_tools(self):
        return {'nmcli': os.path.exists(vpn.NMCLI), 'openvpn': vpn.OPENVPN_PLUGIN.exists(),
                'netbird': vpn.find(vpn.NETBIRD_BINS), 'pangolin': vpn.find(vpn.PANGOLIN_BINS),
                'engine': self.system['engine'], 'repos': vpn.aur_notes()}

    def _vpn_rows(self, tools):
        """Every profile in one shape: {key, name, type, state, boot, game_pause, error, detail}."""
        rows = (vpn.nm_profiles() or []) if tools['nmcli'] else []
        if tools['netbird']:
            unit = vpn.unit_info(vpn.NETBIRD_SERVICE)
            st = vpn.netbird_status(tools['netbird']) if unit['active'] == 'active' else {'state': 'off', 'daemon': False}
            detail = ' · '.join(x for x in (st.get('ip', ''), st.get('fqdn', '')) if x)
            rows.append({'key': 'netbird', 'name': 'NetBird', 'type': 'netbird', 'state': st['state'], 'boot': unit['enabled'],
                         'service': unit['loaded'], 'detail': detail, 'peers': st.get('peers', 0), 'peers_total': st.get('peers_total', 0),
                         'reason': st.get('error', '') if st['state'] in ('login', 'error') else ''})
            sso = self.vpn_sso.status()
            if sso['running'] and st['state'] != 'on':
                rows[-1]['state'] = 'busy'
            elif sso['code'] not in (None, 0) and st['state'] != 'on':
                rows[-1].update(state='error', reason=sso['detail'] or 'login')
        if tools['pangolin']:
            service, transient = vpn.unit_info(vpn.PANGOLIN_SERVICE), vpn.unit_info(vpn.PANGOLIN_TRANSIENT)
            states = (service['active'], transient['active'])
            state = ('on' if 'active' in states else 'busy' if any(s in ('activating', 'reloading', 'deactivating') for s in states)
                     else 'error' if 'failed' in states else 'off')
            rows.append({'key': 'pangolin', 'name': 'Pangolin', 'type': 'pangolin', 'state': state, 'boot': service['enabled'],
                         'service': service['loaded'], 'detail': '', 'configured': vpn.read_pangolin(self.vpn_env_path).get('has_secret', False),
                         'reason': (service['result'] if service['active'] == 'failed' else transient['result']) if state == 'error' else ''})
        paused = set(self.state.get('vpn_paused') or [])
        for row in rows:
            row['game_pause'] = row['key'] in self.vpn_conf['pause_in_game']
            if row['key'] in self.vpn_busy:
                row['state'] = 'busy'
            elif row['key'] in paused and row['state'] == 'off':
                row['state'] = 'paused'
            elif row['key'] in self.vpn_errors and row['state'] in ('off', 'error'):
                row['state'], row['reason'] = 'error', self.vpn_errors[row['key']]
        return rows

    async def vpn_status(self):
        tools = await asyncio.to_thread(self._vpn_tools)
        rows = await asyncio.to_thread(self._vpn_rows, tools)
        creds = vpn.read_pangolin(self.vpn_env_path)
        job = dict(self.state.get('vpn_install') or {})
        if job.get('finished') and job.get('result') != 'success' and job.get('log'):
            job['tail'] = vpn.mask(updates.log_tail(job['log'], 1500))
        return {'ok': True, 'tools': tools, 'profiles': rows, 'warned': self.vpn_conf['warned'],
                'netbird': {'url': self.vpn_conf['management_url'], 'sso': self.vpn_sso.status()},
                'pangolin': {'id': creds.get('id', ''), 'endpoint': creds.get('endpoint', ''), 'has_secret': creds.get('has_secret', False)},
                'install': job, 'queue': list(self.state.get('vpn_queue') or []),
                'imported': {k: v for k, v in self.vpn_imported.items()}}

    async def vpn_files(self):
        dirs = vpn.source_dirs(self.home)
        files = await asyncio.to_thread(vpn.list_files, dirs)
        return {'ok': True, 'files': files, 'folders': [{'label': label, 'path': str(path)} for label, path in dirs]}

    async def vpn_do(self, action, params=None):
        """The one door of the page: an action of vpn.ACTIONS with its own arguments, checked here."""
        if action not in vpn.ACTIONS:
            return {'ok': False, 'error': 'action'}
        params = params if isinstance(params, dict) else {}
        try:
            return await getattr(self, f'_vpn_{action}')(params)
        except Exception as exc:  # noqa: BLE001 — said masked, never raised to the page with a key in it
            decky.logger.warning(vpn.mask(f'vpn {action}: {type(exc).__name__}: {exc}'))
            return {'ok': False, 'error': 'failed', 'detail': vpn.mask(str(exc))[:200]}

    async def _vpn_check_key(self, key):
        """The key as given when it names a profile there now, else ''."""
        key = str(key or '')
        if not self._vpn_key_shape(key):
            return ''
        tools = await asyncio.to_thread(self._vpn_tools)
        if key == 'netbird':
            return key if tools['netbird'] else ''
        if key == 'pangolin':
            return key if tools['pangolin'] else ''
        rows = await asyncio.to_thread(vpn.nm_profiles) if tools['nmcli'] else None
        return key if any(r['key'] == key for r in rows or []) else ''

    # -- profiles from files

    async def _vpn_import(self, p):
        dirs = vpn.source_dirs(self.home)
        file_id = str(p.get('file') or '')
        try:
            name, kind, data = await asyncio.to_thread(vpn.read_source, file_id, dirs)
        except (OSError, ValueError):
            return {'ok': False, 'error': 'file'}
        if kind == 'openvpn' and not vpn.OPENVPN_PLUGIN.exists():
            return {'ok': False, 'error': 'openvpn_missing'}
        if not os.path.exists(vpn.NMCLI):
            return {'ok': False, 'error': 'nmcli_missing'}
        taken = [r['name'] for r in (await asyncio.to_thread(vpn.nm_profiles) or [])]
        result = await asyncio.to_thread(vpn.import_profile, name, kind, data, taken=taken)
        del data
        if result.get('ok'):
            self.vpn_imported[file_id] = result['name']
            self._vpn_log(f"vpn: {kind} profile imported as {result['name']}")
        else:
            self._vpn_log(f"vpn: import of a {kind} profile refused ({result.get('error')}: {result.get('detail', '')})")
        return {**result, 'file': file_id}

    async def _vpn_delete_source(self, p):
        file_id = str(p.get('file') or '')
        if file_id not in self.vpn_imported:
            return {'ok': False, 'error': 'not_imported'}     # only a file just imported: the page offers it right then
        ok = await asyncio.to_thread(vpn.delete_source, file_id, vpn.source_dirs(self.home))
        self.vpn_imported.pop(file_id, None)
        return {'ok': ok} if ok else {'ok': False, 'error': 'delete'}

    async def _remote_file(self, name, data):
        """A profile sent from the phone's page (remote.py has checked the pairing, the name and the size)."""
        self.rest.note_activity()
        path, why = await asyncio.to_thread(vpn.save_inbox, name, data)
        if not path:
            return {'ok': False, 'error': why}
        self._vpn_log(f'vpn: profile received from the phone ({path.name})')
        await self._emit('vpn', do='received', name=path.name)
        return {'ok': True}

    # -- connecting

    async def _vpn_in_background(self, key, fn, *args):
        """A connection that takes time (NetworkManager waits for it): the page sees « en cours », then the outcome."""
        if key in self.vpn_busy:
            return {'ok': False, 'error': 'busy'}
        self.vpn_busy.add(key)
        self.vpn_errors.pop(key, None)

        async def go():
            try:
                result = await asyncio.to_thread(fn, *args)
                if not result.get('ok'):
                    self.vpn_errors[key] = vpn.mask(result.get('detail') or result.get('error') or '')[:200]
                    self._vpn_log(f"vpn {key}: {result.get('error')} {self.vpn_errors[key]}")
            except Exception as exc:  # noqa: BLE001
                self.vpn_errors[key] = vpn.mask(str(exc))[:200]
            finally:
                self.vpn_busy.discard(key)
        asyncio.get_event_loop().create_task(go())
        return {'ok': True, 'started': True}

    def _netbird_ready(self, binary):
        unit = vpn.unit_info(vpn.NETBIRD_SERVICE)
        if unit['active'] != 'active':
            code, _, err = vpn._run([vpn.SYSTEMCTL, 'start', f'{vpn.NETBIRD_SERVICE}.service'], timeout=60)
            if code != 0:
                return vpn.first_line(err) or 'service'
        return ''

    def _pangolin_up(self, binary):
        if not vpn.read_pangolin(self.vpn_env_path).get('has_secret'):
            return {'ok': False, 'error': 'pangolin_missing'}
        if vpn.unit_info(vpn.PANGOLIN_SERVICE)['loaded']:
            argv = [vpn.SYSTEMCTL, 'start', f'{vpn.PANGOLIN_SERVICE}.service']
        else:
            argv = vpn.pangolin_run_argv(binary, str(self.vpn_env_path))
        code, out, err = vpn._run(argv, timeout=60)
        return {'ok': True} if code == 0 else {'ok': False, 'error': 'connect', 'detail': vpn.first_line(err or out)}

    def _pangolin_down(self):
        for unit in (vpn.PANGOLIN_SERVICE, vpn.PANGOLIN_TRANSIENT):
            if vpn.unit_info(unit)['active'] in ('active', 'activating', 'failed'):
                vpn._run([vpn.SYSTEMCTL, 'stop', f'{unit}.service'], timeout=60)
                vpn._run([vpn.SYSTEMCTL, 'reset-failed', f'{unit}.service'], timeout=15)
        return {'ok': True}

    async def _vpn_connect(self, p):
        key = await self._vpn_check_key(p.get('key'))
        if not key:
            return {'ok': False, 'error': 'key'}
        if key.startswith('nm:'):
            return await self._vpn_in_background(key, vpn.nm_up, key[3:])
        if key == 'netbird':
            return await self._vpn_netbird_sso({})
        return await self._vpn_in_background(key, self._pangolin_up, vpn.find(vpn.PANGOLIN_BINS))

    async def _vpn_disconnect(self, p):
        key = await self._vpn_check_key(p.get('key'))
        if not key:
            return {'ok': False, 'error': 'key'}
        self.vpn_errors.pop(key, None)
        if key.startswith('nm:'):
            return await asyncio.to_thread(vpn.nm_down, key[3:])
        if key == 'netbird':
            self.vpn_sso.stop()
            code, out, err = await asyncio.to_thread(vpn._run, [vpn.find(vpn.NETBIRD_BINS), 'down'], 60)
            return {'ok': True} if code == 0 else {'ok': False, 'error': 'disconnect', 'detail': vpn.first_line(err or out)}
        return await asyncio.to_thread(self._pangolin_down)

    async def _vpn_boot(self, p):
        key = await self._vpn_check_key(p.get('key'))
        if not key:
            return {'ok': False, 'error': 'key'}
        on = p.get('on') is True
        if key.startswith('nm:'):
            return await asyncio.to_thread(vpn.nm_boot, key[3:], on)
        if key == 'netbird':
            return await asyncio.to_thread(vpn.service_boot, vpn.NETBIRD_SERVICE, on)
        return await asyncio.to_thread(vpn.pangolin_boot, on, vpn.find(vpn.PANGOLIN_BINS), self.vpn_env_path)

    async def _vpn_game_pause(self, p):
        key = await self._vpn_check_key(p.get('key'))
        if not key:
            return {'ok': False, 'error': 'key'}
        keys = [k for k in self.vpn_conf['pause_in_game'] if k != key] + ([key] if p.get('on') is True else [])
        self.vpn_conf['pause_in_game'] = keys
        self._vpn_save_conf()
        return {'ok': True, 'pause_in_game': keys}

    # -- NetBird

    async def _vpn_netbird_url(self, p):
        url = str(p.get('url') or '').strip()
        if not vpn.URL.match(url):
            return {'ok': False, 'error': 'url'}
        self.vpn_conf['management_url'] = url
        self._vpn_save_conf()
        return {'ok': True, 'url': url}

    async def _vpn_netbird_key(self, p):
        binary, url = vpn.find(vpn.NETBIRD_BINS), self.vpn_conf['management_url']
        if not binary:
            return {'ok': False, 'error': 'netbird_missing'}
        if not url:
            return {'ok': False, 'error': 'url'}
        key = str(p.get('setup_key') or '').strip()
        if not vpn.SETUP_KEY.match(key):
            return {'ok': False, 'error': 'setup_key'}
        vpn.remember_secret(key)
        why = await asyncio.to_thread(self._netbird_ready, binary)
        if why:
            return {'ok': False, 'error': 'service', 'detail': why}
        return await self._vpn_in_background('netbird', vpn.netbird_with_key, binary, url, key)

    async def _vpn_netbird_sso(self, p):
        """`netbird up` without a browser: connects at once when this console is already registered, else gives the address
        of the login, shown on the television as a QR code, and waits for it."""
        binary, url = vpn.find(vpn.NETBIRD_BINS), self.vpn_conf['management_url']
        if not binary:
            return {'ok': False, 'error': 'netbird_missing'}
        if not url:
            return {'ok': False, 'error': 'url'}
        why = await asyncio.to_thread(self._netbird_ready, binary)
        if why:
            return {'ok': False, 'error': 'service', 'detail': why}
        self.vpn_errors.pop('netbird', None)
        if not self.vpn_sso.start(vpn.netbird_up_argv(binary, url, sso=True), url):
            return {'ok': False, 'error': 'busy'}
        return {'ok': True, 'started': True}

    async def _vpn_netbird_sso_stop(self, p):
        self.vpn_sso.stop()
        return {'ok': True}

    # -- Pangolin

    async def _vpn_pangolin_save(self, p):
        return await asyncio.to_thread(vpn.save_pangolin, self.vpn_env_path, str(p.get('id') or '').strip(),
                                       str(p.get('secret') or '').strip(), str(p.get('endpoint') or '').strip())

    # -- the page's first visit

    async def _vpn_warned(self, p):
        self.vpn_conf['warned'] = True
        self._vpn_save_conf()
        return {'ok': True}

    # -- installing what is missing, through the upgrade unit (at rest, never during a game, a snapshot first)

    def _vpn_blocked(self):
        """Why an install cannot start now ('' when it can): a game, the package manager, a transfer, another install."""
        if activity.game_running():
            return 'game'
        held_by = activity.package_lock()
        if held_by:
            return held_by
        if activity.transfer_running():
            return 'transfer'
        if updates.unit_state()['active'] in ('active', 'activating') or self._vpn_job_open():
            return 'running'
        run = self.state.get('last_run') or {}
        if run.get('log') and not run.get('finished'):
            return 'running'
        return ''

    async def _vpn_install(self, p):
        kind = str(p.get('kind') or '')
        if kind not in vpn.INSTALLS:
            return {'ok': False, 'error': 'kind'}
        why = await asyncio.to_thread(self._vpn_blocked)
        if why == 'package-lock':
            return {'ok': False, 'error': 'package_lock'}       # nothing to wait for: it does not go away by itself
        if why:
            queue = [k for k in self.state.get('vpn_queue') or [] if k != kind] + [kind]
            self.state['vpn_queue'] = queue
            self._save_state()
            return {'ok': True, 'queued': True, 'why': why}
        return await self._vpn_start_install(kind)

    async def _vpn_start_install(self, kind):
        steps, why = await asyncio.to_thread(vpn.install_steps, kind, self.system['engine'])
        if not steps:
            return {'ok': False, 'error': why}
        result = await asyncio.to_thread(updates.start_steps, steps, 'vpn', f'ConsoleDeck: install {kind}', 'Installing a VPN tool')
        if not result.get('ok'):
            return {'ok': False, 'error': 'refused', 'detail': result.get('error', '')}
        self.state['vpn_queue'] = [k for k in self.state.get('vpn_queue') or [] if k != kind]
        self.state['vpn_install'] = {'kind': kind, 'started': int(time.time()), 'log': result['log'], 'steps': result['steps']}
        self._save_state()
        self._vpn_log(f"vpn: installing {kind} ({', '.join(result['steps'])})")
        return {'ok': True, 'started': True}

    async def _vpn_next_install(self):
        queue = self.state.get('vpn_queue') or []
        if queue and not await asyncio.to_thread(self._vpn_blocked):
            await self._vpn_start_install(queue[0])

    async def _vpn_follow(self):
        job = self.state.get('vpn_install') or {}
        if not job.get('log') or job.get('finished'):
            return
        if (await asyncio.to_thread(updates.unit_state))['active'] in ('active', 'activating') or self.state.get('vpn_install') is not job:
            return
        code = updates.last_result()
        if code is None and time.time() - job.get('started', 0) < 120:
            return
        parts = updates.outcome(job.get('steps') or [], code, updates.last_steps())
        job.update(finished=int(time.time()), result='success' if not parts['failed'] else 'failed', failed=parts['failed'])
        self.state['vpn_install'] = job
        self._save_state()
        self._vpn_log(f"vpn: install of {job['kind']} {job['result']}")
        await self._emit('vpn', do='installed', what=job['kind'], ok=job['result'] == 'success')

    # -- « Couper pendant un jeu »

    async def _vpn_loop(self):
        """Every 5 s while a profile asks for it: a game begins, the flagged connections go down; it ends, they come back.
        Those cut are noted in the state file, so a restart of Decky during a game still brings them back."""
        await asyncio.sleep(20)
        while True:
            try:
                flagged = list(self.vpn_conf['pause_in_game'])
                paused = list(self.state.get('vpn_paused') or [])
                if flagged or paused:
                    game = await asyncio.to_thread(activity.game_running)
                    if game != self.vpn_game:
                        self.vpn_game = game
                        await self._vpn_game_changed(game, flagged, paused)
                else:
                    self.vpn_game = None
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001
                decky.logger.warning(vpn.mask(f'vpn: {exc}'))
            await asyncio.sleep(5)

    async def _vpn_game_changed(self, game, flagged, paused):
        connected = set()
        if game and flagged:
            tools = await asyncio.to_thread(self._vpn_tools)
            connected = {r['key'] for r in await asyncio.to_thread(self._vpn_rows, tools) if r['state'] in ('on', 'busy')}
        stop, start, after = vpn.pause_plan(game, flagged, connected, paused)
        for key in stop:
            await self._vpn_disconnect({'key': key})
        for key in start:
            await self._vpn_connect({'key': key})
        if stop or start or after != paused:
            self.state['vpn_paused'] = after
            self._save_state()
        if stop or start:
            self._vpn_log(f"vpn: {'cut for a game' if game else 'back after the game'}: {', '.join(stop or start)}")
            await self._emit('vpn', do='paused' if game else 'resumed', count=len(stop or start))
