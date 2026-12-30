"""The console's name on the network (its hostname): read, and changed by the player from « Paramètres › Système ».

A change goes through systemd (`hostnamectl hostname`, static and transient at once), then the line of /etc/hosts that
names the console takes the new name (the file copied first, `hosts.bak-AAAAMMJJ`), then Avahi announces it on the local
network (`<name>.local`) without being restarted. Nothing restarts: neither Steam nor the console. What reads the name
only when it starts (Sunshine's name for Moonlight, a game's own copy of it) takes the new one at its next start.
"""
import os
import re
import shutil
import socket
import time
from pathlib import Path

from . import proc

HOSTNAMECTL = '/usr/bin/hostnamectl'
AVAHI_SET = '/usr/bin/avahi-set-host-name'
HOSTS = Path('/etc/hosts')
HOSTNAME = Path('/etc/hostname')
# one label of a network name: letters a to z, digits, hyphens inside, 63 characters at most
_NAME = re.compile(r'^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$')


def valid(name):
    return isinstance(name, str) and bool(_NAME.match(name))


def current(path=HOSTNAME):
    """The console's name: /etc/hostname, else what the kernel says."""
    try:
        name = Path(path).read_text().strip()
    except OSError:
        name = ''
    return name or socket.gethostname()


def hosts_renamed(text, old, new):
    """/etc/hosts with `old` replaced by `new` as a whole name (also in `old.local`-style names) on its lines that are not
    comments; (text, changed)."""
    if not old or old == new:
        return text, False
    word = re.compile(rf'(?<![\w.-]){re.escape(old)}(?=$|[\s.])')
    out, changed = [], False
    for line in text.splitlines(keepends=True):
        body, sep, comment = line.partition('#')
        fixed = word.sub(new, body)
        changed = changed or fixed != body
        out.append(fixed + sep + comment)
    return ''.join(out), changed


def _copy_beside(path, now=None):
    stamp = time.localtime(now if now is not None else time.time())
    copy = Path(f'{path}.bak-{time.strftime("%Y%m%d", stamp)}')
    if copy.exists():
        copy = Path(f'{copy}-{time.strftime("%H%M%S", stamp)}')
    shutil.copy2(path, copy)
    return copy


def rename(new, run=proc.run, hosts=HOSTS, hostname=HOSTNAME, exists=os.path.exists, now=None):
    """The console named `new`. {'ok', 'old', 'new', 'changed', 'hosts', 'hosts_backup', 'avahi'} — `avahi` None when
    Avahi is not there; {'ok': False, 'error': 'invalid' | 'hostnamectl'} when nothing changed."""
    new = (new or '').strip().lower()
    if not valid(new):
        return {'ok': False, 'error': 'invalid'}
    old = current(hostname)
    if old == new:
        return {'ok': True, 'old': old, 'new': new, 'changed': False, 'hosts': False, 'hosts_backup': '', 'avahi': None}
    code, _, err = run([HOSTNAMECTL, 'hostname', new], timeout=20)
    if code != 0:
        return {'ok': False, 'error': 'hostnamectl', 'detail': (err or '').strip()[-300:]}
    result = {'ok': True, 'old': old, 'new': new, 'changed': True, 'hosts': False, 'hosts_backup': '', 'avahi': None}
    try:
        text = Path(hosts).read_text()
        fixed, changed = hosts_renamed(text, old, new)
        if changed:
            result['hosts_backup'] = str(_copy_beside(hosts, now))
            tmp = Path(hosts).with_name(f'.{Path(hosts).name}.consoledeck')
            tmp.write_text(fixed)
            st = Path(hosts).stat()
            os.chmod(tmp, st.st_mode & 0o7777)
            os.replace(tmp, hosts)
            result['hosts'] = True
    except OSError as e:
        result['hosts_error'] = str(e)
    if exists(AVAHI_SET):
        code, _, _ = run([AVAHI_SET, new], timeout=20)
        result['avahi'] = code == 0
    return result


__all__ = ['current', 'hosts_renamed', 'rename', 'valid']
