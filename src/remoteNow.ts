/* What the console does now, for the phone's page: the game that runs, the downloads of Steam and of GameDeck. Read when
 * the page asks (remote.tsx), never by itself: Steam's own stores hold it all, and GameDeck already tells every page of its
 * transfers in a window event (`gamedeck-transfer-changed`, detail.feed.items) that is only kept here — nothing is asked of
 * GameDeck, nothing is shown of it when it is not there. No import: Node runs this file in the tests. */
export type Phase = 'download' | 'install' | 'update' | 'verify' | 'queued' | 'paused';
export type Transfer = { name: string; percent: number | null; phase: Phase; from: 'steam' | 'gamedeck' };
export type Game = { appid: number; name: string };

const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** The game Steam says is running: its main one first; null when none (or when Steam's store cannot be read). */
export function runningGame(scope: any = globalThis): (Game & { gameid: string }) | null {
  try {
    const store = scope.SteamUIStore;
    const list: any[] = store?.RunningApps && typeof store.RunningApps.length === 'number' ? Array.from(store.RunningApps as ArrayLike<any>) : [];
    const app = store?.MainRunningApp || list[0];
    const appid = num(app?.appid);
    return appid > 0 ? { appid, name: String(app.display_name || ''), gameid: String(app.gameid || appid) } : null;
  } catch { return null; }
}

/** A game is on screen and hides Steam's page: one runs and Steam's window stands on its page « the game runs » (elsewhere,
 * the player has gone back to Steam's interface over it). A page that cannot be read counts as hidden. */
export function gameOnScreen(path: () => unknown, scope: any = globalThis): boolean {
  if (!runningGame(scope)) return false;
  let at: unknown;
  try { at = path(); } catch { /* not read */ }
  return typeof at !== 'string' || !at || at.startsWith('/apprunning');
}

/** « Quitter le jeu » of the phone: the game it named, and no other (Steam's own « Quitter »). '' when Steam was asked. */
export function quitGame(appid: number, scope: any = globalThis): '' | 'no_game' | 'other_game' | 'steam' {
  const now = runningGame(scope);
  if (!now) return 'no_game';
  if (now.appid !== appid) return 'other_game';
  try {
    const apps = scope.SteamClient?.Apps;
    if (typeof apps?.TerminateApp !== 'function') return 'steam';
    apps.TerminateApp(now.gameid, false);
    return '';
  } catch { return 'steam'; }
}

/** Steam's download in progress, on this console (never another machine's its page may show). */
export function steamTransfer(scope: any = globalThis): Transfer | null {
  try {
    const o = scope.downloadsStore?.LocalDownloadOverview ?? scope.downloadsStore?.DownloadOverview;
    const appid = num(o?.update_appid);
    if (!appid) return null;
    const name = String(scope.appStore?.GetAppOverviewByAppID?.(appid)?.display_name || '');
    if (!name) return null;
    // nothing known of its size and not paused: a game Steam only checks after it was played, not a download
    const share = (done: unknown, total: unknown) => (num(total) > 0 ? Math.floor(Math.min(1, Math.max(0, num(done) / num(total))) * 100) : null);
    const percent = share(o.update_bytes_downloaded, o.update_bytes_to_download) ?? share(o.update_bytes_processed, o.update_bytes_to_process);
    if (percent === null && !o.paused) return null;
    return { name, from: 'steam', phase: o.paused ? 'paused' : o.update_is_install ? 'download' : 'update', percent };
  } catch { return null; }
}

// ---- GameDeck's transfers --------------------------------------------------------------------------------------------------

export const FEED_EVENT = 'gamedeck-transfer-changed';
const STALE_MS = 20 * 60 * 1000;      // a feed nobody renewed for so long (GameDeck gone) is no longer believed
const PHASES: Record<string, Phase> = { downloading: 'download', installing: 'install', extracting: 'install', verifying: 'verify', queued: 'queued' };
let items: any[] = [], heard = 0;

/** Keeps the last feed GameDeck told; returns what stops it. */
export function listenToGameDeck(target: any = globalThis): () => void {
  const on = (e: any) => { const list = e?.detail?.feed?.items; if (Array.isArray(list)) { items = list; heard = Date.now(); } };
  try { target.addEventListener?.(FEED_EVENT, on); } catch { /* no window */ }
  return () => { try { target.removeEventListener?.(FEED_EVENT, on); } catch { /* gone */ } items = []; heard = 0; };
}

export function gameDeckTransfers(now = Date.now()): Transfer[] {
  if (!heard || now - heard >= STALE_MS) return [];
  const out: Transfer[] = [];
  for (const x of items) {
    const phase = PHASES[String(x?.status || '')], name = String(x?.title || x?.payload_title || '').trim();
    if (!phase || !name) continue;
    const raw = phase === 'install' ? x.install_progress : x.progress, n = Number(raw);
    out.push({ name, phase, from: 'gamedeck', percent: raw === null || raw === undefined || raw === '' || !Number.isFinite(n) || n < 0 || phase === 'queued' ? null : Math.floor(Math.min(100, n)) });
  }
  return out;
}

/** The answer to the phone: what moves first, what waits after. */
export function consoleNow(scope: any = globalThis, now = Date.now()): { game: Game | null; downloads: Transfer[] } {
  const g = runningGame(scope), steam = steamTransfer(scope);
  const all = [...(steam ? [steam] : []), ...gameDeckTransfers(now)];
  const waits = (t: Transfer) => (t.phase === 'queued' || t.phase === 'paused' ? 1 : 0);
  return { game: g ? { appid: g.appid, name: g.name } : null, downloads: all.sort((a, b) => waits(a) - waits(b)).slice(0, 4) };
}
