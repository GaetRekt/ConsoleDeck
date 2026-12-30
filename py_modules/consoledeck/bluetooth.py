"""The Bluetooth of the console, read only, for the hub « Paramètres › Manettes et Bluetooth ».

Steam's new client gives the plugins no Bluetooth (no `SteamClient.System.Bluetooth`, no store found): `bluetoothctl`
answers instead — `show` (an adapter, powered or not), `devices Paired` (`paired-devices` on an older BlueZ), `info <address>`
(connected, battery). Lists of arguments, no shell, LC_ALL=C, a short delay for each call.

BlueZ's service not running (a BC-250 an adapter, `bluetooth.service` inactive) is said as it is, without
calling bluetoothctl, which would wait for it. Nothing is ever written: no power switch (it would cut the wireless controllers), no
pairing (Steam's page does it). A device's hardware address never leaves this module: the frontend gets an opaque index in
its place. Its name is private (it may carry a person's name): shown on the console's screen only, blurred in every capture,
never written in a document nor a log.
"""
import os
import re

from . import proc

BLUETOOTHCTL = '/usr/bin/bluetoothctl'
SYSTEMCTL = '/usr/bin/systemctl'
ADAPTERS = '/sys/class/bluetooth'
TIMEOUT_S = 5
ADDRESS = re.compile(r'([0-9A-F]{2}(?::[0-9A-F]{2}){5})', re.I)


ENV = {'PATH': '/usr/bin:/bin', 'LC_ALL': 'C', 'LANG': 'C'}


def _run(argv, timeout=TIMEOUT_S):
    """A Bluetooth tool in a plain environment (its words in English, whatever the console's language) through proc.run;
    -2 when it did not answer in time (BlueZ stopped), so that the page can say so."""
    code, out, err = proc.run(argv, env=ENV, timeout=timeout)
    if code == -1 and 'timed out' in err:
        return -2, '', 'timeout'
    return code, out, err


def parse_show(out):
    """`bluetoothctl show`: None without an adapter, else {'powered': bool}."""
    text = out or ''
    if not re.search(r'^Controller\s+' + ADDRESS.pattern, text, re.M | re.I):
        return None
    m = re.search(r'^\s*Powered:\s*(yes|no)\s*$', text, re.M | re.I)
    return {'powered': bool(m and m.group(1).lower() == 'yes')}


def parse_devices(out):
    """`bluetoothctl devices Paired`: [(address, name)] in the order given."""
    found = []
    for line in (out or '').splitlines():
        m = re.match(r'^\s*Device\s+' + ADDRESS.pattern + r'\s*(.*)$', line, re.I)
        if m:
            found.append((m.group(1).upper(), m.group(2).strip()))
    return found


def parse_info(out):
    """`bluetoothctl info <address>`: {'connected': bool, 'battery': int | None, 'icon': str}."""
    text = out or ''
    connected = re.search(r'^\s*Connected:\s*(yes|no)\s*$', text, re.M | re.I)
    battery = re.search(r'^\s*Battery Percentage:\s*0x[0-9a-f]+\s*\((\d+)\)', text, re.M | re.I)
    icon = re.search(r'^\s*Icon:\s*(\S+)', text, re.M)
    level = int(battery.group(1)) if battery else None
    return {'connected': bool(connected and connected.group(1).lower() == 'yes'),
            'battery': level if level is not None and 0 <= level <= 100 else None,
            'icon': icon.group(1) if icon else ''}


def kind_of(icon):
    """BlueZ's icon name as a kind the page words: a controller, headphones, a keyboard or a mouse, something else."""
    icon = (icon or '').lower()
    if 'gaming' in icon or 'joystick' in icon or 'gamepad' in icon:
        return 'controller'
    if 'audio' in icon or 'headset' in icon or 'headphone' in icon or 'speaker' in icon:
        return 'audio'
    if 'keyboard' in icon or 'mouse' in icon or 'input' in icon:
        return 'input'
    return 'other'


def adapters(root=ADAPTERS):
    """The Bluetooth adapters the kernel knows (hci0…), without asking BlueZ."""
    try:
        return sorted(n for n in os.listdir(root) if n.startswith('hci'))
    except OSError:
        return []


def overview(run=_run, exists=os.path.exists, found=adapters):
    """{'present': False} without an adapter or bluetoothctl; {'present': True, 'service': False} when BlueZ's service is
    not running (bluetoothctl would wait for it forever: seen on a BC-250); else {'present': True,
    'powered', 'devices': [{'id', 'name', 'kind', 'connected', 'battery'}]} — `id` is an index, never the address.
    {'present': True, 'error': 'timeout'} when BlueZ does not answer in time."""
    if not found() or not exists(BLUETOOTHCTL):
        return {'present': False}
    if exists(SYSTEMCTL) and run([SYSTEMCTL, 'is-active', '--quiet', 'bluetooth.service'])[0] != 0:
        return {'present': True, 'service': False}
    code, out, err = run([BLUETOOTHCTL, 'show'])
    if code == -2:
        return {'present': True, 'error': 'timeout'}
    shown = parse_show(out) if code == 0 else None
    if shown is None:
        return {'present': False}
    code, out, _ = run([BLUETOOTHCTL, 'devices', 'Paired'])
    paired = parse_devices(out) if code == 0 else []
    if code != 0 or (not paired and 'Invalid command' in (out or '')):
        code, out, _ = run([BLUETOOTHCTL, 'paired-devices'])
        paired = parse_devices(out) if code == 0 else []
    devices = []
    for i, (address, name) in enumerate(paired[:16]):
        code, out, _ = run([BLUETOOTHCTL, 'info', address])
        info = parse_info(out) if code == 0 else {'connected': False, 'battery': None, 'icon': ''}
        devices.append({'id': i, 'name': name[:60], 'kind': kind_of(info['icon']), 'connected': info['connected'], 'battery': info['battery']})
    return {'present': True, 'powered': shown['powered'], 'devices': devices}


# ---- the controllers the kernel sees ------------------------------------------------------------
# Steam lists a controller made by a program (the phone's remote, a remote input tool: a « Microsoft X-Box 360 pad » on
# uinput) like a wired one: « Xbox 360 Controller · USB ». The kernel knows: such a device lives under /devices/virtual.
# Only the vendor and product numbers leave this function (no name, no path, no serial), grouped: a pair is virtual when
# every joystick the kernel has with it is virtual. Steam's own virtual pads (Valve 28de:11ff, its Steam Input outputs) are
# left out: Steam never lists them as controllers.

INPUTS = '/sys/class/input'
STEAM_VIRTUAL = (0x28DE, 0x11FF)


def _hex(path):
    try:
        with open(path, encoding='ascii') as f:
            return int(f.read().strip(), 16)
    except (OSError, ValueError):
        return None


def pads(root=INPUTS, listdir=os.listdir, realpath=os.path.realpath, read=_hex):
    """[{'vendor': int, 'product': int, 'virtual': bool}] for the joysticks of the kernel (`js*`), one per pair."""
    seen = {}
    try:
        names = sorted(n for n in listdir(root) if n.startswith('js'))
    except OSError:
        return []
    for name in names:
        dev = os.path.join(root, name, 'device')
        vendor, product = read(os.path.join(dev, 'id', 'vendor')), read(os.path.join(dev, 'id', 'product'))
        if vendor is None or product is None or (vendor, product) == STEAM_VIRTUAL:
            continue
        virtual = '/devices/virtual/' in realpath(dev)
        seen[(vendor, product)] = seen.get((vendor, product), True) and virtual
    return [{'vendor': v, 'product': p, 'virtual': virt} for (v, p), virt in sorted(seen.items())]
