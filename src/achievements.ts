/* Richer achievement notifications (settings `achievement_sounds`, `achievement_complete`, `achievement_almost`).
 *
 * Two sources, both already in Steam's JS context, nothing asked to a server:
 *  - Steam's games: `SteamClient.GameSessions.RegisterForAchievementNotification` — Steam calls once per achievement
 *    unlocked (or progressed), with `{ unAppID, achievement, nCurrentProgress, nMaxProgress }`; `achievement` holds the
 *    counts of the game (`nAchieved`, `nTotal`) and its achievements, each with `flAchieved`, the share of players who
 *    have it (%). Some Steam builds give the achievement itself instead: both forms are read. When the counts are
 *    missing, Steam's own list of the player's achievements is asked (`SteamClient.Apps.GetMyAchievementsForApp`).
 *  - GameDeck's games without Steam: `globalThis.GameDeckAchievements` (version 1) and its `gamedeck-achievements` event,
 *    sent when GameDeck has read a game's achievements at the end of a session. GameDeck says the unlocks itself; here,
 *    only the sound of the rarest new one and the milestones. A GameDeck whose interface says
 *    `sounds: true` plays that sound itself, once per end of game — then no unlock is handed on, only the
 *    milestones (one achievement, one sound).
 *
 * What is done with them: the unlock of a game without Steam gives a sound by rarity (< 5 % rare, < 20 % uncommon, else
 * common — common too when no share is known; see TIER_SOUNDS); « 100 % » when the last one is unlocked; « Plus que 2 »
 * when two are left. Each once per game and count. No React and no Decky import: Node runs this file in the tests. */
export type Tier = 'rare' | 'uncommon' | 'common';
export type Unlock = { appid: number; id: string; name: string; percent: number | null; tier: Tier; source: 'steam' | 'gamedeck' };
export type Milestone = { kind: 'complete' | 'almost'; appid: number; unlocked: number; total: number; title: string };

export const RARE = 5, UNCOMMON = 20;
/** The rarity of an achievement from the share of players who have it; unknown (missing, 0, out of range): common. */
export function tierOf(percent: unknown): Tier {
  const p = typeof percent === 'number' ? percent : Number(percent);
  if (percent === null || percent === undefined || !Number.isFinite(p) || p <= 0 || p > 100) return 'common';
  return p < RARE ? 'rare' : p < UNCOMMON ? 'uncommon' : 'common';
}
const share = (x: unknown): number | null => { const p = Number(x); return Number.isFinite(p) && p > 0 && p <= 100 ? p : null; };

/** Steam's own interface sounds (files of steamui/sounds, by name), played by Steam's own playback of them (the caller
 * hands it: cxPlayUiSound) — the one Audio Loader patches, so that the console's pack and the volume of the console's sounds apply;
 * never an `Audio` of Valve's file beside the pack.
 * A Steam game's achievement already sounds — Steam's toast, and Sound Toasts' achievement sound —
 * so ConsoleDeck adds none (two sounds at once before, the rare one being the sound of a game's launch). Only a game of
 * GameDeck without Steam, whose unlock Steam never tells, gets one when GameDeck does not play it: the achievement's own
 * sound for a rare one, the short toast under 20 %, nothing for the others (GameDeck's notification says it). */
export const TIER_SOUNDS: Record<Tier, string | null> = {
  rare: 'deck_ui_achievement_toast',
  uncommon: 'deck_ui_toast',
  common: null,
};
/** The sound of an unlock (a file of Steam's interface), or null: never for a Steam game (Steam has its own). */
export const soundOf = (u: Pick<Unlock, 'tier' | 'source'>): string | null => (u.source === 'steam' ? null : TIER_SOUNDS[u.tier] ?? null);
/** Plays an unlock's sound through `play` (Steam's playback of its interface sounds; false when it is not there). */
export function playTier(u: Pick<Unlock, 'tier' | 'source'>, play: (file: string) => boolean): boolean {
  const file = soundOf(u);
  if (!file) return false;
  try { return play(file) === true; } catch { return false; }
}

/** The milestones a count reaches: every achievement, or two left. */
export function milestonesOf(unlocked: number, total: number): Milestone['kind'][] {
  if (!(total > 0) || !(unlocked >= 0) || unlocked > total) return [];
  if (unlocked === total) return ['complete'];
  return total - unlocked === 2 ? ['almost'] : [];
}

const num = (x: unknown): number | null => { const n = Number(x); return x !== null && x !== undefined && x !== '' && Number.isFinite(n) ? n : null; };

/** One notification of Steam read: the achievement unlocked and the game's counts (null when Steam did not give them);
 * null when it is only a progress (12/50) or unreadable. */
export function readSteam(n: any): { unlock: Unlock; unlocked: number | null; total: number | null } | null {
  const appid = Number(n?.unAppID) >>> 0;
  const a = n?.achievement;
  if (!(appid > 0) || !a || typeof a !== 'object') return null;
  let item: any = typeof a.strID === 'string' ? a : null;
  if (!item) {   // the game's achievements: the one just unlocked is the latest
    const got = [...(Array.isArray(a.vecHighlight) ? a.vecHighlight : []), ...(Array.isArray(a.vecAchievedHidden) ? a.vecAchievedHidden : [])]
      .filter((x: any) => x && x.bAchieved !== false);
    item = got.sort((x: any, y: any) => (Number(y?.rtUnlocked) || 0) - (Number(x?.rtUnlocked) || 0))[0] || null;
  }
  if (item && item.bAchieved === false) return null;
  const max = Number(n?.nMaxProgress) || 0, cur = Number(n?.nCurrentProgress) || 0;
  if (max > 0 && cur < max) return null;
  const percent = share(item?.flAchieved);
  return {
    unlock: { appid, id: String(item?.strID || ''), name: String(item?.strName || ''), percent, tier: tierOf(percent), source: 'steam' },
    unlocked: num(a.nAchieved), total: num(a.nTotal),
  };
}

