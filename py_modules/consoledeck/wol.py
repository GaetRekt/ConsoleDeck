"""Wake on LAN for the wired connection: magic packet only, kept by NetworkManager across reboots.

Three layers must agree: NetworkManager's connection setting (applied by NetworkManager at each connection), the
driver's own setting (ethtool), and the device's permission to wake the machine (sysfs). Waking from a full power-off
also needs the firmware's option (« Wake on LAN » / « PCIe PME » in the BIOS), which nothing here can change.

The switch is offered only when something can set the card: NetworkManager holds the connection, or ethtool
reads the card and the card supports the magic packet. Otherwise `reason` says why, as a code the panel words:
'no_wired' (no wired connection up), 'no_magic' (the card cannot wake on a magic packet), 'no_tool' (neither
NetworkManager nor ethtool can set it — systemd-networkd, say).
"""
import ipaddress
import os
import socket
import shutil
import time
from pathlib import Path

from . import proc
from .i18n import colon, tr

NET = Path('/sys/class/net')
# found where each system puts them (Fedora before its bin/sbin merge keeps ethtool and ip in /usr/sbin)
_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'


def tool(name):
    return shutil.which(name, path=_PATH) or f'/usr/bin/{name}'


ETHTOOL = tool('ethtool')
NMCLI = tool('nmcli')
IP = tool('ip')


def _run(cmd, timeout=20):
    """(returncode, stdout, stderr) of a command, never raising (proc.run), with this module's default delay."""
    return proc.run(cmd, env=None, timeout=timeout)


def wired_device(net=NET):
    """The first physical Ethernet device that is up (enp4s0 on a BC-250)."""
    for dev in sorted(Path(net).iterdir()):
        if not (dev / 'device').exists() or (dev / 'wireless').exists():
            continue
        try:
            if (dev / 'type').read_text().strip() == '1' and (dev / 'operstate').read_text().strip() == 'up':
                return dev.name
        except OSError:
            continue
    return ''


def connection_of(device, run=_run):
    code, out, _ = run([NMCLI, '-t', '-f', 'NAME,DEVICE', 'connection', 'show', '--active'])
    for line in out.splitlines() if code == 0 else []:
        name, _, dev = line.rpartition(':')
        if dev == device:
            return name.replace('\\:', ':')
    return ''


def settable(connection, ethtool_ok, supports):
    """('', True) when something can set the card, else (reason code, False)."""
    if ethtool_ok and 'g' not in supports:
        return 'no_magic', False
    if not ethtool_ok and not connection:
        return 'no_tool', False
    return '', True


def state(run=_run, net=NET, exists=os.path.exists):
    device = wired_device(net)
    if not device:
        return {'available': False, 'settable': False, 'reason': 'no_wired'}
    base = Path(net) / device
    mac = (base / 'address').read_text().strip() if (base / 'address').exists() else ''
    connection = connection_of(device, run) if exists(NMCLI) else ''
    code, out, _ = run([NMCLI, '-g', '802-3-ethernet.wake-on-lan', 'connection', 'show', connection]) if connection else (1, '', '')
    nm = out.strip() if code == 0 else ''
    code, out, _ = run([ETHTOOL, device]) if exists(ETHTOOL) else (1, '', '')
    ethtool_ok = code == 0
    driver = supports = ''
    for line in out.splitlines() if ethtool_ok else []:
        line = line.strip()
        if line.startswith('Supports Wake-on:'):
            supports = line.split(':', 1)[1].strip()
        elif line.startswith('Wake-on:'):
            driver = line.split(':', 1)[1].strip()
    try:
        wakeup = (base / 'device' / 'power' / 'wakeup').read_text().strip()
    except OSError:
        wakeup = ''
    reason, can = settable(connection, ethtool_ok, supports)
    enabled = ((not connection or 'magic' in nm) and (not ethtool_ok or 'g' in driver)
               and (connection or ethtool_ok) and wakeup in ('enabled', ''))
    return {'available': True, 'settable': can, 'reason': reason, 'device': device, 'mac': mac,
            'connection': connection, 'nm': nm, 'driver': driver, 'supports': supports, 'ethtool': ethtool_ok,
            'wakeup': wakeup, 'addresses': addresses(device, run), 'enabled': bool(enabled)}


