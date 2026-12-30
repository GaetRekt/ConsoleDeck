"""The web remote under the console's user: the phone's server no longer runs as root.

ConsoleDeck's backend runs as root (plugin.json, flag `root`): the uinput keyboard that closes Steam's screen saver, the
full rest (freezing a game, lowering the power), NetworkManager's import of a VPN profile need it. The page of the phone
does not: since this module, the HTTP server of the remote and of the phone portal (remote.py, lan.py, phoneportal.py,
remote_page.py) runs in a process of its own, under the console's user (DECKY_USER, `deck`), with no supplementary group.
A fault in the code that reads what the local network sends reaches that user's rights, never root's.

How it starts. Decky's backend is frozen by PyInstaller, so the server is this very file run by the system's Python
(`/usr/bin/python3 -I -S -B`, standard library only, Python 3.11 to 3.14; on CachyOS python is required by
gamescope-session-cachyos and flatpak). subprocess.Popen does the switch of user itself (`user`, `group`,
`extra_groups=[]`) between its fork and its exec: no fork of the threaded asyncio backend that goes on running Python, no
runuser, no setuid helper. The environment is built here, not inherited (PyInstaller's LD_LIBRARY_PATH stays behind).

The channel. The two processes talk over a socketpair made just before the start: the child inherits its end as a file
descriptor (`--fd`), nothing is bound to a path, no other process can connect to it — so no token is added: a token
would travel over the very socket it would protect, and a process able to read it (ptrace of the child) would hold the
socket anyway. Lines of JSON, 256 KiB at most each: a request {'id', 'op', 'args'} and its answer {'re', 'result'} or
{'re', 'error'}. A malformed line ends the channel, and with it the server.

What each side may ask is a closed list, and the root side checks everything again as if it came from the network:
  - from the server to root: 'ready' (the port listens, or why not), 'cmd' (exactly what remote.parse_command gives:
    a button, the volume, the rest, a launch, the end of a game, a line of text), 'state' (the recent games, the game that
    runs, the downloads, resting), 'file' (a VPN profile, checked again by remote.parse_file), 'phones' (the digests of the
    paired phones to keep: root writes the file, checked again by remote.clean_phones);
  - from root to the server: 'config' (the language, « Animations réduites », « Réseau local seulement »; the phones kept,
    once at the start), 'info' (the address and the code the panel shows), 'pairing' (« Associer un téléphone » opened or
    closed on the TV) and 'forget' (« Oublier les téléphones »).
The pairing, the rule of the local network only and the portal stay in the server; the pairing code crosses the channel
in the panel's 'info' only, a phone's token never does. Nothing is written to a log but the outcome of a start, and
the end of the server with the last lines of its error output (Python's traceback, no value of a variable). That output is
read as it comes (Errors, its last 4 KiB kept): a pipe nobody reads fills at 64 KiB, and the server then waits in the
middle of a write for good. A server that leaves two questions of the panel without an answer is ended and started again.

The server ends with its channel: turning the remote off closes it, and a backend that dies leaves the kernel to close
it, so the port is never left listening. `remote_as_root` (off) keeps the former way, the server inside the root
backend, for a console without a system Python.
"""
import asyncio
import base64
import json
import os
import socket
import subprocess
import sys
import threading
from pathlib import Path

if __package__ in (None, ''):          # run as a script by the system's Python, under the console's user
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from consoledeck import i18n, lan, page_look, phoneportal, remote, remote_page  # noqa: E402
from consoledeck.i18n import tr  # noqa: E402

PYTHONS = ('/usr/bin/python3', '/usr/local/bin/python3', '/bin/python3')
NAME = 'consoledeck-web'            # the process's name (15 characters, the kernel's limit): `pgrep -x consoledeck-web`
MAX_LINE = 256 * 1024
MAX_BUSY = 16                       # requests of the other side being answered at once
CALL_S = 30                         # a command: a rest that starts, the frontend asked for the recent games
READY_S = 10
ANSWER_S = 5                        # what the panel shows
STOP_S = 3
MAX_SILENT = 2                      # questions in a row the server may leave without an answer (5 s each)
ERRORS_KEPT = 4096
MIN_PYTHON = (3, 11)
USER_PATH = '/usr/local/bin:/usr/bin:/bin'
SERVER_OPS = ('ready', 'cmd', 'state', 'file', 'phones')     # what the server may ask of root
ROOT_OPS = ('config', 'info', 'pairing', 'forget')                      # what root may ask of the server


