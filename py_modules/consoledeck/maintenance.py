"""When to check, install, reboot and go back to sleep — the decisions only; the commands live in updates.py.

Nothing here starts while a game runs, while a controller was touched in the last `idle_minutes`, while the package
manager or a download is busy. A maintenance wake is the one the clock was asked for: the console woke on its own at the
maintenance hour and nobody has touched it since; it then checks, installs, reboots when needed, and goes back to sleep.

Everything that acts is off until the player turns it on: only the check, which reads, runs by default.

Two ways to ask the clock. Where systemd's own sleep runs, a hook sets the alarm before each sleep: a script in
/usr/lib/systemd/system-sleep, or, where /usr cannot be written (SteamOS, Bazzite), a unit in /etc/systemd/system
started before sleep.target. It is written only once « Maintenance while asleep » is on, and removed when it is off.
Where bc250-sleep has taken the Sleep button over (it does not run systemd-sleep, so no hook is called), its alarm file
is written every minute with the seconds left until the maintenance hour; it reads it once, right before the sleep.
A sleep is seen afterwards from the clocks: CLOCK_BOOTTIME counts the time asleep, CLOCK_MONOTONIC does not.
"""
import json
import os
import time
from pathlib import Path

from . import gamemode, gamevol, overlay, proc

DEFAULTS = {
    'auto_check': True,          # look for updates every `interval_hours`
    'interval_hours': 6,
    'auto_install': False,       # install them when the console rests
    'idle_minutes': 30,
    'auto_reboot': False,        # reboot after a kernel, graphics or Steam update, when the console rests
    'flatpaks': True,
    'sleep_maintenance': False,  # wake from sleep at `maintenance_hour`, do the above, sleep again
    'maintenance_hour': 4,
    'welcomed': False,           # the welcome card was answered (« keep it manual »)
    'quick_access_tab': True,    # ConsoleDeck's own tab in the quick access menu (on by default, as GameDeck's)
    # The tabs of the quick access menu, arranged by the player (src/ui/tabLayout.ts). Off: Steam's own order, untouched.
    'tab_layout': False,
    'tab_order': [],             # tab keys, in the order wanted (Steam's QuickAccessTab, or a plugin tab's id)
    'tab_hidden': [],            # tab keys taken out of the strip (kept aside, never deleted; put back when turned off)
    'shortcuts_tab': False,      # one « Raccourcis » tab listing the pinned plugins
    'pinned_plugins': [],        # names of Decky plugins, in the order shown
    # the games whose update the user turned down: the
    # Catalog's offer of their update is neither shown nor kept in the history; nothing here ever starts an update of a game
    'declined_updates': [],
    # Notifications: held during a game (as before), richer achievements, the last 20 kept for the panel.
    'quiet_in_game': True,       # « Ne pas déranger pendant un jeu »: ConsoleDeck's toasts wait for the game's end
    'achievement_sounds': True,  # a sound by rarity (< 5 %, < 20 %, else common)
    'achievement_complete': True,  # « 100 % » once every achievement of a game is unlocked
    'achievement_almost': True,  # « Plus que 2 succès »
    # « Heures calmes » — no notification that is not urgent between quiet_from and quiet_to (local
    # hours; src/quietHours.ts), held and shown when they end, kept in the history at once
    'quiet_hours': True,
    'quiet_from': 23,
    'quiet_to': 8,
    # Accessibility
    'large_text': False,         # 17 px at least in the panels (kept: true while text_scale is above 100)
    'text_scale': 100,           # « Taille du texte » of the console, percent (--cx-text-scale)
    'reduced_motion': False,     # toasts appear and go without sliding; no lift on focus in our pages
    # The console's look (src/ui/palettes.ts, src/lookSync.ts): a copy of what Steam's storage keeps (`cx.look.v1`), so
    # that it survives that storage being emptied — None for the default look (Escales: nothing to keep). `text_scale` and
    # `reduced_motion` above follow its size and its motion. `look_migrated`: the former settings were taken into it once.
    'look': None,
    'look_migrated': False,
    # The web remote: off by default; it listens only while on (remote.py).
    'remote_enabled': False,
    'remote_port': 8795,
    'remote_lan_only': True,     # only the sub-networks of ethernet and wifi, never a VPN's (lan.py)
    'remote_as_root': False,     # the server runs under the console's user (remoteproc.py); on: inside root
    # The rest mode: black screen, sound cut, Steam's downloads paused if chosen; never a system sleep (rest.py).
    'rest_auto': True,           # by itself after `rest_minutes` with no controller touched and nothing playing (on by
                                 # default never during a game nor while MediaDeck plays)
    'rest_minutes': 60,          # 60 min by default, never during a game
    'rest_screen_off': True,     # the TV's signal cut during the rest (screen.py), the black page under it
    'rest_mute': True,
    'rest_pause_downloads': False,
    # the full rest (restpower.py), and no system sleep (nosleep.py).
    'no_suspend': True,          # « Empêcher la mise en veille » : AllowSuspend=no… in /etc/systemd/sleep.conf.d
    'hide_sleep_entry': True,    # « Mettre en veille » hidden in Steam's power menu while no_suspend (sleepEntry.ts)
    'rest_freeze': True,         # a game running is frozen (SIGSTOP) during the rest, thawed at the wake
    'rest_low_power': True,      # GPU at its lowest DPM level, CPU in powersave, during the rest
    'rest_poweroff_hours': 0,    # switch off after this many hours of rest (0: never); never with a game frozen
    'space_months': 3,           # « Faire de la place »: the games not started for this many months
    # The cards of the panel, read only: health (with its alerts), storage, connection test, speaker test.
    'health_card': True,
    'health_alerts': True,       # a toast, once an hour at most: a disk of games under 10 % free, too hot
    'health_temp_limit': 90,     # °C, processor or graphics chip (its edge)
    'storage_card': True,
    # the upkeep of the system (upkeep.py): the Btrfs balance by itself at rest when a disk runs short of
    # unallocated room; snapper's limits (0: the system's own, 10: 10 + 5 important, 20: 20 + 10); Limine's menu delay
    # (0: the value of before, else seconds).
    'disk_upkeep': True,
    'snapshot_limit': 0,
    'boot_menu_seconds': 0,
    'net_test': True,
    'speaker_test': True,
    'speaker_volume': 30,        # percent, the volume of the test's noise
    # The launch curtain: the game's picture and logo over the launchers and Proton's windows (overlay.py).
    'curtain_enabled': False,
    'curtain_max_seconds': 20,   # it goes by itself after this, whatever happens
    'curtain_skip': [],          # app ids of the games launched without a curtain
    'curtain_place': dict(overlay.DEFAULT_PLACE),   # where the picture and the logo sit, and the shade, for every game
    'curtain_place_games': {},   # '<app id>': a placement of its own (optional)
    # Where ConsoleDeck's own notifications show: 'theme' (Steam's toasts, where the theme puts them), or 'legend'
    # (ConsoleDeck's own, compact, centred just above the legend of buttons).
    'toast_place': 'theme',
    # Steam's interface restarted at rest when its memory stays too high (steamrefresh.py)
    'steam_refresh': True,
    # « Durée »: the seconds each notification of the console stays (the one queue: src/toastPlace.ts).
    'toast_seconds': 5,
    # « Mode de ce jeu »: '<app id>' -> the id of a profile of BC-250 Performance, made active while that game runs and
    # the one of before given back at its end (gamemode.py, src/gameMode.tsx). No entry: « Aucun », nothing changes.
    'game_modes': {},
    # « Diffusion vers Moonlight »: whether Sunshine's user unit is enabled — it starts
    # with the console and keeps running during the rest. Follows systemd's real state (sunshine.py); on by default.
    'sunshine_enabled': True,
    # « Volume de ce jeu »: '<app id>' -> percent (0..150) of that game's own sound, put back when it plays (gamevol.py).
    'game_volumes': {},
    # Plan B of the switch to Steam's new client (planb.py): the console's sounds played by ConsoleDeck instead of Audio Loader,
    # BC250 Nova injected by ConsoleDeck instead of CSS Loader. Off; refused anyway while the other plugin does it.
    'console_sounds_own': False,
    'nova_own': False,
    # the volume of the console's sounds, percent — Audio Loader's when it runs, ConsoleDeck's own gain on
    # Steam's playback of interface sounds without it (src/soundVolume.ts)
    'console_volume': 100,
    # The server of the system's updates chosen by the console (mirrors.py): when a check fails because the first server
    # is not up to date, the healthiest one of its list is put first, the list copied before, and the check is made again.
    'mirror_auto': False,
}
AUTOMATIC = ('auto_install', 'auto_reboot', 'sleep_maintenance')
LIMITS = {'interval_hours': (1, 24), 'idle_minutes': (5, 240), 'maintenance_hour': (0, 23), 'remote_port': (1024, 65535),
          'rest_minutes': (5, 240), 'health_temp_limit': (60, 105), 'speaker_volume': (5, 100),
          'curtain_max_seconds': (5, 60), 'console_volume': (0, 100)}
