/* HubWrite — the only way the hub « Paramètres » writes one of Steam's client settings.
 *
 *  - A CLOSED list: a key that is not here is refused by the code, whatever the page asks. Each key carries its type (the
 *    one Steam's own table gives it: a boolean is written as a boolean, an int32 as a whole number) and, for a number, the
 *    only values the hub may write — Steam's own lists.
 *  - Two keys can only be turned OFF: the sleep of the system (`system_idle_suspend_*`, value 0 only). A BC-250 does not
 *    come back from S3: no other value can be written from here.
 *  - Every write is read again a second later. When Steam did not keep it, the hub says so and shows the value before.
 * No import of React: Node runs this file in the tests. The writer and the reader are given (steamInternals). */

export type HubKey = { type: 'bool' } | { type: 'int'; values: readonly number[] };

/** Steam's list for « Éteindre les manettes sans fil après » (minutes; 9999 is « Jamais »). */
export const CONTROLLER_OFF_VALUES = [9999, 5, 10, 15, 30, 60, 120] as const;
/** Steam's list for the screen saver's delay (seconds; 0 is « Jamais »). */
export const SCREENSAVER_VALUES = [0, 60, 300, 900, 1800, 3600] as const;

export const HUB_KEYS: Readonly<Record<string, HubKey>> = Object.freeze({
  enable_ui_sounds: { type: 'bool' },
  controller_power_off_timeout: { type: 'int', values: CONTROLLER_OFF_VALUES },
  system_idle_screensaver_ac_sec: { type: 'int', values: SCREENSAVER_VALUES },
  system_idle_suspend_ac_sec: { type: 'int', values: [0] },
  system_idle_suspend_battery_sec: { type: 'int', values: [0] },
  disable_toasts_in_game: { type: 'bool' },
  play_sound_on_toast: { type: 'bool' },
  accessibility_reduce_motion: { type: 'bool' },
});

/** Whether the hub may write `value` into `key`: a known key, the right type, one of its values. */
export function allowedWrite(key: string, value: unknown): boolean {
  if (!Object.prototype.hasOwnProperty.call(HUB_KEYS, key)) return false;
  const k = HUB_KEYS[key];
  if (k.type === 'bool') return typeof value === 'boolean';
  return typeof value === 'number' && Number.isInteger(value) && k.values.includes(value);
}

export type HubWriteIO = {
  /** Steam's writer (steamInternals.clientSettingWriter), null when not found. */
  writer: () => ((key: string, value: any) => unknown) | null;
  /** Steam's client settings now (steamInternals.clientSettings), null when not found. */
  read: () => Record<string, any> | null;
  wait?: (ms: number) => Promise<void>;
};
export type HubWriteResult = { ok: true; value: any } | { ok: false; why: 'refused' | 'writer' | 'not-kept'; value: any };

/** How long after a write it is read again. */
export const REREAD_MS = 1000;
const same = (a: any, b: any) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 1e-6);

/** Writes one setting of the closed list and reads it again: `{ok, value}` is what Steam holds afterwards (the value before
 * when it was refused or not kept). */
export async function writeSetting(key: string, value: unknown, io: HubWriteIO): Promise<HubWriteResult> {
  const before = (() => { try { return io.read()?.[key]; } catch { return undefined; } })();
  if (!allowedWrite(key, value)) return { ok: false, why: 'refused', value: before };
  if (same(before, value)) return { ok: true, value };
  const w = (() => { try { return io.writer(); } catch { return null; } })();
  if (!w) return { ok: false, why: 'writer', value: before };
  try { await Promise.resolve(w(key, value)); } catch { return { ok: false, why: 'writer', value: before }; }
  await (io.wait || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(REREAD_MS);
  const after = (() => { try { return io.read()?.[key]; } catch { return undefined; } })();
  return same(after, value) ? { ok: true, value: after } : { ok: false, why: 'not-kept', value: after === undefined ? before : after };
}

export type CoalesceClock = { now: () => number; set: (f: () => void, ms: number) => any; clear: (t: any) => void };
const REAL: CoalesceClock = { now: () => Date.now(), set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t) };

/** A slider's writes, grouped: at most one every `ms`, the last value always written (a volume that races never ends
 * somewhere else than where the slider stopped). */
export function coalesce<T>(send: (v: T) => void, ms = 80, clock: CoalesceClock = REAL) {
  let last = -Infinity, timer: any = null, pending: { v: T } | null = null;
  const flush = () => { timer = null; if (!pending) return; const v = pending.v; pending = null; last = clock.now(); send(v); };
  return {
    push(v: T) {
      const now = clock.now();
      if (timer === null && now - last >= ms) { last = now; pending = null; send(v); return; }
      pending = { v };
      if (timer === null) timer = clock.set(flush, Math.max(0, ms - (now - last)));
    },
    flush() { if (timer !== null) { clock.clear(timer); } flush(); },
  };
}
