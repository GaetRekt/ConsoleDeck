"""ConsoleDeck's stop, within Decky's five seconds — and without one await.

Awaiting each end in turn does not work here: once the first await never comes back, the steps after it never run.

Decky Loader kills a plugin still alive five seconds after it asked it to stop ("still alive 5 seconds after stop
request! Sending SIGKILL!"). Once the loader has closed the plugin's socket ("Stopping response listener"), its
`_listen_for_method_call` reads the end of the stream in a `while self.active` loop whose `readuntil()` raises at once —
it never gives the event loop back. From then on, nothing that waits in the event loop (a thread's result, a socket, a
cancelled task, a timeout) ever comes back: the first await of the stop is its last step.

So the stop never awaits: each step is called as it is, in the event loop's thread, and a step that may block
(a process to wait for, a bus to answer) runs in a daemon thread given at most its share of time — it never keeps the
process alive. A 'sync' step cannot be cut once called: the plugin keeps them to cancels and closes of
asyncio's own objects (they never wait); everything that can wait (a lock, a file, a server, a process) is a 'thread' step. Nothing here imports Decky: the tests run it as it is.

A step is (name, function, kind) or (name, function, kind, limit):
- 'sync'    called here (closing a socket, cancelling a task, writing a small file);
- 'thread'  called in a daemon thread, waited for at most `limit` (STEP by default) and what is left of BUDGET.

`report` says what took time (0.2 s or more), what was cut, skipped or failed, and the total; when the stop is not over
after `watch` seconds, `on_late` gets the stack of the stopping thread — where it waits.

And when that same loop is caught at the end of the stream before Decky's handler of SIGTERM ran, the stop is not even
called: LateStop does it beside the event loop."""
import _thread
import asyncio
import os
import signal
import sys
import threading
import time
import traceback

BUDGET = 3.5         # seconds: Decky waits 5, the process still has to exit after the stop
STEP = 1.0           # seconds: what one step may take at most, unless it says otherwise
SLOW = 0.2           # a step told in the report from this long


def stop_now(steps, budget=None, clock=time.monotonic, watch=None, on_late=None):
    budget = BUDGET if budget is None else budget
    start = clock()
    report = {'steps': [], 'cut': [], 'skipped': [], 'failed': [], 'total': 0.0}
    now = {'name': ''}
    late = None
    if watch and on_late:
        me = threading.get_ident()

        def tell():
            frame = sys._current_frames().get(me)
            stack = ''.join(traceback.format_stack(frame, limit=8)) if frame else ''
            on_late(f"step {now['name'] or '?'}\n{stack}")
        late = threading.Timer(watch, tell)
        late.daemon = True
        late.start()
    try:
        for name, fn, kind, *limit in steps:
            left = min(budget - (clock() - start), limit[0] if limit else STEP)
            if left <= 0.05:
                report['skipped'].append(name)
                continue
            now['name'] = name
            t = clock()
            try:
                if kind == 'thread':
                    failed = []

                    def run(fn=fn, failed=failed):
                        try:
                            fn()
                        except Exception as exc:  # noqa: BLE001 — told in the report
                            failed.append(exc)
                    worker = threading.Thread(target=run, name=f'consoledeck-stop-{name}', daemon=True)
                    worker.start()
                    worker.join(left)
                    if worker.is_alive():
                        report['cut'].append(name)      # a daemon: it never keeps the process alive
                    elif failed:
                        raise failed[0]
                else:
                    fn()
            except Exception as exc:  # noqa: BLE001 — one step that fails never stops the others
                report['failed'].append(f'{name}: {type(exc).__name__}')
            spent = clock() - t
            if spent >= SLOW:
                report['steps'].append((name, round(spent, 2)))
    finally:
        if late is not None:
            late.cancel()
        report['total'] = round(clock() - start, 2)
    return report


def watch_exit(after, on_late):
    """After the stop: when the process is still there `after` seconds later, the threads that keep it alive (Python waits
    for every thread that is not a daemon, the workers of asyncio.to_thread too), with where each one waits."""
    def tell():
        frames = sys._current_frames()
        lines = []
        for t in threading.enumerate():
            if t.daemon or t is threading.main_thread() or t.ident not in frames:
                continue
            where = traceback.extract_stack(frames[t.ident], limit=6)
            lines.append(f'{t.name}: ' + ' < '.join(f'{f.filename.rsplit("/", 1)[-1]}:{f.lineno} {f.name}' for f in reversed(where)))
        on_late('still alive after the stop; threads: ' + ('; '.join(lines) or 'none'))
    timer = threading.Timer(after, tell)
    timer.daemon = True
    timer.start()
    return timer