CHOICES = {'rest_poweroff_hours': (0, 1, 2, 4, 8), 'space_months': (1, 3, 6, 12), 'toast_seconds': (3, 5, 8, 12),
           'text_scale': (100, 115, 130), 'snapshot_limit': (0, 10, 20), 'boot_menu_seconds': (0, 1, 3, 5),
           'quiet_from': (20, 21, 22, 23, 0), 'quiet_to': (6, 7, 8, 9, 10)}
STATE_DIR = Path('/var/lib/consoledeck')
HOOK = Path('/usr/lib/systemd/system-sleep/consoledeck')
UNIT_DIR = Path('/etc/systemd/system')
SLEEP_UNIT = 'consoledeck-sleep.service'
HOOK_COPY = 'sleep-hook'          # in STATE_DIR: the script the unit runs
MAINTENANCE_SLACK = 300          # a resume seen within five minutes of the alarm is the alarm's (seen a minute late)
BC250_SLEEP = Path('/etc/bc250-sleep/bc250-sleep')
BC250_DROPIN = Path('/etc/systemd/system/systemd-suspend.service.d/bc250-sleep.conf')
BC250_ALARM = Path('/run/bc250-sleep/alarm')
RTC_ALARM = Path('/sys/class/rtc/rtc0/wakealarm')
RUN = Path('/run/consoledeck')
TEST_SECONDS = (60, 900)