class Cached:
    """the state as the panel shows it, kept rather than asked again at each look of the panel (nmcli, ethtool and
    ip, three processes every 15 s). It changes by the switch of the panel, which puts the new state here; it is read
    again when the wired card changes (a cable, read from sysfs, no process) and otherwise after `keep` seconds, for a
    change made outside ConsoleDeck."""

    def __init__(self, keep=300, read=None, device=None, clock=time.monotonic):
        self.keep, self.clock = keep, clock
        self.read, self.device = read or state, device or wired_device
        self.value, self.at, self.card = None, 0.0, None

    def get(self):
        card = self.device()
        if self.value is None or card != self.card or self.clock() - self.at >= self.keep:
            self.put(self.read(), card)
        return self.value

    def put(self, value, card=None):
        self.value, self.at = value, self.clock()
        self.card = card if card is not None else (value or {}).get('device', '')

    def forget(self):
        self.value = None


def addresses(device, run=_run):
    code, out, _ = run([IP, '-4', '-o', 'addr', 'show', 'dev', device])
    rows = []
    for line in out.splitlines() if code == 0 else []:
        parts = line.split()
        if 'inet' in parts:
            cidr = parts[parts.index('inet') + 1]
            try:
                iface = ipaddress.ip_interface(cidr)
                rows.append({'ip': str(iface.ip), 'broadcast': str(iface.network.broadcast_address)})
            except ValueError:
                continue
    return rows


REASONS = {
    'no_wired': ('Aucune connexion filaire active.', 'No active wired connection.'),
    'no_magic': ('La carte réseau ne sait pas se réveiller par paquet magique.', 'The network card cannot wake on a magic packet.'),
    'no_tool': ('Ni NetworkManager ni ethtool ne peuvent régler cette carte.', 'Neither NetworkManager nor ethtool can set this card.'),
}


def enable(on=True, run=_run, net=NET, exists=os.path.exists):
    current = state(run, net, exists)
    if not current.get('available') or not current.get('settable'):
        return {'ok': False, 'error': tr(*REASONS.get(current.get('reason'), ('indisponible', 'unavailable')))}
    device, connection = current['device'], current['connection']
    steps = []
    if connection:
        steps.append([NMCLI, 'connection', 'modify', connection, '802-3-ethernet.wake-on-lan', 'magic' if on else 'default'])
    if current.get('ethtool'):
        steps.append([ETHTOOL, '-s', device, 'wol', 'g' if on else 'd'])
    for cmd in steps:
        code, _, err = run(cmd)
        if code != 0:
            return {'ok': False, 'error': f'{cmd[0].rsplit("/", 1)[-1]}{colon()}{(err or tr("refusé", "refused")).strip()[:200]}'}
    wakeup = Path(net) / device / 'device' / 'power' / 'wakeup'
    try:
        if wakeup.exists():
            wakeup.write_text('enabled' if on else 'disabled')
    except OSError as exc:
        return {'ok': False, 'error': tr('réveil du périphérique', 'device wake-up') + f'{colon()}{exc}'}
    return {'ok': True, 'state': state(run, net, exists)}


def magic_packet(mac):
    raw = bytes.fromhex(mac.replace(':', '').replace('-', ''))
    if len(raw) != 6:
        raise ValueError('invalid MAC address')
    return b'\xff' * 6 + raw * 16


def send(mac, broadcast='255.255.255.255', port=9):
    """Sends a magic packet (used to wake another console of the house from this one)."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        s.sendto(magic_packet(mac), (broadcast, port))
    return {'ok': True}


__all__ = ['REASONS', 'Cached', 'enable', 'magic_packet', 'send', 'settable', 'state', 'wired_device']
