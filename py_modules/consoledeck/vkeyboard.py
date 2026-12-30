"""A minimal virtual keyboard for the web remote: one key, Left Shift, to close Steam's screen saver.

Seen on a BC-250 : Steam's screen saver goes away on a real input only. No function of Steam closes it
(its modules offer ResetIdleState, which is the « Away » state of the friends list, and ForceScreensaver, which starts it),
and the remote's presses go through Steam's interface, which the screen saver does not count. So, while the remote is on
— and only then — ConsoleDeck (root) creates a uinput device of the keyboard kind (EV_KEY) that declares one key,
KEY_LEFTSHIFT, named « ConsoleDeck remote wake ». When a command of the remote arrives while the screen saver shows, it
types Shift (down, SYN, up, SYN) and that command does nothing else. It is not a controller: Steam sees no extra player,
and Shift alone types nothing anywhere. It is destroyed when the remote is turned off and when the plugin unloads.

The structures of <linux/uinput.h> and <linux/input.h> are written here with struct (standard library only); the device is
set up with UI_DEV_SETUP, else with the older uinput_user_dev written to the device (kernels before 4.5).
"""
import fcntl
import os
import struct

UINPUT = '/dev/uinput'
NAME = b'ConsoleDeck remote wake'
EV_SYN, EV_KEY = 0x00, 0x01
SYN_REPORT = 0
KEY_LEFTSHIFT = 42
BUS_VIRTUAL = 0x06
UINPUT_MAX_NAME_SIZE = 80
ABS_CNT = 64


def _ioc(direction, kind, nr, size):
    return (direction << 30) | (size << 16) | (ord(kind) << 8) | nr


_IOC_NONE, _IOC_WRITE = 0, 1
UI_DEV_CREATE = _ioc(_IOC_NONE, 'U', 1, 0)                       # 0x5501
UI_DEV_DESTROY = _ioc(_IOC_NONE, 'U', 2, 0)                      # 0x5502
INPUT_ID = struct.Struct('HHHH')                                  # bustype, vendor, product, version
SETUP = struct.Struct(f'{INPUT_ID.size}s{UINPUT_MAX_NAME_SIZE}sI')   # struct uinput_setup: id, name, ff_effects_max
UI_DEV_SETUP = _ioc(_IOC_WRITE, 'U', 3, SETUP.size)              # 0x405c5503
UI_SET_EVBIT = _ioc(_IOC_WRITE, 'U', 100, 4)                     # 0x40045564
UI_SET_KEYBIT = _ioc(_IOC_WRITE, 'U', 101, 4)                    # 0x40045565
USER_DEV = struct.Struct(f'{UINPUT_MAX_NAME_SIZE}s{INPUT_ID.size}sI{4 * ABS_CNT}i')   # struct uinput_user_dev (legacy)
EVENT = struct.Struct('llHHi')                                    # struct input_event: timeval (the kernel fills it), type, code, value


def input_id():
    return INPUT_ID.pack(BUS_VIRTUAL, 0, 0, 1)


def setup_bytes():
    return SETUP.pack(input_id(), NAME, 0)


def user_dev_bytes():
    return USER_DEV.pack(NAME, input_id(), 0, *([0] * (4 * ABS_CNT)))


def event(kind, code, value):
    return EVENT.pack(0, 0, kind, code, value)


def shift_tap():
    """Shift down, SYN, Shift up, SYN: one press of a key nobody sees typed."""
    return (event(EV_KEY, KEY_LEFTSHIFT, 1) + event(EV_SYN, SYN_REPORT, 0)
            + event(EV_KEY, KEY_LEFTSHIFT, 0) + event(EV_SYN, SYN_REPORT, 0))


class VirtualKeyboard:
    """The device, alive between open() and close(). `os_*` are injected by the tests (no file is ever opened there)."""

    def __init__(self, path=UINPUT, opener=os.open, ioctl=fcntl.ioctl, write=os.write, close=os.close):
        self.path, self._open, self._ioctl, self._write, self._close = path, opener, ioctl, write, close
        self.fd = None
        self.error = ''
        self.taps = 0

    def ready(self):
        return self.fd is not None

    def open(self):
        """Creates the device; True when it exists. A failure is kept in `error` (shown in the panel), never raised."""
        if self.fd is not None:
            return True
        try:
            fd = self._open(self.path, os.O_WRONLY | os.O_NONBLOCK | getattr(os, 'O_CLOEXEC', 0))
        except OSError as exc:
            self.error = f'{self.path}: {exc.strerror or exc}'
            return False
        try:
            self._ioctl(fd, UI_SET_EVBIT, EV_KEY)
            self._ioctl(fd, UI_SET_KEYBIT, KEY_LEFTSHIFT)
            try:
                self._ioctl(fd, UI_DEV_SETUP, setup_bytes())
            except OSError:
                self._write(fd, user_dev_bytes())        # a kernel before 4.5: the old way
            self._ioctl(fd, UI_DEV_CREATE, 0)
        except OSError as exc:
            self.error = f'{self.path}: {exc.strerror or exc}'
            try:
                self._close(fd)
            except OSError:
                pass
            return False
        self.fd, self.error = fd, ''
        return True

    def tap(self):
        """Types Shift once; False when the device is not there or refused it."""
        if self.fd is None:
            return False
        try:
            self._write(self.fd, shift_tap())
        except OSError as exc:
            self.error = f'{self.path}: {exc.strerror or exc}'
            return False
        self.taps += 1
        return True

    def close(self):
        fd, self.fd = self.fd, None
        if fd is None:
            return
        try:
            self._ioctl(fd, UI_DEV_DESTROY, 0)
        except OSError:
            pass
        try:
            self._close(fd)
        except OSError:
            pass

    def status(self):
        return {'ready': self.ready(), 'error': self.error, 'taps': self.taps}


__all__ = ['KEY_LEFTSHIFT', 'NAME', 'UI_DEV_CREATE', 'UI_DEV_DESTROY', 'UI_DEV_SETUP', 'UI_SET_EVBIT', 'UI_SET_KEYBIT',
           'VirtualKeyboard', 'event', 'setup_bytes', 'shift_tap', 'user_dev_bytes']
