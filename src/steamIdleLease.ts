/* One holder of Steam's screen saver delay for the whole console.
 * Before, ConsoleDeck's remote and MediaDeck each set Steam's two delays (AC and battery) to 0 — « Désactivé » — under
 * their own key of localStorage. When the remote held them first, MediaDeck found 0 and kept nothing; 3 min after the last
 * command, ConsoleDeck gave 5 min back while the film played. Now one lease, kept by ConsoleDeck, with named holders: the
 * delays go back to the player's values only when the last holder leaves. Contract v1:
 *
 *   const lease = globalThis[Symbol.for('consoledeck.steamIdleLease')];   // lease.version === 1
 *   lease.hold(owner, ttlMs = 150000): boolean   // delays off while `owner` lives; call again to renew
 *   lease.release(owner): void                   // the last living holder leaving gives the player's values back
 *   lease.holders(): string[]                    // living holders
 *
 * A holding expires after its ttl unless renewed: a plugin stopped or Steam restarted never keeps the screen saver away for
 * good. One state in localStorage, `consoledeck-steam-idle-lease` = { saved: {delay: seconds > 0}, holders: {name: ms} },
 * read again at each call (a reloaded plugin and the previous one's timer see the same). The player's values are kept from
 * the first holding, only when > 0, and given back only where the delay is still 0 (a value the player changed meanwhile
 * stays). The two former keys are merged at install: ConsoleDeck's own, and MediaDeck's, which counts as a holder
 * 'mediadeck' for 150 s (a MediaDeck still playing renews it through the lease).
 * No import: Node runs this file in the tests; Steam's side (read and write a setting) is given by remoteIdle.ts. */
export const LEASE_KEY = 'consoledeck-steam-idle-lease';
export const OLD_KEY = 'consoledeck-steam-idle-saved';
export const MEDIADECK_KEY = 'mediadeck-steam-idle-saved';
export const LEASE_SYMBOL = Symbol.for('consoledeck.steamIdleLease');
export const DELAYS = ['system_idle_screensaver_ac_sec', 'system_idle_screensaver_battery_sec'] as const;
export const DEFAULT_TTL_MS = 150_000;
export const MIGRATED_TTL_MS = 150_000;
export type Saved = Partial<Record<(typeof DELAYS)[number], number>>;
type State = { saved: Saved; holders: Record<string, number> };

/** What to set and what to keep: only the delays that are not already off. */
export function plan(now: Saved | null): { keep: Saved; off: string[] } {
  const keep: Saved = {}, off: string[] = [];
  for (const k of DELAYS) { const v = now?.[k]; if (typeof v === 'number' && v > 0) { keep[k] = v; off.push(k); } }
  return { keep, off };
}

/** What to give back: the kept value, only where the delay is still the 0 put here. */
export function giveBack(kept: Saved | null, now: Saved | null): [string, number][] {
  const out: [string, number][] = [];
  for (const k of DELAYS) { const v = kept?.[k]; if (typeof v === 'number' && v > 0 && (now?.[k] ?? 0) === 0) out.push([k, v]); }
  return out;
}

export type LeaseIO = {
  /** Steam's delays now, or null when its settings are not found. */
  current: () => Saved | null;
  /** Steam's writer of one setting; false when it is not found. */
  write: (key: string, value: number) => boolean;
  storage: () => { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } | null;
  now?: () => number;
  setTimer?: (f: () => void, ms: number) => any;
  clearTimer?: (t: any) => void;
};

export type SteamIdleLease = { version: 1; hold: (owner: string, ttlMs?: number) => boolean; release: (owner: string) => void; holders: () => string[];
  /** ConsoleDeck: the two former keys merged (at install). */ migrate: () => void;
  /** ConsoleDeck's hub: the player's own delay, as the player chose it — the one kept while a holder
   * holds the delays off, Steam's otherwise. Not part of contract v1 (MediaDeck never calls it). */ playerValue: (key: string) => number | null;
  /** The player chooses a delay in the hub: written into Steam when nobody holds the delays; kept for the release (and Steam
   * left at 0) while somebody does. 'written', 'kept', or false when it could not be done. */ setPlayer: (key: string, seconds: number) => 'written' | 'kept' | false };

const cleanSaved = (x: any): Saved => {
  const out: Saved = {};
  for (const k of DELAYS) { const v = Number(x?.[k]); if (Number.isFinite(v) && v > 0) out[k] = Math.round(v); }
  return out;
};