HOOK_SCRIPT = r'''#!/bin/sh
# ConsoleDeck: before sleep, ask the clock to wake the console at the maintenance hour; after, note when it woke.
CONF=/var/lib/consoledeck/hook.json
RUN=/run/consoledeck
case "$1" in
  pre)
    # A test sleep from the panel set its own alarm: leave it.
    if [ -e "$RUN/test-alarm" ]; then rm -f "$RUN/test-alarm"; exit 0; fi
    [ -r "$CONF" ] || exit 0
    grep -q '"enabled": true' "$CONF" || exit 0
    AT=$(sed -n 's/.*"next": \([0-9][0-9]*\).*/\1/p' "$CONF")
    [ -n "$AT" ] && [ -w /sys/class/rtc/rtc0/wakealarm ] || exit 0
    echo 0 > /sys/class/rtc/rtc0/wakealarm
    echo "$AT" > /sys/class/rtc/rtc0/wakealarm
    mkdir -p "$RUN" && echo "$AT" > "$RUN/alarm" ;;
esac
exit 0
'''


def _unit_text(script):
    return f'''[Unit]
Description=ConsoleDeck: wake alarm for the maintenance hour
Before=sleep.target

[Service]
Type=oneshot
ExecStart=/bin/sh {script} pre

[Install]
WantedBy=sleep.target
'''


def _run(cmd, timeout=30):
    """(returncode, stdout, stderr) of a command, never raising (proc.run), with this module's default delay."""
    return proc.run(cmd, env=None, timeout=timeout)


CONSOLEDECK_TAB = 0x434444       # ConsoleDeck's own tab (src/index.tsx): never hidden, its settings stay reachable
TAB_KEY_MAX = 0xFFFFFF
LIST_MAX = {'tab_order': 64, 'tab_hidden': 64, 'pinned_plugins': 24, 'declined_updates': 24}


def _tab_keys(value, limit):
    """Distinct whole numbers from 0 to TAB_KEY_MAX, in the order given."""
    out = []
    for item in value if isinstance(value, (list, tuple)) else []:
        if isinstance(item, bool):
            continue
        try:
            key = int(item)
        except (TypeError, ValueError):
            continue
        if 0 <= key <= TAB_KEY_MAX and key not in out:
            out.append(key)
    return out[:limit]


def _plugin_names(value, limit):
    """Distinct plugin names: printable, at most 80 characters."""
    out = []
    for item in value if isinstance(value, (list, tuple)) else []:
        if not isinstance(item, str):
            continue
        name = ''.join(ch for ch in item if ch.isprintable()).strip()[:80]
        if name and name not in out:
            out.append(name)
    return out[:limit]