class ChannelError(Exception):
    pass


class Channel:
    """Requests and answers both ways over one stream: lines of JSON, a closed list of operations on each side."""

    def __init__(self, reader, writer, handlers=None, max_busy=MAX_BUSY):
        self.reader, self.writer = reader, writer
        self.handlers = dict(handlers or {})
        self.max_busy = max_busy
        self.waiting = {}
        self.next_id = 0
        self.busy = 0
        self.closed = False
        self.lock = asyncio.Lock()
        self.tasks = set()

    async def _send(self, message):
        if self.closed:
            raise ChannelError('closed')
        data = json.dumps(message, ensure_ascii=True, separators=(',', ':')).encode('ascii') + b'\n'
        if len(data) > MAX_LINE:
            raise ChannelError('too_long')
        async with self.lock:
            try:
                self.writer.write(data)
                await self.writer.drain()
            except (ConnectionError, OSError, RuntimeError) as exc:
                self.close()
                raise ChannelError('closed') from exc

    async def call(self, op, args=None, timeout=CALL_S):
        """The other side's answer (its `result`); ChannelError when it refused, timed out or the channel ended."""
        if self.closed:
            raise ChannelError('closed')
        self.next_id = self.next_id % (2 ** 31 - 1) + 1
        rid = self.next_id
        future = asyncio.get_running_loop().create_future()
        self.waiting[rid] = future
        try:
            await self._send({'id': rid, 'op': op, 'args': args if args is not None else {}})
            return await asyncio.wait_for(future, timeout)
        except asyncio.TimeoutError as exc:
            raise ChannelError('timeout') from exc
        finally:
            self.waiting.pop(rid, None)

    def _valid(self, message):
        if not isinstance(message, dict):
            return False
        if 're' in message:
            rid = message['re']
            return (type(rid) is int and set(message) in ({'re', 'result'}, {'re', 'error'})
                    and ('error' not in message or isinstance(message['error'], str)))
        rid, op, args = message.get('id'), message.get('op'), message.get('args')
        return set(message) == {'id', 'op', 'args'} and type(rid) is int and 0 < rid < 2 ** 31 \
            and isinstance(op, str) and isinstance(args, dict)

    async def run(self):
        """Reads until the other side ends or breaks the format; the channel is closed when this returns."""
        try:
            while not self.closed:
                try:
                    line = await self.reader.readline()
                except (ValueError, asyncio.LimitOverrunError, ConnectionError, OSError):
                    break                                # a line over MAX_LINE, a reset: the end
                if not line or not line.endswith(b'\n'):
                    break
                try:
                    message = json.loads(line.decode('utf-8'))
                except (UnicodeDecodeError, ValueError):
                    break
                if not self._valid(message):
                    break
                if 're' in message:
                    future = self.waiting.get(message['re'])
                    if future is not None and not future.done():
                        if 'error' in message:
                            future.set_exception(ChannelError(message['error'][:80]))
                        else:
                            future.set_result(message['result'])
                    continue
                task = asyncio.ensure_future(self._answer(message['id'], message['op'], message['args']))
                self.tasks.add(task)
                task.add_done_callback(self.tasks.discard)
        finally:
            self.close()

    async def _answer(self, rid, op, args):
        handler = self.handlers.get(op)
        if handler is None:
            reply = {'re': rid, 'error': 'op'}
        elif self.busy >= self.max_busy:
            reply = {'re': rid, 'error': 'busy'}
        else:
            self.busy += 1
            try:
                reply = {'re': rid, 'result': await handler(args)}
            except ChannelError as exc:
                reply = {'re': rid, 'error': str(exc)[:80] or 'refused'}
            except Exception as exc:  # noqa: BLE001 — the other side gets a word, never a trace
                reply = {'re': rid, 'error': type(exc).__name__}
            finally:
                self.busy -= 1
        try:
            await self._send(reply)
        except ChannelError:
            pass

    def close(self):
        if self.closed:
            return
        self.closed = True
        for future in self.waiting.values():
            if not future.done():
                future.set_exception(ChannelError('closed'))
        try:
            self.writer.close()
        except Exception:  # noqa: BLE001
            pass