export function makeLease(io: LeaseIO): SteamIdleLease {
  const now = io.now || (() => Date.now());
  const setT = io.setTimer || ((f, ms) => setTimeout(f, ms)), clearT = io.clearTimer || ((t) => clearTimeout(t));
  let timer: any = 0;
  const store = () => { try { return io.storage(); } catch { return null; } };
  const readJson = (key: string): any => { try { return JSON.parse(store()?.getItem(key) || 'null'); } catch { return null; } };
  const load = (): State => {
    const raw = readJson(LEASE_KEY);
    const holders: Record<string, number> = {};
    if (raw && typeof raw.holders === 'object') for (const [k, v] of Object.entries(raw.holders)) if (typeof k === 'string' && k && Number(v) > 0) holders[k.slice(0, 40)] = Number(v);
    return { saved: cleanSaved(raw?.saved), holders };
  };
  const save = (s: State): boolean => {
    try {
      const st = store();
      if (!st) return false;
      if (!Object.keys(s.holders).length && !Object.keys(s.saved).length) st.removeItem(LEASE_KEY);
      else st.setItem(LEASE_KEY, JSON.stringify(s));
      return true;
    } catch { return false; }
  };
  const live = (s: State, at: number) => Object.keys(s.holders).filter((k) => s.holders[k] > at);
  /** Expired holders out; no living one left: the player's values back. Then a timer to the next deadline. */
  const sweep = (): State => {
    const s = load(), at = now();
    for (const k of Object.keys(s.holders)) if (s.holders[k] <= at) delete s.holders[k];
    if (!Object.keys(s.holders).length && Object.keys(s.saved).length) {
      for (const [k, v] of giveBack(s.saved, io.current())) io.write(k, v);
      s.saved = {};
    }
    save(s);
    if (timer) { clearT(timer); timer = 0; }
    const next = Math.min(...Object.values(s.holders));
    if (Number.isFinite(next)) timer = setT(() => { timer = 0; sweep(); }, Math.max(50, next - at + 50));
    return s;
  };
  const lease: SteamIdleLease = {
    version: 1,
    hold(owner: string, ttlMs = DEFAULT_TTL_MS) {
      const name = String(owner || '').slice(0, 40);
      if (!name) return false;
      const s = sweep(), at = now();
      const { keep, off } = plan(io.current());
      // the player's values kept before anything is written (nothing changed without a way back); a value the player
      // set meanwhile (not 0 any more) is the one kept
      s.saved = { ...s.saved, ...keep };
      if (off.length) {
        if (!save(s)) return false;
        let any = false;
        for (const k of off) any = io.write(k, 0) || any;
        if (!any) { if (!live(s, at).length) { s.saved = {}; save(s); } return false; }
      }
      s.holders[name] = at + (Number(ttlMs) > 0 ? Number(ttlMs) : DEFAULT_TTL_MS);
      save(s);
      sweep();
      return off.length > 0 || Object.keys(s.saved).length > 0;
    },
    release(owner: string) {
      const s = load();
      const name = String(owner || '').slice(0, 40);
      if (name in s.holders) { delete s.holders[name]; save(s); }
      sweep();
    },
    holders: () => { const s = load(); return live(s, now()).sort(); },
    playerValue(key: string) {
      if (!(DELAYS as readonly string[]).includes(key)) return null;
      const s = load(), k = key as (typeof DELAYS)[number];
      if (live(s, now()).length && typeof s.saved[k] === 'number') return s.saved[k] as number;
      const v = io.current()?.[k];
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    },
    setPlayer(key: string, seconds: number) {
      if (!(DELAYS as readonly string[]).includes(key)) return false;
      const v = Math.round(Number(seconds));
      if (!Number.isFinite(v) || v < 0) return false;
      const s = sweep(), k = key as (typeof DELAYS)[number];
      if (live(s, now()).length) {
        // held: Steam stays at 0 until the last holder leaves; the release then gives this value (0: nothing to give)
        if (v > 0) s.saved[k] = v; else delete s.saved[k];
        return save(s) ? 'kept' : false;
      }
      return io.write(key, v) ? 'written' : false;
    },
    migrate() {
      const st = store();
      if (!st) return;
      const s = load(), at = now();
      const mine = readJson(OLD_KEY), theirs = readJson(MEDIADECK_KEY);
      if (mine && typeof mine === 'object') s.saved = { ...cleanSaved(mine), ...s.saved };
      if (theirs && typeof theirs === 'object') {
        s.saved = { ...cleanSaved(theirs), ...s.saved };
        s.holders.mediadeck = Math.max(s.holders.mediadeck || 0, at + MIGRATED_TTL_MS);
      }
      if (mine !== null || theirs !== null) {
        save(s);
        try { st.removeItem(OLD_KEY); st.removeItem(MEDIADECK_KEY); } catch { /* left: merged again next time */ }
      }
      sweep();
    },
  };
  return lease;
}

/** The lease in its global place (replacing a previous ConsoleDeck's on a reload), the former keys merged. */
export function installLease(io: LeaseIO, scope: any = globalThis): SteamIdleLease {
  const lease = makeLease(io);
  try { scope[LEASE_SYMBOL] = lease; } catch { /* only ConsoleDeck's own calls then */ }
  lease.migrate();
  return lease;
}