LOOK_PALETTES = ('escales', 'veillee', 'craie', 'ardoise', 'menthe', 'custom')
LOOK_INKS = ('graphite', 'veillee', 'ardoise', 'noire')
LOOK_PLACES = ('home', 'store', 'media', 'social', 'retro', 'system')
LOOK_INTENSITIES = ('soft', 'medium', 'vivid')


def _clean_tune(t):
    if not isinstance(t, dict) or t.get('c') not in LOOK_INTENSITIES:
        return None
    try:
        h = int(round(float(t.get('h')) / 15)) * 15 % 360
    except (TypeError, ValueError):
        return None
    return {'h': h, 'c': t['c']}


def clean_look(raw):
    """The copy of the console's look, as src/ui/palettes.ts cxLookClean reads it: what is not understood is left out; not a
    look at all: None."""
    if not isinstance(raw, dict):
        return None
    out = {'v': 1, 'palette': raw.get('palette') if raw.get('palette') in LOOK_PALETTES else 'escales'}
    if raw.get('ink') in LOOK_INKS:
        out['ink'] = raw['ink']
    places = {p: t for p, t in ((p, _clean_tune((raw.get('places') or {}).get(p) if isinstance(raw.get('places'), dict) else None))
                                for p in LOOK_PLACES) if t}
    if places:
        out['places'] = places
    custom = _clean_tune(raw.get('custom'))
    if custom:
        out['custom'] = custom
    if isinstance(raw.get('game'), dict):
        out['game'] = {'scene': raw['game'].get('scene') is not False, 'accent': raw['game'].get('accent') is True}
    try:
        text = int(raw.get('text'))
    except (TypeError, ValueError):
        text = 0
    if text in (100, 115, 130):
        out['text'] = text
    if isinstance(raw.get('calm'), bool):
        out['calm'] = raw['calm']
    if raw.get('density') in ('airy', 'compact'):
        out['density'] = raw['density']
    return out


RENAMED = ('console_volume', 'console_sounds_own')      # their first word was another one in the versions before 0.43


def _names_of_today(raw):
    """The settings read, those of RENAMED found under their former first word taken over; a value under today's name wins."""
    out = dict(raw) if isinstance(raw, dict) else {}
    for key in RENAMED:
        former = [k for k in out if k not in DEFAULTS and str(k).partition('_')[2] == key.partition('_')[2]]
        if key not in out and len(former) == 1:
            out[key] = out[former[0]]
    return out


def clamp_settings(raw):
    raw = _names_of_today(raw)
    out = dict(DEFAULTS)
    for key, default in DEFAULTS.items():
        value = raw.get(key, default)
        if isinstance(default, bool):
            out[key] = bool(value)
        elif key == 'curtain_skip':
            out[key] = overlay.clean_skip(value)
        elif key == 'curtain_place':
            out[key] = overlay.clean_place(value)
        elif key == 'curtain_place_games':
            out[key] = overlay.clean_games(value)
        elif key == 'game_volumes':
            out[key] = gamevol.clean_volumes(value)
        elif key == 'game_modes':
            out[key] = gamemode.clean_modes(value)
        elif key == 'look':
            out[key] = clean_look(value)
        elif key == 'toast_place':
            out[key] = value if value in overlay.TOAST_PLACES else default
        elif key in CHOICES:
            try:
                value = int(value)
            except (TypeError, ValueError):
                value = default
            out[key] = value if value in CHOICES[key] else default
        elif isinstance(default, list):
            pick = _plugin_names if key in ('pinned_plugins', 'declined_updates') else _tab_keys
            out[key] = pick(value, LIST_MAX[key])
        else:
            try:
                value = int(value)
            except (TypeError, ValueError):
                value = default
            lo, hi = LIMITS.get(key, (value, value))
            out[key] = max(lo, min(hi, value))
    # « Grands textes » became « Taille du texte »: a console that had it on keeps it large, and the
    # former switch follows the new setting (the quick access panel's rule still reads it).
    if 'text_scale' not in raw and out['large_text']:
        out['text_scale'] = 130
    out['large_text'] = out['text_scale'] > 100
    # ConsoleDeck's own tab is never hidden: its settings stay one tab away (the panel guards the rest of it).
    out['tab_hidden'] = [k for k in out['tab_hidden'] if k != CONSOLEDECK_TAB]
    return out


