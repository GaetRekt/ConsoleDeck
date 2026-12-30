"""The controllers' drivers built beside the kernel (DKMS): which ones this console really uses.

A driver missing for a new kernel matters when the console uses it: its module is loaded (or was, lately), or a device
only it drives is plugged in or paired and connected. A wireless adapter nobody owns must neither hold a restart nor
alarm anybody. Only the controllers' drivers known here can be told unused: the module of any other one (a network card, a
fan's control) may not even carry its package's name, so it always counts. Read from /proc/modules and /sys only; nothing is changed.
"""
import re
import time
from pathlib import Path

LOADED = Path('/proc/modules')
USB, HID = Path('/sys/bus/usb/devices'), Path('/sys/bus/hid/devices')
SEEN_KEEP_S = 30 * 86400          # a driver loaded in the last month is one the console uses (its controller may be off now)
# The device each known driver is for, by the kernel's own name of it (modalias): Microsoft's wireless adapter and the
# controllers that speak its protocol by cable, Microsoft's controllers by Bluetooth, the Xbox 360 way by USB.
DEVICES = {
    'xone': re.compile(r'^usb:v045Ep(02E6|02FE|02F9|091E)d|^usb:.*icFFisc47ipD0', re.I),
    'hid-xpadneo': re.compile(r'^hid:b0005g[0-9A-F]{4}v0000045Ep', re.I),
    'xpad-noone': re.compile(r'^usb:.*icFFisc5Dip', re.I),
}


def loaded_modules(path=LOADED):
    """The names of the kernel's loaded modules ('_' for '-'); none when it cannot be read."""
    try:
        return {line.split(' ', 1)[0].replace('-', '_') for line in Path(path).read_text().splitlines() if line.strip()}
    except OSError:
        return set()


def device_names(roots=(USB, HID)):
    """The modalias of each USB interface and HID device present."""
    out = []
    for root in roots:
        try:
            found = list(Path(root).iterdir())
        except OSError:
            continue
        for d in found:
            try:
                out.append((d / 'modalias').read_text().strip())
            except OSError:
                continue
    return out


def is_loaded(name, loaded):
    """A DKMS package's module among the loaded ones: its own name, or one of its parts (« xone » → xone_gip…)."""
    name = str(name).replace('-', '_')
    return any(m == name or m.startswith(name + '_') for m in loaded)


def note_seen(seen, now=None, loaded=None):
    """{driver: epoch}: the known drivers loaded now, added to those seen lately; older ones are forgotten."""
    now = int(time.time() if now is None else now)
    loaded = loaded_modules() if loaded is None else loaded
    kept = {k: int(v) for k, v in (seen if isinstance(seen, dict) else {}).items()
            if isinstance(v, (int, float)) and now - v < SEEN_KEEP_S}
    kept.update({name: now for name in DEVICES if is_loaded(name, loaded)})
    return kept


def used(names, seen=None, loaded=None, devices=None):
    """Among `names`, the drivers this console uses: loaded now or lately, or with a device of theirs present — and every
    driver that is not one of the known controllers' (DEVICES), whose use cannot be told."""
    loaded = loaded_modules() if loaded is None else loaded
    devices = device_names() if devices is None else devices
    seen = note_seen(seen, loaded=loaded)
    return sorted(n for n in set(names) if n not in DEVICES or is_loaded(n, loaded) or n in seen
                  or any(DEVICES[n].match(d) for d in devices))
