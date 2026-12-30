/* Steam's interface keeps what a plugin's reload leaves behind (GameDeck: about 25 Mo of
 * its JavaScript heap at each frontend reload, measured with a full collection on a BC-250 — 119 Mo after a fresh start,
 * 1,4 Go after a day of updates, Steam's limit being 2,1 Go). ConsoleDeck restarts Steam's interface at
 * rest when its heap stays above a threshold, or after many plugin updates since Steam started — never with a game, a
 * transfer (GameDeck's or Steam's own downloads), a film, a remote session (Steam's Remote Play, the web remote, Decky
 * Toolkit), nor within six hours of the last one; the backend also requires the console's rest (no controller touched for
 * `idle_minutes`, no package manager, nothing holding the console) and keeps a line in ConsoleDeck's history. Setting
 * `steam_refresh` (on by default) turns it off. Nothing here runs a notification.
 *
 * A restart of Steam empties its tray of notifications. Before any restart ConsoleDeck decides alone (this one, the
 * reboot after a system update), the tray is read, never touched: the restart is done only when it is empty. A restart
 * asked by the player (the Updates page) is theirs. The backend also refuses while a new version of Steam's client waits
 * to be applied (steamrefresh.client_versions): that restart would change Steam's interface with nobody to look.
 *
 * A restart due that waits is never silent: what holds it goes to the backend (`report`, the Updates page says it), and a
 * memory that stays too high behind a lasting hold (the tray, a Steam update that waits) is said once per start of Steam
 * after HELD_SAY_MS (`say`: a notification that opens the Updates page, where « Redémarrer Steam maintenant » waits). */
import { remotePlayStore } from './ui/steamInternals';
import { gameRunning } from './game';
import { filmFullScreen } from './moments';
import { LEASE_SYMBOL } from './steamIdleLease';

/** The heap above which a restart is due, in Mo (8 × a fresh start's, about half of Steam's limit). */
export const HEAP_LIMIT_MB = 1000;
/** Plugin updates since Steam started after which a restart is due (each leaves a little: 10 × 25 Mo for GameDeck). */
export const UPDATES_LIMIT = 10;
/** The heap is read every … and must be above the limit twice in a row (the garbage of a moment is collected meanwhile). */
export const EVERY_MS = 10 * 60 * 1000;
/** Steam's start, its updates counted: kept on Steam's window, which outlives ConsoleDeck's own reloads. */
const COUNT = Symbol.for('consoledeck.pluginUpdates');
/** A memory too high held that long behind a lasting hold is said (once per start of Steam). */
export const HELD_SAY_MS = 60 * 60 * 1000;
/** The holds that do not end by themselves at rest: the tray (until the player reads it), a Steam update that waits, Steam's
 * updates held. The others (a game, a press, a transfer…) end on their own. */
export const LASTING_HOLDS = ['tray', 'client-update', 'held'];
const SAID = Symbol.for('consoledeck.heapHeldSaid');

export type Reading = { heapMb: number; updates: number };
/** Due when the heap was above the limit at the last two readings, or when enough plugins were updated. */
export function refreshDue(readings: Reading[], limitMb = HEAP_LIMIT_MB, updatesLimit = UPDATES_LIMIT): '' | 'heap' | 'updates' {
  const last = readings.slice(-2);
  if (last.length === 2 && last.every((r) => r.heapMb >= limitMb)) return 'heap';
  if (readings.length && readings[readings.length - 1].updates >= updatesLimit) return 'updates';
  return '';
}

/** What keeps Steam from being restarted now, seen from Steam's side ('' when nothing): a game, a film full screen, Steam's
 * own download, Steam's Remote Play, the web remote or another holder of the console's lease. */
export function frontBusy(scope: any = globalThis, store: any = steamStore()): string {
  try { if (gameRunning()) return 'game'; } catch { return 'game'; }
  if (filmFullScreen(scope)) return 'film';
  try {
    const o = scope.downloadsStore?.m_DownloadOverview;
    if (o && Number(o.update_appid) > 0 && !o.paused) return 'download';
  } catch { /* below */ }
  try {
    const streams = store?.m_remoteClientStreams;
    if (streams && (Array.isArray(streams) ? streams.length : Object.keys(streams).length)) return 'remote-play';
  } catch { /* below */ }
  try { if ((scope[LEASE_SYMBOL]?.holders?.() || []).length) return 'in-use'; } catch { /* below */ }
  return '';
}

/** How many notifications Steam's tray holds (window.NotificationStore, both clients), read only; null when it cannot be
 * read — then a restart decided by ConsoleDeck does not happen either. */
export function trayCount(scope: any = globalThis): number | null {
  try {
    const groups = scope.NotificationStore?.m_rgNotificationTray;
    if (!Array.isArray(groups)) return null;
    let n = 0;
    for (const g of groups) n += Array.isArray(g?.notifications) ? g.notifications.length : 1;
    return n;
  } catch { return null; }
}

/** 'tray' when Steam's tray is not known to be empty: a restart decided by ConsoleDeck would empty it. */
export function trayHolds(scope: any = globalThis): string {
  return trayCount(scope) === 0 ? '' : 'tray';
}

