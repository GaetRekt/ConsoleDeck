"""Small helpers shared by the backend modules: a command run without a shell, a systemctl call as the console's user,
a sysfs-style file read, and the one way to write a file (write_whole). The others each return a plain value instead of raising, so a missing program or file is just an
empty answer for the caller."""
import os
import subprocess
import tempfile
from pathlib import Path

SYSTEMCTL = '/usr/bin/systemctl'


def run(argv, env=None, timeout=20):
    """(returncode, stdout, stderr) of `argv`; (-1, '', why) when it could not run or took longer than `timeout`."""
    try:
        r = subprocess.run(argv, capture_output=True, text=True, timeout=timeout, env=env, stdin=subprocess.DEVNULL)
        return r.returncode, r.stdout, r.stderr
    except (OSError, subprocess.SubprocessError) as exc:
        return -1, '', str(exc)


def user_systemctl(account, args, run, exists):
    """`systemctl --user <args>` as the console's user (runuser with its session's environment)."""
    from . import updates           # imported here: updates runs its commands through this module
    built = updates.as_user(account, [SYSTEMCTL, '--user', *args], exists)
    if not built:
        return -1, '', 'runuser'
    return run(built[0], env=built[1])


def read_text(path):
    """A small file's text, stripped; '' when it cannot be read."""
    try:
        return Path(path).read_text().strip()
    except OSError:
        return ''


def write_whole(path, data, mode=0o644, owner=None, times=None):
    """`data` (str or bytes) written whole beside `path`, then put in its place. Raises OSError.

    The backend is root and the folder may be the console's user's: the name beside is drawn at random and made new (a link
    planted there is never followed), and the file's rights and owner are set on the file held open, never by its name.
    `owner`: (uid, gid); without it, a file written by root goes to the owner of its folder. `times`: os.utime's `ns`."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name + '.', suffix='.tmp')
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(data.encode('utf-8') if isinstance(data, str) else data)
            f.flush()
            if owner is None and os.geteuid() == 0:
                folder = os.stat(path.parent)
                owner = (folder.st_uid, folder.st_gid)
            if owner is not None:
                try:
                    os.fchown(f.fileno(), *owner)
                except OSError:
                    pass
            os.fchmod(f.fileno(), mode)
            if times is not None:
                os.utime(f.fileno(), ns=times)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


__all__ = ['SYSTEMCTL', 'read_text', 'run', 'user_systemctl', 'write_whole']
