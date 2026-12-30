/* While a call rings or an invitation to play waits, Steam's screen saver does not come back over it.
 *
 * Seen on 23/12 (two consoles, DeckLink 0.7.50): an invitation came during the rest, the rest ended and the home showed it —
 * then, two minutes later, Steam's screen saver (the console's clock and covers) took the screen and said nothing of it; DeckLink's
 * reminder, sent when a controller was plugged in, went under the saver. Now a note that calls the player (notices.ts
 * wakesScreen) holds Steam's screen saver delay off through the console's one lease (steamIdleLease.ts, holder
 * HOLD_OWNER), renewed every HOLD_LOOK_MS while:
 *  - a call: CALL_HOLD_MS after its last note (it rings, then it is over);
 *  - an invitation: as long as DeckLink says one waits (`DeckLinkFriends.pendingInvites()`; always for its first
 *    INVITE_GRACE_MS), INVITE_MAX_MS at most after the
 *    last invitation's note (a screen never kept awake for good); INVITE_UNKNOWN_MS when DeckLink does not say.
 * Then the lease is left: the player's own delay comes back (or another holder's, the remote's, MediaDeck's, stays).
 * A saver already on screen is lifted by the wake (remote.tsx wakeScreen) and the note waits for it to go (notices.ts).
 * No import of React or Steam: Node runs this file in the tests. */
import { isInvite, wakesScreen, type Note } from './notices';

export const HOLD_OWNER = 'consoledeck-call';
export const CALL_HOLD_MS = 2 * 60_000;
export const INVITE_MAX_MS = 15 * 60_000;
export const INVITE_UNKNOWN_MS = 5 * 60_000;
/** The first moments after an invitation's note: held whatever DeckLink counts (it may count it just after it told it). */
export const INVITE_GRACE_MS = 15_000;
export const HOLD_LOOK_MS = 30_000;
/** The lease's ttl for each renewal: past it, a stopped ConsoleDeck never keeps the screen awake. */
export const HOLD_TTL_MS = 3 * HOLD_LOOK_MS;

type Lease = { hold: (owner: string, ttlMs?: number) => boolean; release: (owner: string) => void };
export type CallHoldDeps = {
  /** The console's lease of Steam's screen saver delay (steamIdleLease.ts), or null. */
  lease: () => Lease | null;
  /** How many invitations DeckLink says wait now; null when it does not say (DeckLink absent or older). */
  pending: () => number | null;
  now?: () => number;
  later?: (fn: () => void, ms: number) => () => void;
};
export type CallHold = {
  /** A note said that calls the player (only those count: wakesScreen). */
  start: (n: Pick<Note, 'key' | 'level' | 'kind' | 'urgent'>) => void;
  /** Whether the screen saver is held off now for a call or an invitation. */
  active: () => boolean;
  stop: () => void;
};

/** How many invitations DeckLink says wait (its facade `DeckLinkFriends`, version 1), or null. */
export function deckLinkPending(scope: any = globalThis): number | null {
  try {
    const f = scope?.DeckLinkFriends;
    if (!f || typeof f.pendingInvites !== 'function') return null;
    const n = Number(f.pendingInvites());
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch { return null; }
}

export function startCallHold(d: CallHoldDeps): CallHold {
  const now = d.now || (() => Date.now());
  const later = d.later || ((fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); });
  let callUntil = 0, inviteUntil = 0, inviteAt = 0, held = false, timer: (() => void) | null = null, stopped = false;
  const lease = () => { try { return d.lease(); } catch { return null; } };
  const pending = () => { try { return d.pending(); } catch { return null; } };
  const wanted = () => {
    const t = now();
    if (t < callUntil) return true;
    if (t >= inviteUntil) return false;
    if (t - inviteAt < INVITE_GRACE_MS) return true;
    const p = pending();
    return p === null || p > 0;
  };
  const leave = () => {
    if (timer) { try { timer(); } catch { /* gone */ } timer = null; }
    if (held) { held = false; try { lease()?.release(HOLD_OWNER); } catch { /* the ttl ends it */ } }
  };
  const tick = () => {
    timer = null;
    if (stopped || !wanted()) { callUntil = inviteUntil = 0; leave(); return; }
    try { held = lease()?.hold(HOLD_OWNER, HOLD_TTL_MS) === true || held; } catch { /* tried again at the next look */ }
    try { timer = later(tick, HOLD_LOOK_MS); } catch { timer = null; }
  };
  return {
    start(n) {
      if (stopped || !n || !wakesScreen(n)) return;
      const t = now();
      if (isInvite(n)) { inviteAt = t; inviteUntil = Math.max(inviteUntil, t + (pending() === null ? INVITE_UNKNOWN_MS : INVITE_MAX_MS)); }
      else callUntil = Math.max(callUntil, t + CALL_HOLD_MS);
      if (timer) { try { timer(); } catch { /* gone */ } timer = null; }
      tick();
    },
    active: () => !stopped && held && wanted(),
    stop() { stopped = true; callUntil = inviteUntil = 0; leave(); },
  };
}