def portal_pages(home, port, french=None):
    """The phone portal: the pages the other plugins offer the phone (phoneportal.py), in the language of Steam. Their
    paths (a one-time key, a pairing code) go to a paired phone only, through remote.py, and never to the log."""
    lang = 'fr' if (i18n.french() if french is None else french) else 'en'
    return [{'from': p['title'], 'name': p['name'][lang], 'hint': p['hint'][lang], 'icon': p['icon'], 'port': p['port'],
             'path': p['path'], 'expires': p['expires'], 'waiting': p['waiting']}
            for p in phoneportal.read(home, skip=(port,))]


def clean_config(args):
    """What root tells the server: the language, « Animations réduites », « Réseau local seulement », the colours of the
    console's look (page_look.py; None: the default palette's)."""
    args = args if isinstance(args, dict) else {}
    return {'lang': 'fr' if args.get('lang') == 'fr' else 'en', 'calm': args.get('calm') is True,
            'lan_only': args.get('lan_only') is not False, 'look': page_look.clean(args.get('look'))}


def account_for(name, getpw=None):
    """{'name', 'uid', 'gid'} of the console's user; None for root, an empty or unknown name."""
    import pwd
    name = str(name or '').strip()
    if not name or name == 'root':
        return None
    try:
        entry = (getpw or pwd.getpwnam)(name)
    except (KeyError, TypeError, ValueError):
        return None
    if not entry.pw_uid:
        return None
    return {'name': name, 'uid': int(entry.pw_uid), 'gid': int(entry.pw_gid)}


def clean_info(info):
    """What the server says the panel shows, kept to its fields and their types (the server is not trusted)."""
    if not isinstance(info, dict) or info.get('running') is not True:
        return {'running': False}
    text = lambda key, limit: str(info.get(key) or '')[:limit] if isinstance(info.get(key), str) else ''  # noqa: E731
    number = lambda key: info[key] if type(info.get(key)) is int and 0 <= info[key] < 10 ** 6 else 0  # noqa: E731
    code = text('code', 6)
    return {'running': True, 'url': text('url', 200), 'qr': text('qr', 200), 'code': code if code.isdigit() else '',
            'phones': number('phones'), 'locked': number('locked'), 'pairing': number('pairing')}


def find_python(candidates=PYTHONS):
    for path in candidates:
        if os.path.isfile(path) and os.access(path, os.X_OK):
            return path
    return None


def _printable(text, limit):
    return ''.join(ch if ch.isprintable() or ch == '\n' else ' ' for ch in str(text))[-limit:].strip()


class Errors:
    """What the server writes to its error output, read as it comes in a thread; `tail()`: the end of it."""

    def __init__(self, pipe, keep=ERRORS_KEPT):
        self.pipe, self.keep, self.kept = pipe, keep, b''
        self.thread = threading.Thread(target=self._read, name='consoledeck-web-errors', daemon=True)
        self.thread.start()

    def _read(self):
        try:
            with self.pipe:
                while data := self.pipe.read1(65536):
                    self.kept = (self.kept + data)[-self.keep:]
        except (OSError, ValueError):
            pass

    def tail(self, wait=1.0):
        self.thread.join(wait)               # ends with the server
        return self.kept


# ---- the root side ---------------------------------------------------------------------------------------------------