def next_maintenance(hour, now=None):
    """Epoch of the next `hour`:00 local time, at least ten minutes away."""
    now = time.time() if now is None else now
    t = time.localtime(now)
    at = time.mktime((t.tm_year, t.tm_mon, t.tm_mday, hour, 0, 0, 0, 0, -1))
    if at < now + 600:
        t2 = time.localtime(at + 86400 + 3600)
        at = time.mktime((t2.tm_year, t2.tm_mon, t2.tm_mday, hour, 0, 0, 0, 0, -1))
    return int(at)


RETRY_S = (600, 1800, 3600)       # a check that failed is tried again after 10 minutes, then 30, then every hour until one succeeds


def check_gap(settings, failures=0):
    """The seconds between the last check and the next one, `failures` being the failed checks in a row."""
    usual = settings['interval_hours'] * 3600
    return min(usual, RETRY_S[min(failures, len(RETRY_S)) - 1]) if failures > 0 else usual


def check_due(settings, last_check, now, failures=0):
    """Never checked yet: now. Then every `interval_hours`, sooner after a check that failed."""
    if not settings['auto_check']:
        return False
    return not last_check or now - last_check >= check_gap(settings, failures)


def next_check(settings, last_check, failures=0):
    """When the next check comes by itself (epoch), 0 when it does not or is due now."""
    return int(last_check + check_gap(settings, failures)) if settings['auto_check'] and last_check else 0


def before_this_start(boot, at, now_boot, booted_at):
    """Whether something noted during the run `boot` (its boot id, '' when it was not kept) at `at` belongs to a former
    run of the system. Without both ids, the times are compared; without the start's time, it is this run's."""
    if boot and now_boot:
        return boot != now_boot
    return bool(booted_at) and int(at or 0) < booted_at


def restart_done(state, now_boot, booted_at):
    """The restart an update asked for (`reboot_after`) was made already, whoever made it: the console started again
    since. A state written before the boot's id was kept (`reboot_boot`) says it by the last update's time; when that
    update asked for nothing, the wish is an older one nobody can date, and a restart is never made on a guess."""
    if not state.get('reboot_after'):
        return False
    run = state.get('last_run') or {}
    if not state.get('reboot_boot') and not run.get('reboot'):
        return True
    # its start, not its end: an install ended during a game, or just before the power went, is only read at the next start
    return before_this_start(state.get('reboot_boot'), run.get('started') or run.get('finished'), now_boot, booted_at)


def asleep_seconds():
    """Seconds this boot spent asleep so far."""
    mono = time.clock_gettime(time.CLOCK_MONOTONIC)   # read first: the two readings are not taken at once
    return max(0.0, time.clock_gettime(time.CLOCK_BOOTTIME) - mono)


def slept(before, after, minimum=30):
    """True when the time asleep grew between two readings: a sleep ended in between."""
    return before is not None and after - before >= minimum


def maintenance_wake(alarm, now, slack=MAINTENANCE_SLACK):
    """A sleep just ended: was it the maintenance alarm? Not when it ended before the alarm (someone woke it)."""
    return bool(alarm) and alarm - 5 <= now <= alarm + slack


def sleep_owner(script=BC250_SLEEP, dropin=BC250_DROPIN):
    """Who runs the Sleep button: 'bc250-sleep' when it replaced systemd-sleep, else 'systemd'."""
    return 'bc250-sleep' if script.exists() and dropin.exists() else 'systemd'


def arm_bc250(settings, alarm=BC250_ALARM, now=None):
    """bc250-sleep: its alarm file holds the seconds until the next maintenance hour (rewritten every minute, read
    once before a sleep). Returns the epoch armed, or 0 when maintenance during sleep is off."""
    now = time.time() if now is None else now
    if not settings['sleep_maintenance']:
        try:
            alarm.unlink()
        except OSError:
            pass
        return 0
    at = next_maintenance(settings['maintenance_hour'], now)
    try:
        alarm.parent.mkdir(parents=True, exist_ok=True)
        tmp = alarm.with_name('alarm.consoledeck')
        tmp.write_text('%d\n' % max(60, int(at - now)))
        os.replace(tmp, alarm)
    except OSError:
        return 0
    return at


def arm_test(seconds, owner, alarm=BC250_ALARM, rtc=RTC_ALARM, run=RUN, now=None):
    """A test sleep: the clock wakes the console in `seconds` (60 to 900), whatever sleep is in place. Returns the
    epoch of the alarm."""
    now = time.time() if now is None else now
    seconds = max(TEST_SECONDS[0], min(TEST_SECONDS[1], int(seconds)))
    if owner == 'bc250-sleep':
        alarm.parent.mkdir(parents=True, exist_ok=True)
        alarm.write_text('%d\n' % seconds)
    else:
        run.mkdir(parents=True, exist_ok=True)
        (run / 'test-alarm').write_text('%d\n' % (now + seconds))
        rtc.write_text('0\n')
        rtc.write_text('%d\n' % (now + seconds))
    return int(now + seconds)