/** The answer to the backend's question before an automatic install or reboot (its `busy` event): what keeps the console
 * busy ('' when nothing); for a reboot, Steam's tray too — a restart would empty it. */
export function busyReply(purpose: string, busy: string, tray: () => string = () => trayHolds()): string {
  return busy || (purpose === 'reboot' ? tray() : '');
}

type Words = (fr: string, en: string) => string;
/** The notification said once when Steam's memory stays too high behind a lasting hold: [title, body]. */
export function heldNote(heap: number, held: string, tr: Words): [string, string] {
  const why = held === 'tray' ? tr('des notifications sont gardées dans Steam', 'notifications are kept in Steam')
    : held === 'client-update' ? tr('une mise à jour de Steam attend', 'a Steam update is waiting')
      : tr('les mises à jour de Steam sont suspendues', 'Steam updates are on hold');
  return [tr('Steam devrait redémarrer', 'Steam should restart'),
    tr(`La mémoire de son interface est à ${heap} Mo et il ne redémarre pas seul : ${why}. Choisissez le moment dans Mises à jour.`,
      `Its interface uses ${heap} MB and it won’t restart on its own: ${why}. Choose the moment in Updates.`)];
}

/** Steam's store of its Remote Play: the global of both clients, else the export of the old one (steamInternals). */
function steamStore(): any { return remotePlayStore(); }

/** Steam's heap now, in Mo (Steam's window: performance.memory); 0 when it does not say. */
export function heapMb(scope: any = globalThis): number {
  const used = Number(scope.performance?.memory?.usedJSHeapSize);
  return Number.isFinite(used) && used > 0 ? Math.round(used / 1048576) : 0;
}

/** Counts the plugins updated since Steam started: a plugin seen again under another version. Kept on Steam's window. */
export function countUpdates(plugins: { name?: string; version?: string }[], scope: any = globalThis): number {
  const box = (scope[COUNT] ??= { seen: {} as Record<string, string>, n: 0 });
  for (const p of plugins || []) {
    const name = String(p?.name || ''), version = String(p?.version || '');
    if (!name || !version) continue;
    if (box.seen[name] && box.seen[name] !== version) box.n += 1;
    box.seen[name] = version;
  }
  return box.n;
}

type Deps = { ask: (why: string, heap: number, updates: number) => Promise<any>; enabled: () => boolean; restart: () => void;
  /** What the watch finds, for the Updates page: a restart due (`why`) and what holds it (`held`), or `why` '' when none. */
  report?: (why: string, heap: number, updates: number, held: string) => void;
  /** Says once that the memory stays too high behind a lasting hold (`held`). */
  say?: (heap: number, held: string) => void;
  now?: () => number;
  /** What else keeps Steam from a restart now ('' when nothing): ConsoleDeck's rest page, whose black page and cut signal
   * would not be drawn again by the reloaded interface before the backend says so. */
  busy?: () => string;
  later?: (cb: () => void, ms: number) => unknown; cancel?: (h: unknown) => void; scope?: any };

/** Reads every EVERY_MS; when due and nothing is busy here, asks the backend (rest, last restart, history) and restarts. */
export function startSteamRefresh(d: Deps): () => void {
  const later = d.later || ((cb, ms) => setInterval(cb, ms)), cancel = d.cancel || ((h) => clearInterval(h as any));
  const scope = d.scope || globalThis;
  const readings: Reading[] = [];
  const now = d.now || (() => Date.now());
  let asking = false, told = '', heldSince = 0;
  // the state handed to the backend when it changes (or the memory moved by 100 Mo)
  const tell = (why: string, heap: number, updates: number, held: string) => {
    const key = `${why}|${held}|${Math.round(heap / 100)}`;
    if (key !== told) { told = key; try { d.report?.(why, heap, updates, held); } catch { /* next look */ } }
    const lasting = why === 'heap' && LASTING_HOLDS.includes(held);
    if (!lasting) { heldSince = 0; return; }
    heldSince ||= now();
    if (now() - heldSince >= HELD_SAY_MS && !scope[SAID]) {
      scope[SAID] = true;
      try { d.say?.(heap, held); } catch { /* the page says it */ }
    }
  };
  const look = async () => {
    if (asking) return;
    const updates = countUpdates(scope.DeckyPluginLoader?.plugins || [], scope);
    readings.push({ heapMb: heapMb(scope), updates });
    if (readings.length > 6) readings.shift();
    const why = refreshDue(readings), heap = readings[readings.length - 1].heapMb;
    const held = () => frontBusy(scope) || (d.busy ? d.busy() : '') || trayHolds(scope);
    if (!why || !d.enabled()) { tell('', heap, updates, ''); return; }
    const here = held();
    if (here) { tell(why, heap, updates, here); return; }
    asking = true;
    try {
      const r = await d.ask(why, heap, updates).catch(() => null);
      if (r?.ok && r.now && !held()) { d.restart(); return; }
      tell(why, heap, updates, r?.ok ? String(r.reason || 'busy') : 'no-answer');
    } finally { asking = false; }
  };
  void look();
  const h = later(() => void look(), EVERY_MS);
  return () => cancel(h);
}