class UserServer:
    """The web remote, served by a process of the console's user. The same face as remote.RemoteServer for main.py:
    `start(port)`, `stop()`, `running()`, `port`, `describe()`; plus `configure(...)`.

    `account`: {'name', 'uid', 'gid'} (gid: the user's own group); None runs the child as this process's own user, for
    the tests only — the child refuses to run as root. `on_exit(text)`: the server ended without being asked.
    `phones()` gives the phones kept ({digest: last use}), `on_phones(kept)` keeps them."""

    def __init__(self, account, on_command, state, on_file, log=None, on_exit=None, python=None, script=None, home='',
                 host='0.0.0.0', phones=None, on_phones=None):
        self.account = account
        self.phones, self.on_phones = phones, on_phones
        self.on_command, self.state, self.on_file = on_command, state, on_file
        self.log = log or (lambda text: None)
        self.on_exit = on_exit
        self.python = python
        self.script = str(script or Path(__file__).resolve())
        self.home = home
        self.config = clean_config({})
        self.proc = self.channel = self.reader_task = None
        self.errors = None
        self.silent = 0
        self.ready = None
        self.started = False
        self.host = host
        self.port = 0

    # what the server may ask, each checked here again
    async def _ready(self, args):
        if self.ready is not None and not self.ready.done():
            port, error = args.get('port'), args.get('error')
            if isinstance(error, str):
                self.ready.set_result(('', _printable(error, 200)))
            elif type(port) is int and 0 < port < 65536:
                self.ready.set_result((port, ''))
            else:
                self.ready.set_result(('', 'ready'))
        return {'ok': True}

    async def _cmd(self, args):
        command = remote.parse_command(args)
        if command is None or command != args:
            raise ChannelError('command')
        result = await self.on_command(command)
        return result if isinstance(result, dict) else {'ok': bool(result)}

    async def _state(self, args):
        if args:
            raise ChannelError('state')
        result = await self.state()
        return result if isinstance(result, dict) else {}

    async def _file(self, args):
        if set(args) != {'name', 'data'}:
            raise ChannelError('file')
        sent = remote.parse_file(args)
        if sent is None:
            raise ChannelError('file')
        result = await self.on_file(*sent)
        return result if isinstance(result, dict) else {'ok': bool(result)}

    async def _phones(self, args):
        if set(args) != {'kept'} or not isinstance(args['kept'], dict) or len(args['kept']) > remote.MAX_TOKENS:
            raise ChannelError('phones')
        if self.on_phones is not None:
            self.on_phones(remote.clean_phones(args['kept']))
        return {'ok': True}

    def handlers(self):
        return {'ready': self._ready, 'cmd': self._cmd, 'state': self._state, 'file': self._file, 'phones': self._phones}

    def running(self):
        return self.channel is not None and not self.channel.closed and self.proc is not None and self.proc.poll() is None

    def _spawn_args(self, fd, port):
        python = self.python or find_python()
        if not python:
            raise OSError(tr('python3 du système introuvable : la télécommande ne peut pas tourner sans root.',
                             'The system’s python3 is missing: the remote cannot run without root.'))
        argv = [python, '-I', '-S', '-B', self.script, '--fd', str(fd), '--port', str(int(port)), '--home', str(self.home),
                '--host', self.host]
        kwargs = {'pass_fds': (fd,), 'stdin': subprocess.DEVNULL, 'stdout': subprocess.DEVNULL,
                  'stderr': subprocess.PIPE, 'cwd': '/', 'start_new_session': True, 'umask': 0o077}
        env = {'PATH': USER_PATH, 'LANG': 'C.UTF-8', 'HOME': str(self.home or '/')}
        if self.account is not None:
            uid, gid = int(self.account.get('uid', 0)), int(self.account.get('gid', -1))
            if uid <= 0 or gid < 0:
                raise OSError(tr('Aucun utilisateur de la console : la télécommande ne tourne pas en root.',
                                 'No console user: the remote does not run as root.'))
            env.update(USER=str(self.account.get('name', '')), LOGNAME=str(self.account.get('name', '')))
            kwargs.update(user=uid, group=gid, extra_groups=[])
        kwargs['env'] = env
        return argv, kwargs

    async def start(self, port=remote.DEFAULT_PORT):
        await self.stop()
        mine, theirs = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
        try:
            argv, kwargs = self._spawn_args(theirs.fileno(), port)
            proc = subprocess.Popen(argv, **kwargs)
            errors = Errors(proc.stderr)
        except BaseException:
            mine.close()
            raise
        finally:
            theirs.close()
        try:
            reader, writer = await asyncio.open_unix_connection(sock=mine, limit=MAX_LINE)
        except BaseException:
            mine.close()
            await asyncio.to_thread(self._reap, (proc, errors), False)
            raise
        channel = Channel(reader, writer, self.handlers())
        self.proc, self.errors, self.channel, self.started, self.silent = proc, errors, channel, False, 0
        self.ready = asyncio.get_running_loop().create_future()
        self.reader_task = asyncio.ensure_future(self._follow(channel, (proc, errors)))
        try:
            kept = remote.clean_phones(self.phones() if self.phones is not None else {})
            await channel.call('config', {**self.config, 'phones': kept}, timeout=READY_S)
            got, error = await asyncio.wait_for(asyncio.shield(self.ready), READY_S)
        except (ChannelError, asyncio.TimeoutError):
            got, error = '', ''
        if not got or self.channel is not channel:
            tail = await self.stop()
            raise OSError(error or tail or tr('le serveur de la télécommande n’a pas démarré', 'the remote’s server did not start'))
        self.port, self.started = got, True
        return got

    async def _follow(self, channel, ended):
        await channel.run()
        if self.ready is not None and not self.ready.done():
            self.ready.set_result(('', ''))          # ended while starting: start() says why
        if self.channel is not channel or not self.started:
            return
        # not asked: the server ended by itself
        self.channel = self.reader_task = None
        self.port, self.started = 0, False
        self.proc = self.errors = None
        tail = await asyncio.to_thread(self._reap, ended)
        if self.on_exit is not None:
            await self.on_exit(tail)

    def _reap(self, ended, wait=True):
        """Waits for the server's end (killed after STOP_S, or at once); the last lines of its error output."""
        proc, errors = ended
        try:
            if not wait:
                proc.kill()
            proc.wait(timeout=STOP_S)
        except subprocess.TimeoutExpired:
            proc.kill()
            try:
                proc.wait(timeout=STOP_S)
            except subprocess.TimeoutExpired:
                pass
        except OSError:
            pass
        return _printable(errors.tail().decode('utf-8', 'replace'), 600)

    def cut_now(self):
        """At unload: the channel closed (the server stops listening and goes) and the reader cancelled, nothing awaited;
        the process, for `reap_now` in a thread of its own. The socket is shut down here: a writer's close() only does it
        at the event loop's next turn, and there is none at unload (stopping.py) — the server was never told."""
        channel, ended, task = self.channel, self.proc and (self.proc, self.errors), self.reader_task
        self.channel = self.proc = self.errors = self.reader_task = None
        self.port, self.started = 0, False
        if channel is not None:
            try:
                channel.writer.get_extra_info('socket').shutdown(socket.SHUT_RDWR)
            except (OSError, AttributeError):
                pass
            channel.close()
        if task is not None and not task.done():
            task.cancel()
        return ended

    def reap_now(self, ended):
        """At unload, in a thread: the server's end awaited a moment, then killed."""
        if ended is not None:
            self._reap(ended)

    async def stop(self):
        """Ends the server (its channel closed: it stops listening and goes); the tail of its error output."""
        channel, ended, task = self.channel, self.proc and (self.proc, self.errors), self.reader_task
        self.channel = self.proc = self.errors = self.reader_task = None
        self.port, self.started = 0, False
        if channel is not None:
            channel.close()
        tail = ''
        if ended is not None:
            tail = await asyncio.to_thread(self._reap, ended)
        if task is not None and not task.done():
            task.cancel()
        return tail

    async def configure(self, lang, calm, lan_only, look=None):
        self.config = clean_config({'lang': lang, 'calm': calm, 'lan_only': lan_only, 'look': look})
        if self.running():
            try:
                await self.channel.call('config', self.config, timeout=5)
            except ChannelError:
                pass

    async def _ask_info(self, op, args):
        if not self.running():
            return {'running': False}
        try:
            info = await self.channel.call(op, args, timeout=ANSWER_S)
        except ChannelError as exc:
            if str(exc) == 'timeout':
                self._no_answer()
            return {'running': False}
        self.silent = 0
        return clean_info(info)

    def _no_answer(self):
        """The server lives and does not answer: the second time in a row it is ended — its channel closes, and `on_exit`
        (which starts it again) hears of it as of any other end."""
        self.silent += 1
        if self.silent >= MAX_SILENT and self.proc is not None:
            self.silent = 0
            self.log('web remote: its server does not answer, ended')
            self.proc.kill()

    async def describe(self):
        """What the panel shows (address, code, phones, lock); {'running': False} when the server does not answer."""
        return await self._ask_info('info', {})

    async def set_pairing(self, on):
        """« Associer un téléphone » opened or closed on the TV; the panel's info."""
        return await self._ask_info('pairing', {'open': bool(on)})

    async def forget_phones(self):
        return await self._ask_info('forget', {})


