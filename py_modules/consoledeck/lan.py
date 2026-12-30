"""« Réseau local seulement » (on by default): the phone's port (the web remote, 8795) answers only an address of
the sub-network of a physical interface of the console, ethernet or wifi — never one reached through a VPN. A private
address alone is not enough: WireGuard, NetBird, Tailscale or an OpenVPN tunnel hand out addresses of 10/8, 100.64/10 or
172.16/12 too, and those reach the console through `wg0`, `wt0`, `tun0`…

An interface counts as physical when the kernel gives it a device (/sys/class/net/<name>/device), its type is Ethernet
(1, which wifi is too), and its name is not one of a tunnel, a bridge or a container. Its networks are read with the
standard library only: IPv4 by the SIOCGIFADDR and SIOCGIFNETMASK ioctls, IPv6 from /proc/net/if_inet6. They are read
again every 15 s at most, so a cable plugged later or a new wifi network counts within seconds. The console itself
(loopback) is always answered.
"""
import fcntl
import ipaddress
import socket
import struct
import time
from pathlib import Path

SYS_NET = Path('/sys/class/net')
IF_INET6 = Path('/proc/net/if_inet6')
VIRTUAL = ('lo', 'wg', 'wt', 'tun', 'tap', 'nb', 'netbird', 'tailscale', 'ts', 'zt', 'docker', 'br-', 'veth', 'virbr', 'vnet',
           'ppp', 'ipsec', 'vti', 'gre', 'sit', 'ip6tnl', 'dummy', 'podman', 'cni', 'flannel', 'lxc', 'vboxnet', 'vmnet')
LOOPBACK = (ipaddress.ip_network('127.0.0.0/8'), ipaddress.ip_network('::1/128'))
SIOCGIFADDR, SIOCGIFNETMASK = 0x8915, 0x891b
TTL_S = 15


def physical(name, sys_net=SYS_NET):
    """An ethernet or wifi interface: a device of its own, type 1, not a tunnel's or a bridge's name."""
    if not name or name.startswith(VIRTUAL):
        return False
    base = Path(sys_net) / name
    try:
        return (base / 'device').exists() and (base / 'type').read_text().strip() == '1'
    except OSError:
        return False


def _ioctl_v4(name):
    """(address, netmask) of an interface, IPv4; None when it has none."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        req = struct.pack('256s', name.encode()[:15])
        addr = socket.inet_ntoa(fcntl.ioctl(s.fileno(), SIOCGIFADDR, req)[20:24])
        mask = socket.inet_ntoa(fcntl.ioctl(s.fileno(), SIOCGIFNETMASK, req)[20:24])
        return addr, mask
    except OSError:
        return None
    finally:
        s.close()


def _names():
    try:
        return [n for _, n in socket.if_nameindex()]
    except OSError:
        return []


def ipv6_rows(path=IF_INET6):
    """[(name, network)] from /proc/net/if_inet6 (address, index, prefix length, scope, flags, name)."""
    out = []
    try:
        lines = Path(path).read_text().splitlines()
    except OSError:
        return out
    for line in lines:
        parts = line.split()
        if len(parts) < 6 or len(parts[0]) != 32:
            continue
        try:
            addr = ipaddress.IPv6Address(int(parts[0], 16))
            out.append((parts[5], ipaddress.ip_network(f'{addr}/{int(parts[2], 16)}', strict=False)))
        except ValueError:
            continue
    return out


def local_networks(names=_names, v4=_ioctl_v4, v6=ipv6_rows, is_physical=physical):
    """The networks of the console's physical interfaces."""
    out = []
    for name in names():
        if not is_physical(name):
            continue
        got = v4(name)
        if got:
            try:
                out.append(ipaddress.ip_network(f'{got[0]}/{got[1]}', strict=False))
            except ValueError:
                pass
    for name, net in v6():
        if is_physical(name):
            out.append(net)
    return out


def in_networks(address, networks):
    """Whether `address` (an IPv4-mapped IPv6 counts as its IPv4) is the console itself or in one of `networks`."""
    try:
        ip = ipaddress.ip_address(str(address).split('%', 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    if any(ip in net for net in LOOPBACK if net.version == ip.version):
        return True
    return any(ip in net for net in networks if net.version == ip.version)


class LanOnly:
    """The networks, read again every `ttl` seconds at most."""

    def __init__(self, read=local_networks, clock=time.monotonic, ttl=TTL_S):
        self.read, self.clock, self.ttl = read, clock, ttl
        self.networks, self.at = [], None

    def allows(self, address):
        now = self.clock()
        if self.at is None or now - self.at >= self.ttl:
            try:
                self.networks = list(self.read())
            except OSError:
                self.networks = []
            self.at = now
        return in_networks(address, self.networks)


__all__ = ['LanOnly', 'in_networks', 'ipv6_rows', 'local_networks', 'physical']
