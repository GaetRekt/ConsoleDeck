"""Which system runs the console, and so which engine updates it.

Read from /etc/os-release (ID, ID_LIKE, VARIANT_ID, NAME), then checked against what is really on the disk:

- **pacman**: Arch and CachyOS (and what declares itself like Arch), with a writable /usr, never SteamOS;
- **rpm-ostree**: Bazzite and Fedora Atomic (VARIANT_ID holding « atomic », or an ostree system with rpm-ostree): the
  system is an image, a new one is staged and only a reboot brings it, every time;
- **steamos**: SteamOS updates itself (Settings › System); nothing of the system is run here, Flatpak only;
- **none**: anything else (Ubuntu, Debian…): Flatpak only.

pacman is never chosen outside Arch/CachyOS, nor on SteamOS (Arch-based, but an image of Valve's with a read-only root).
"""
import os
import shlex
from pathlib import Path

OS_RELEASE = Path('/etc/os-release')
# Arch-based systems whose root is an image: pacman must not touch them.
ARCH_IMAGES = {'steamos', 'chimeraos', 'holoiso', 'steamfork'}
SYSTEM_ENGINES = ('pacman', 'rpm-ostree')       # the engines that update the system itself


def read_os_release(path=OS_RELEASE):
    """The os-release keys, values unquoted; {} when unreadable."""
    out = {}
    try:
        text = Path(path).read_text(encoding='utf-8', errors='replace')
    except OSError:
        return out
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        key, _, value = line.partition('=')
        try:
            parts = shlex.split(value)
            value = parts[0] if parts else ''
        except ValueError:
            value = value.strip('"\'')
        out[key.strip()] = value
    return out


def usr_read_only(usr='/usr'):
    try:
        return bool(os.statvfs(usr).f_flag & os.ST_RDONLY)
    except (OSError, AttributeError):
        return False


def choose_engine(info, has, read_only):
    """(engine, note) from the os-release keys; `has(path)` says whether a file exists, `read_only` whether /usr is.
    note: '' or 'read_only' (an Arch-like system whose root cannot be written)."""
    ident = (info.get('ID') or '').lower()
    like = set((info.get('ID_LIKE') or '').lower().split())
    variant = (info.get('VARIANT_ID') or '').lower()
    family = {ident} | like
    if ident == 'steamos' or 'steamos' in like:
        return 'steamos', ''
    atomic = 'atomic' in variant or ident == 'bazzite' or has('/run/ostree-booted')
    if atomic:
        return ('rpm-ostree', '') if has('/usr/bin/rpm-ostree') else ('none', '')
    if ident in ('arch', 'cachyos') or 'arch' in family:
        if ident in ARCH_IMAGES or read_only:
            return 'none', 'read_only'
        if not has('/usr/bin/pacman'):
            return 'none', ''
        return 'pacman', ''
    return 'none', ''


# Boards whose graphics chip offers no video encoder a program can use: the BC-250 (AMD, 1002:13fe). Seen on one: the VA-API
# driver does not start and Vulkan lists no video extension, so what compresses a video there is the processor.
NO_VIDEO_ENCODER = (('0x1002', '0x13fe'),)


def video_encoder(drm='/sys/class/drm'):
    """False when the console's graphics chip is known to have no usable video encoder; None when it is not known (nothing
    is then said)."""
    for card in sorted(Path(drm).glob('card[0-9]*')):
        try:
            ids = tuple((card / 'device' / name).read_text().strip().lower() for name in ('vendor', 'device'))
        except OSError:
            continue
        if ids in NO_VIDEO_ENCODER:
            return False
    return None


def detect(os_release=OS_RELEASE, root='/', read_only=None):
    """{id, like, variant, name, engine, note} for the system in place."""
    info = read_os_release(os_release)
    base = Path(root)

    def has(path):
        return (base / path.lstrip('/')).exists()
    if read_only is None:
        read_only = usr_read_only(str(base / 'usr'))
    engine, note = choose_engine(info, has, read_only)
    return {'id': info.get('ID', ''), 'like': info.get('ID_LIKE', ''), 'variant': info.get('VARIANT_ID', ''),
            'name': info.get('NAME') or info.get('PRETTY_NAME') or info.get('ID') or 'Linux',
            'version': info.get('VERSION_ID', ''), 'engine': engine, 'note': note}


__all__ = ['ARCH_IMAGES', 'SYSTEM_ENGINES', 'choose_engine', 'detect', 'read_os_release', 'usr_read_only', 'video_encoder']
