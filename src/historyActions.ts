/* What A does on a line of the history of the notifications (notificationHistory.tsx), apart from drawing it.
 *  - Another plugin's note handed with its own action (ui/novaNotify.ts `onClick`: DeckLink's « Accepter · lancer… » of an
 *    invitation) keeps that action for its line while the plugin runs: A on the line does what A on its toast did. The action
 *    lives in Steam's window only (never in the backend's file): a line read after a reload of ConsoleDeck, or once
 *    ACTION_MS have passed, opens its screen instead.
 *  - A line whose screen belongs to a plugin no longer there (uninstalled, turned off) is no stop of the focus: its route
 *    would open an empty page. Steam's own screens and ConsoleDeck's always open.
 * No import: Node runs this file in the tests. */
export const ACTION_MS = 24 * 3600_000;
export const MAX_ACTIONS = 40;

type Keyed = { source?: string; key?: string };
const idOf = (n: Keyed) => JSON.stringify([String(n.source || '').trim() || 'ConsoleDeck', String(n.key || '')]);

export type HistoryActions = {
  /** Keeps the action of a note with a key and an `onClick` (the newest of a key wins). */
  keep: (n: Keyed & { onClick?: unknown }) => void;
  /** The action of a line, while it is kept; undefined otherwise. */
  of: (n: Keyed) => (() => void) | undefined;
  clear: () => void;
};

export function historyActions(now: () => number = () => Date.now()): HistoryActions {
  const kept = new Map<string, { run: () => void; at: number }>();
  const prune = () => {
    const t = now();
    for (const [k, a] of kept) if (t - a.at >= ACTION_MS) kept.delete(k);
    while (kept.size > MAX_ACTIONS) kept.delete(kept.keys().next().value as string);
  };
  return {
    keep(n) {
      if (!n || !n.key || typeof n.onClick !== 'function') return;
      const id = idOf(n);
      kept.delete(id);
      kept.set(id, { run: n.onClick as () => void, at: now() });
      prune();
    },
    of(n) {
      if (!n || !n.key) return undefined;
      prune();
      return kept.get(idOf(n))?.run;
    },
    clear() { kept.clear(); },
  };
}

/** The first part of Steam's own screens (its router), and ConsoleDeck's: always there. */
export const STEAM_ROOTS = new Set(['library', 'settings', 'media', 'apprunning', 'search', 'steamweb', 'chat', 'store', 'friends',
  'downloads', 'controller', 'zoo', 'consoledeck']);

/** Whether A can open `route`: Steam's screens and ConsoleDeck's always; a plugin's screen only while a plugin gave Decky that
 * route (`routes`: the paths Decky's router knows, « /novahome/chat/:steamid? » covering « /novahome/chat/7656… »;
 * undefined when it cannot be read — then it opens, as before). */
export function routeOpen(route: string | undefined, routes: Set<string> | undefined): boolean {
  const r = String(route || '');
  if (!r.startsWith('/') || r.length < 2) return false;
  const first = r.split('/')[1] || '';
  if (STEAM_ROOTS.has(first)) return true;
  if (!routes) return true;
  if (routes.has(r) || routes.has(r.replace(/\/+$/, ''))) return true;
  for (const known of routes) {
    const base = String(known).replace(/\/:[^/]*\??$/, '').replace(/\/+$/, '');
    if (base.length > 1 && base !== known && (r === base || r.startsWith(base + '/'))) return true;
  }
  return false;
}

/** The paths Decky's router knows now (DeckyPluginLoader.routerHook.routerState._routes), or undefined. */
export function deckyRoutes(loader: any = (globalThis as any).DeckyPluginLoader): Set<string> | undefined {
  try {
    const r = loader?.routerHook?.routerState?._routes;
    if (!r || typeof r.forEach !== 'function') return undefined;
    const out = new Set<string>();
    r.forEach((_: unknown, k: unknown) => { if (typeof k === 'string') out.add(k); });
    return out;
  } catch { return undefined; }
}