class LateStop:
    """The stop when Decky's never comes. Its handler of SIGTERM is asyncio's: it waits for a turn of the event loop, and
    there is none once `_listen_for_method_call` reads the end of the stream again and again. A handler of Python runs between
    two instructions of the main thread, even in that loop: ours only starts a thread (no lock taken, the main thread may hold
    one), which leaves Decky's way `grace` seconds to begin — asyncio still hears the signal, through its wake-up descriptor.
    Not begun by then: `stop(limit)` is done in a thread, `limit` seconds at most, then `uninstall()` when Decky had said it
    uninstalls, a line in the log, and the process ends. `begin()`: whoever comes first does the stop, the other does not."""

    def __init__(self, stop, uninstall, log, leave=os._exit, grace=0.5, limit=2.5, last=4.5):
        self.stop, self.uninstall, self.log, self.leave = stop, uninstall, log, leave
        self.grace, self.limit, self.last = grace, limit, last      # `last`: Decky kills five seconds after the signal
        self.turn = threading.Lock()
        self.asked = 0.0
        self.decky = None

    def install(self):
        """In `_main`, after Decky put its own handler; nothing where nobody handles the signal. True when in place."""
        if signal.getsignal(signal.SIGTERM) in (None, signal.SIG_DFL, signal.SIG_IGN):
            return False
        try:
            self.decky = getattr(asyncio.get_running_loop(), '_signal_handlers', {}).get(signal.SIGTERM)
            signal.signal(signal.SIGTERM, self._signal)
            signal.siginterrupt(signal.SIGTERM, False)              # as asyncio leaves it
        except (ValueError, OSError, RuntimeError):                 # not the main thread
            return False
        return True

    def begin(self):
        return self.turn.acquire(blocking=False)

    def wait(self):
        """The stop runs beside, and ends the process: nothing else to do until then."""
        while self.asked and time.monotonic() - self.asked < self.last + 0.2:
            time.sleep(0.05)

    def _signal(self, _signum, _frame):
        if not self.asked:
            self.asked = time.monotonic()
            _thread.start_new_thread(self._watch, ())

    def _uninstalling(self):
        """Decky says it by a message before the signal (SandboxedPlugin.uninstalling); its handler is a function of that object."""
        try:
            for cell in self.decky._callback.__closure__ or ():
                if hasattr(cell.cell_contents, 'uninstalling'):
                    return bool(cell.cell_contents.uninstalling)
        except (AttributeError, ValueError):
            pass
        return False

    def _watch(self):
        time.sleep(self.grace)
        if not self.begin():
            return
        sys.setswitchinterval(0.0002)       # the main thread still turns: it gives its place back at once
        uninstall = self._uninstalling()

        def work():
            try:
                report = self.stop(self.limit)
                self.log('stopped beside the event loop, which no longer answered: ' + (summary(report or {}) or 'nothing left behind'))
                if uninstall:
                    self.uninstall()
            except Exception as exc:  # noqa: BLE001 — the process ends all the same
                self.log(f'stop beside the event loop: {type(exc).__name__}')
        worker = threading.Thread(target=work, name='consoledeck-late-stop', daemon=True)
        worker.start()
        worker.join(self.last - (time.monotonic() - self.asked) if uninstall else self.limit + 0.3)    # the line in the log
        self.leave(0)


def summary(report):
    """One line for the log, or '' when the stop was quick and clean."""
    if not report or report['total'] < 0.5 and not (report['cut'] or report['skipped'] or report['failed']):
        return ''
    parts = [f"stopped in {report['total']} s"]
    if report['steps']:
        parts.append('slow: ' + ', '.join(f'{n} {s} s' for n, s in report['steps']))
    for key in ('cut', 'skipped', 'failed'):
        if report[key]:
            parts.append(f'{key}: ' + ', '.join(report[key]))
    return '; '.join(parts)