# ---- the server's side: this file run by the system's Python, under the console's user -------------------------------

def _set_name(name=NAME):
    try:
        import ctypes
        ctypes.CDLL(None).prctl(15, name.encode()[:15], 0, 0, 0)     # PR_SET_NAME: `ps`, `pgrep -x` show it
    except Exception:  # noqa: BLE001
        pass


async def serve(fd, port, home, host='0.0.0.0'):
    """The remote's server on `port`, its channel to root on `fd`; returns when root closes the channel."""
    sock = socket.socket(fileno=fd)
    reader, writer = await asyncio.open_unix_connection(sock=sock, limit=MAX_LINE)
    config = clean_config({})
    configured = asyncio.Event()
    channel = Channel(reader, writer)
    lan_only = lan.LanOnly()

    async def ask(op, args):
        try:
            result = await channel.call(op, args)
        except ChannelError:
            return {'ok': False, 'error': 'console'}
        return result if isinstance(result, dict) else {'ok': bool(result)}

    async def state():
        got = await ask('state', {})
        return {'recent': got.get('recent', []), 'resting': got.get('resting', False), 'game': got.get('game'),
                'downloads': got.get('downloads', [])}

    saving = set()

    def keep(kept):
        task = asyncio.ensure_future(ask('phones', {'kept': kept}))   # in order: the channel sends one line after the other
        saving.add(task)
        task.add_done_callback(saving.discard)

    server = remote.RemoteServer(
        page=lambda: remote_page.page(config['calm'], config.get('look')),
        on_command=lambda command: ask('cmd', command), state=state,
        on_file=lambda name, data: ask('file', {'name': name, 'data': base64.b64encode(data).decode('ascii')}),
        peer_ok=lambda peer: not config['lan_only'] or lan_only.allows(peer),
        portal=lambda: asyncio.to_thread(portal_pages, home, server.port, config['lang'] == 'fr'),
        pairing=remote.Pairing(on_change=keep), manifest=lambda: remote_page.manifest(config.get('look')))

    async def on_config(args):
        if not configured.is_set():
            server.pairing.load(args.get('phones'))
        config.update(clean_config(args))
        i18n.set_language(config['lang'])
        configured.set()
        return {'ok': True}

    async def on_info(args):
        return await asyncio.to_thread(server.info) if server.running() else {'running': False}

    async def on_pairing(args):
        await server.set_pairing(args.get('open') is True)
        return await on_info({})

    async def on_forget(args):
        server.pairing.forget()
        return await on_info({})

    channel.handlers = {'config': on_config, 'info': on_info, 'pairing': on_pairing, 'forget': on_forget}
    reading = asyncio.ensure_future(channel.run())
    try:
        await asyncio.wait_for(configured.wait(), READY_S)
    except asyncio.TimeoutError:
        channel.close()
        return 4
    try:
        await server.start(port, host=host)
    except OSError as exc:
        try:
            await channel.call('ready', {'error': f'{type(exc).__name__}: {exc}'[:200]}, timeout=5)
        except ChannelError:
            pass
        channel.close()
        return 1
    try:
        await channel.call('ready', {'port': server.port}, timeout=5)
        await reading
    except ChannelError:
        pass
    finally:
        await server.stop()
        channel.close()
    return 0


def main(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    if sys.version_info < MIN_PYTHON:
        print(f'consoledeck-web: Python {MIN_PYTHON[0]}.{MIN_PYTHON[1]} at least', file=sys.stderr)
        return 3
    if os.geteuid() == 0 or os.getuid() == 0:
        print('consoledeck-web: refuses to run as root', file=sys.stderr)
        return 2
    opts = dict(zip(args[0::2], args[1::2]))
    try:
        fd, port = int(opts['--fd']), int(opts['--port'])
    except (KeyError, ValueError):
        print('consoledeck-web: --fd and --port are needed', file=sys.stderr)
        return 2
    host = opts.get('--host', '0.0.0.0')
    if host not in ('0.0.0.0', '127.0.0.1'):
        print('consoledeck-web: --host is 0.0.0.0 or 127.0.0.1', file=sys.stderr)
        return 2
    _set_name()
    return asyncio.run(serve(fd, port, opts.get('--home', ''), host))


if __name__ == '__main__':
    sys.exit(main())


__all__ = ['Channel', 'ChannelError', 'NAME', 'UserServer', 'account_for', 'clean_config', 'clean_info', 'find_python', 'main', 'portal_pages', 'serve']
