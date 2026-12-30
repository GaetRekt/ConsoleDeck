"""The steps of an upgrade, one after the other, inside the consoledeck-upgrade unit.

Run as root by systemd-run, through systemd-inhibit: `python3 -I runner.py <plan.json>`. The standard library only, since
-I leaves the plugin's own modules out of the path. The plan, written by updates.start_upgrade (root only), holds the
steps as lists of arguments with their environment: nothing goes through a shell.

Each step runs whatever the previous one gave: a pacman that fails no longer holds back the Flatpaks. A step that
succeeds runs its cleanup (`flatpak uninstall --unused` for that installation). What each step gave is written to the
report (a JSON list), and the exit code (0 when every step succeeded, 1 otherwise) to the result file — the one the
backend has read since 0.2.
"""
import json
import os
import subprocess
import sys
import time


def _say(out, text):
    out.write(f"\n== {time.strftime('%Y-%m-%d %H:%M:%S')} {text}\n")
    out.flush()


def _call(command, call):
    """The exit code of one command; -1 when it could not start at all."""
    try:
        return call(command['argv'], env=command.get('env') or None, stdin=subprocess.DEVNULL)
    except OSError as exc:
        sys.stderr.write(f'{exc}\n')
        sys.stderr.flush()
        return -1


def run_plan(plan, call=subprocess.call, out=sys.stdout):
    """[{name, code, cleanup?}], every step run in order whatever the others gave."""
    report = []
    for step in plan.get('steps') or []:
        name = step.get('name', '?')
        _say(out, f'{name}: start')
        code = _call(step, call)
        entry = {'name': name, 'code': code}
        _say(out, f'{name}: exit {code}')
        if code == 0 and step.get('cleanup'):
            _say(out, f'{name}: uninstall --unused')
            entry['cleanup'] = _call(step['cleanup'], call)
            what = 'paccache -rk2' if 'paccache' in str(step['cleanup'].get('argv', [''])[0]) else 'uninstall --unused'
            _say(out, f"{name}: {what} exit {entry['cleanup']}")
        report.append(entry)
    return report


def _write(path, text):
    tmp = f'{path}.tmp'
    with open(tmp, 'w') as f:
        f.write(text)
    os.chmod(tmp, 0o644)
    os.replace(tmp, path)


def main(argv):
    with open(argv[1]) as f:
        plan = json.load(f)
    report = run_plan(plan)
    rc = 0 if all(entry['code'] == 0 for entry in report) else 1
    if plan.get('report'):
        _write(plan['report'], json.dumps(report))
    if plan.get('result'):
        _write(plan['result'], f'{rc}\n')
    return rc


if __name__ == '__main__':
    sys.exit(main(sys.argv))