def _write_if_changed(path, text, mode):
    if path.exists() and path.read_text() == text:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_text(text)
    os.chmod(tmp, mode)
    os.replace(tmp, path)
    return True


def _remove_unit(state_dir, unit_dir, run):
    """Removes the sleep unit; True when there was one (systemd then has to read its units again)."""
    found = False
    for path in (unit_dir / 'sleep.target.wants' / SLEEP_UNIT, unit_dir / SLEEP_UNIT, state_dir / HOOK_COPY):
        try:
            if path.is_symlink() or path.exists():
                path.unlink()
                found = True
        except OSError:
            pass
    return found


def write_hook(settings, hook=HOOK, state_dir=STATE_DIR, unit_dir=UNIT_DIR, run=_run, now=None, immutable=False):
    """Installs the sleep hook (once) and tells it the next maintenance time. Only called while maintenance during
    sleep is on. Returns {ok, via: 'system-sleep' | 'unit', error}: system-sleep when /usr can be written, else a unit
    in /etc/systemd/system wanted by sleep.target that runs the same script."""
    try:
        state_dir.mkdir(parents=True, exist_ok=True)
        conf = {'enabled': True, 'next': next_maintenance(settings['maintenance_hour'], now)}
        tmp = state_dir / 'hook.json.tmp'
        tmp.write_text(json.dumps(conf))
        os.replace(tmp, state_dir / 'hook.json')
    except OSError as exc:
        return {'ok': False, 'via': '', 'error': str(exc)}
    # SteamOS and Bazzite (`immutable`) always get the unit in /etc: /usr may be writable for a while
    # (`steamos-readonly disable`, `rpm-ostree usroverlay`), but the next system update would wipe a hook put there.
    if not immutable:
        try:
            _write_if_changed(hook, HOOK_SCRIPT, 0o755)
            if _remove_unit(state_dir, unit_dir, run):     # an earlier fallback, now that /usr can be written
                run(['/usr/bin/systemctl', 'daemon-reload'])
            return {'ok': True, 'via': 'system-sleep', 'error': ''}
        except OSError:
            pass                                           # /usr read-only: a unit in /etc instead
    else:
        try:
            if hook.exists():
                hook.unlink()                              # a hook left in /usr by an earlier version
        except OSError:
            pass
    try:
        script = state_dir / HOOK_COPY
        changed = _write_if_changed(script, HOOK_SCRIPT, 0o755)
        changed = _write_if_changed(unit_dir / SLEEP_UNIT, _unit_text(script), 0o644) or changed
        link = unit_dir / 'sleep.target.wants' / SLEEP_UNIT
        if not link.is_symlink():
            link.parent.mkdir(parents=True, exist_ok=True)
            if link.exists():
                link.unlink()
            link.symlink_to(Path('..') / SLEEP_UNIT)
            changed = True
    except OSError as exc:
        return {'ok': False, 'via': 'unit', 'error': str(exc)}
    if changed:
        code, _, err = run(['/usr/bin/systemctl', 'daemon-reload'])
        if code != 0:
            return {'ok': False, 'via': 'unit', 'error': (err or 'systemctl daemon-reload').strip()[:200]}
    return {'ok': True, 'via': 'unit', 'error': ''}


def remove_hook(hook=HOOK, state_dir=STATE_DIR, unit_dir=UNIT_DIR, run=_run):
    """Removes the hook wherever it is (system-sleep, unit) and its settings."""
    for path in (hook, state_dir / 'hook.json'):
        try:
            path.unlink()
        except OSError:
            pass
    if _remove_unit(state_dir, unit_dir, run):
        run(['/usr/bin/systemctl', 'daemon-reload'])


__all__ = ['AUTOMATIC', 'DEFAULTS', 'HOOK_SCRIPT', 'SLEEP_UNIT', 'arm_bc250', 'arm_test', 'asleep_seconds', 'RETRY_S', 'before_this_start', 'check_due', 'check_gap', 'next_check', 'restart_done', 'clamp_settings', 'maintenance_wake',
           'next_maintenance', 'remove_hook', 'sleep_owner', 'slept', 'write_hook']