/** Steam's list of the player's achievements for a game: unlocked and total, or null. */
export async function steamCounts(client: any, appid: number): Promise<{ unlocked: number; total: number } | null> {
  try {
    const r = await client?.Apps?.GetMyAchievementsForApp?.(String(appid));
    const all = r?.data?.rgAchievements;
    if (!Array.isArray(all) || !all.length) return null;
    return { unlocked: all.filter((x: any) => x?.bAchieved === true).length, total: all.length };
  } catch { return null; }
}

/** A game's name, as Steam's library shows it ('' when unknown). */
export function gameName(appid: number, scope: any = globalThis): string {
  try { return String(scope?.appStore?.GetAppOverviewByAppID?.(appid)?.display_name || ''); } catch { return ''; }
}

type Known = { unlocked: number; total: number; ids: Set<string> | null };
export type AchievementDeps = {
  unlock: (u: Unlock) => void;
  milestone: (m: Milestone) => void;
  client?: any;     // SteamClient
  scope?: any;      // globalThis: GameDeckAchievements, its event, appStore
};

/** Listens while the plugin runs; returns what stops it all. */
export function startAchievements(deps: AchievementDeps): () => void {
  const scope = deps.scope ?? globalThis, client = deps.client ?? scope?.SteamClient;
  const unlocks: string[] = [], said: string[] = [];
  const once = (list: string[], key: string) => { if (list.includes(key)) return false; list.push(key); if (list.length > 128) list.shift(); return true; };
  const tell = (appid: number, unlocked: number, total: number, title: string) => {
    for (const kind of milestonesOf(unlocked, total)) {
      if (once(said, `${appid}:${kind}:${unlocked}/${total}`)) { try { deps.milestone({ kind, appid, unlocked, total, title }); } catch { /* never worth an error */ } }
    }
  };

  // Steam's games
  let sub: any = null, alive = true;
  const onSteam = async (n: any) => {
    const r = readSteam(n);
    if (!r) return;
    const { unlock } = r;
    if (unlock.id && !once(unlocks, `${unlock.appid}:${unlock.id}`)) return;   // the same unlock told twice
    try { deps.unlock(unlock); } catch { /* never worth an error */ }
    let counts = r.unlocked !== null && r.total !== null ? { unlocked: r.unlocked, total: r.total } : null;
    if (!counts) counts = await steamCounts(client, unlock.appid);
    if (alive && counts) tell(unlock.appid, counts.unlocked, counts.total, gameName(unlock.appid, scope));
  };
  try { sub = client?.GameSessions?.RegisterForAchievementNotification?.((n: any) => { void onSteam(n); }) || null; } catch { sub = null; }

  // GameDeck's games: what is known when we start (or when GameDeck loads after us) is the baseline, never announced
  const known = new Map<number, Known>();
  const face = () => { try { const f = scope?.GameDeckAchievements; return f && f.version === 1 ? f : null; } catch { return null; } };
  /** Whether GameDeck plays its achievements' sound itself — read at each end of game (GameDeck may load or update after us). */
  const voiced = () => { try { return face()?.sounds === true; } catch { return false; } };
  const baseline = () => {
    try { for (const s of face()?.list?.() || []) { const id = Number(s?.appid) >>> 0; if (id > 0 && !known.has(id)) known.set(id, { unlocked: Number(s.unlocked) || 0, total: Number(s.total) || 0, ids: null }); } } catch { /* nothing known */ }
  };
  const onGameDeck = (e: any) => {
    const id = Number(e?.detail?.appid) >>> 0;
    if (!(id > 0)) { baseline(); return; }
    let rec: any = null;
    try { rec = face()?.get?.(id) || null; } catch { rec = null; }
    if (!rec) { baseline(); return; }
    const appid = Number(rec.appid) >>> 0 || id;
    const items: any[] = Array.isArray(rec.items) ? rec.items : [];
    const ids = new Set(items.filter((x) => x?.unlocked === true).map((x) => String(x.id)));
    const now: Known = { unlocked: Number(rec.unlocked) || ids.size, total: Number(rec.total) || items.length, ids };
    const before = known.get(appid);
    known.set(appid, now);
    if (!before || now.unlocked <= before.unlocked) return;
    // the new ones: those not unlocked before; from a summary alone (no ids yet), the latest by their time of unlock
    const fresh = before.ids ? items.filter((x) => x?.unlocked === true && !before.ids!.has(String(x.id)))
      : items.filter((x) => x?.unlocked === true).sort((x, y) => (Number(y?.time) || 0) - (Number(x?.time) || 0)).slice(0, now.unlocked - before.unlocked);
    const rarest = fresh.map((x) => share(x?.percent)).filter((p): p is number => p !== null).sort((a, b) => a - b)[0] ?? null;
    // GameDeck plays the achievement's sound itself: a second one here would sound twice for one unlock
    if (!voiced()) try { deps.unlock({ appid, id: String(fresh[0]?.id || ''), name: String(fresh[0]?.name || ''), percent: rarest, tier: tierOf(rarest), source: 'gamedeck' }); } catch { /* never worth an error */ }
    tell(appid, now.unlocked, now.total, String(rec.title || ''));
  };
  baseline();
  try { scope?.addEventListener?.('gamedeck-achievements', onGameDeck); } catch { /* no events here */ }

  return () => {
    alive = false;
    try { sub?.unregister?.(); } catch { /* gone */ }
    sub = null;
    try { scope?.removeEventListener?.('gamedeck-achievements', onGameDeck); } catch { /* gone */ }
    known.clear();
  };
}
