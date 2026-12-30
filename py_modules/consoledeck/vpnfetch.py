"""A step of the upgrade unit (VPN page): one official binary from its GitHub release, checked, then installed.

Run as root by runner.py, `python3 -I vpnfetch.py <netbird|pangolin|netbird-service> <arch>`: the standard library only.

- netbird: the latest release of netbirdio/netbird; `netbird_<v>_linux_<arch>.tar.gz` is checked against the SHA-256 of
  `netbird_<v>_checksums.txt` (and against the one GitHub gives for the asset when it gives one); only the member
  `netbird` of the archive is taken. /usr/local/bin/netbird.
- pangolin: the latest release of fosrl/cli; `pangolin-cli_linux_<arch>` is checked against the SHA-256 GitHub gives for
  the asset — the project publishes no checksums file, its own install script checks this same value. Refused when
  there is none. /usr/local/bin/pangolin.
- netbird-service: `netbird service install` when no unit exists yet, then the service is started.

A file that does not match is never installed. The binary is written beside its place and renamed over it in one step.
"""
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import urllib.request

API = 'https://api.github.com/repos/{repo}/releases/latest'
REPOS = {'netbird': 'netbirdio/netbird', 'pangolin': 'fosrl/cli'}
DEST = {'netbird': '/usr/local/bin/netbird', 'pangolin': '/usr/local/bin/pangolin'}
MAX_DOWNLOAD = 200 * 1024 * 1024
AGENT = 'ConsoleDeck (VPN page)'


def say(text):
    sys.stdout.write(text + '\n')
    sys.stdout.flush()


def get(url, limit=MAX_DOWNLOAD, opener=urllib.request.urlopen):
    if not url.startswith('https://'):
        raise ValueError('https only')
    request = urllib.request.Request(url, headers={'User-Agent': AGENT, 'Accept': 'application/octet-stream, application/json'})
    with opener(request, timeout=120) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise ValueError('too large')
    return data


def asset(release, name):
    """{url, digest} of one asset of a release (GitHub's JSON); None when it is not there."""
    for a in release.get('assets') or []:
        if a.get('name') == name:
            digest = str(a.get('digest') or '')
            return {'url': str(a.get('browser_download_url') or ''), 'sha256': digest[7:].lower() if digest.startswith('sha256:') else ''}
    return None


def checksum_for(text, name):
    """The SHA-256 a checksums file (`<sha>  <name>` lines) gives for `name`; '' when none."""
    for line in text.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[1].lstrip('*') == name and len(parts[0]) == 64:
            return parts[0].lower()
    return ''


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def netbird_member(archive):
    """The bytes of the member `netbird` of the archive: a plain file, nothing else is read."""
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as tar:
        for member in tar.getmembers():
            if member.name in ('netbird', './netbird') and member.isreg():
                return tar.extractfile(member).read()
    raise ValueError('no netbird in the archive')


def install(data, dest):
    """Writes the binary beside its place (0700 while written), then 0755 and renamed over it."""
    folder = os.path.dirname(dest)
    os.makedirs(folder, exist_ok=True)
    tmp = os.path.join(folder, f'.{os.path.basename(dest)}.consoledeck')
    try:
        os.unlink(tmp)
    except OSError:
        pass
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o700)
    with os.fdopen(fd, 'wb') as f:
        f.write(data)
    os.chmod(tmp, 0o755)
    os.replace(tmp, dest)


def fetch_netbird(arch, fetch=get, dest=DEST['netbird']):
    release = json.loads(fetch(API.format(repo=REPOS['netbird']), 2 * 1024 * 1024))
    version = str(release.get('tag_name') or '').lstrip('v')
    name, sums = f'netbird_{version}_linux_{arch}.tar.gz', f'netbird_{version}_checksums.txt'
    archive, checksums = asset(release, name), asset(release, sums)
    if not version or not archive or not checksums:
        raise ValueError(f'release {version or "?"}: {name} or its checksums are missing')
    expected = checksum_for(fetch(checksums['url'], 1024 * 1024).decode('utf-8', 'replace'), name)
    if not expected:
        raise ValueError(f'{name} is not in {sums}')
    data = fetch(archive['url'])
    got = sha256(data)
    if got != expected or (archive['sha256'] and got != archive['sha256']):
        raise ValueError(f'checksum mismatch for {name}: expected {expected}, got {got}')
    say(f'netbird {version}: sha256 {got} checked')
    install(netbird_member(data), dest)
    say(f'installed {dest}')


def fetch_pangolin(arch, fetch=get, dest=DEST['pangolin']):
    release = json.loads(fetch(API.format(repo=REPOS['pangolin']), 2 * 1024 * 1024))
    version = str(release.get('tag_name') or '')
    name = f'pangolin-cli_linux_{arch}'
    binary = asset(release, name)
    if not binary:
        raise ValueError(f'release {version or "?"}: {name} is missing')
    if not binary['sha256']:
        raise ValueError(f'release {version}: GitHub gives no SHA-256 for {name}; nothing installed')
    data = fetch(binary['url'])
    got = sha256(data)
    if got != binary['sha256']:
        raise ValueError(f'checksum mismatch for {name}: expected {binary["sha256"]}, got {got}')
    say(f'pangolin {version}: sha256 {got} checked')
    install(data, dest)
    say(f'installed {dest}')


def netbird_service(run=subprocess.call, exists=os.path.exists):
    binary = next((b for b in ('/usr/bin/netbird', '/usr/local/bin/netbird') if exists(b)), '')
    if not binary:
        raise ValueError('netbird is not installed')
    units = ('/etc/systemd/system/netbird.service', '/usr/lib/systemd/system/netbird.service', '/lib/systemd/system/netbird.service')
    if not any(exists(u) for u in units):
        if run([binary, 'service', 'install'], stdin=subprocess.DEVNULL) != 0:
            raise ValueError('netbird service install failed')
    systemctl = shutil.which('systemctl', path='/usr/bin:/bin') or '/usr/bin/systemctl'
    if run([systemctl, 'start', 'netbird.service'], stdin=subprocess.DEVNULL) != 0:
        raise ValueError('the netbird service did not start')
    say('netbird service ready')


def main(argv):
    what, arch = (argv[1:] + ['', ''])[:2]
    if arch not in ('amd64', 'arm64', 'arm32'):
        say(f'unknown architecture: {arch}')
        return 2
    try:
        if what == 'netbird':
            fetch_netbird(arch)
        elif what == 'pangolin':
            fetch_pangolin(arch)
        elif what == 'netbird-service':
            netbird_service()
        else:
            say(f'unknown step: {what}')
            return 2
    except Exception as exc:      # noqa: BLE001 — said in the log, the step fails
        say(f'{what}: {type(exc).__name__}: {exc}')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
