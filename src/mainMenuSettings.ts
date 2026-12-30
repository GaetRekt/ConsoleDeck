/* One door « Paramètres »: the entry « Paramètres » of Steam's
 * main menu opens the console's hub (/consoledeck/settings) instead of Steam's own settings; the hub's first line, « Réglages
 * avancés de Steam », opens Steam's (/settings). Steam keeps drawing the entry, its icon, its place, its sound and its
 * controller navigation: only the `route` of its own item is changed, in what Steam's menu component renders.
 *
 * How (the way GameDeck, ROMDeck and DeckLink already add their entries): Steam draws the menu from the shared JS context into
 * its « MainMenu » window, one function component (props `loggedIn`, `menuOpen`) that maps items `{key, route, active, label,
 * icon}` to Steam's route item; the « settings » item routes to « /settings ». That component is wrapped on its React fiber.
 * The rules of the chain (two plugins wrapping over each other can otherwise pile up hundreds of layers): every wrapper
 * keeps what it wrapped under a key ending in « MainMenuOriginal »; a wrapper of ConsoleDeck already in the chain (under
 * another plugin's, or left by the version before an update) is taken over, never wrapped again; a chain whose end is not
 * reached is left alone.
 *
 * The safe way back: when ConsoleDeck stops (or the hub broke this session: hubBroke()), the wrapper renders Steam's menu
 * untouched — the entry opens Steam's page again. Steam's structure not recognised: nothing changes and the reason is kept
 * (status()). Cost: one look at start, when a menu window is made and every 15 s outside a game (one property read when in
 * place); nothing during a game. No import of Steam or Decky beyond React: the tests run it in Node. */
import { cloneElement, isValidElement } from 'react';

export const MENU_KEY = 'settings';
export const STEAM_ROUTE = '/settings';
const CHAIN_MAX = 4096;
export const RECHECK_MS = 15000;
const MISS_MAX_MS = 60000;
/** Wrappers of one id a chain may hold when it wants the top (startMenuWrapper `onTop`). */
export const ON_TOP_MAX = 3;

export type DoorStatus = { patched: boolean; rendered: boolean; reason: string; scans: number; wrappers: number };
let state: DoorStatus = { patched: false, rendered: false, reason: 'off', scans: 0, wrappers: 0 };
export const status = (): DoorStatus => ({ ...state });

/** The hub broke while drawing (its error boundary): the door gives the entry back to Steam until ConsoleDeck starts again. */
let broke = false;
export function hubBroke() { broke = true; }

/** Steam's menu as rendered, with the « settings » item routed to `route`. `done` false when no such item is found (the tree
 * is then given back as it came). */
export function withHubDoor(out: any, route: string): { tree: any; done: boolean } {
  if (!isValidElement(out)) return { tree: out, done: false };
  const children = (out.props as any)?.children;
  const lists: any[] = Array.isArray(children) ? children : [children];
  const isItem = (x: any) => isValidElement(x) && (x as any).key === MENU_KEY && typeof (x.props as any)?.route === 'string';
  for (let i = 0; i < lists.length; i++) {
    const list = lists[i];
    const items: any[] | null = Array.isArray(list) ? list : null;
    if (items) {
      const at = items.findIndex(isItem);
      if (at < 0) continue;
      const item = items[at];
      if ((item.props as any).route !== STEAM_ROUTE && (item.props as any).route !== route) return { tree: out, done: false };
      if ((item.props as any).route === route) return { tree: out, done: true };
      const next = items.slice();
      next[at] = cloneElement(item, { route });
      const nextLists = lists.slice();
      nextLists[i] = next;
      return { tree: Array.isArray(children) ? cloneElement(out, undefined, ...nextLists) : cloneElement(out, undefined, next), done: true };
    }
    if (isItem(list) && (list.props as any).route === STEAM_ROUTE) {
      const nextLists = lists.slice();
      nextLists[i] = cloneElement(list, { route });
      // a menu with one child keeps its parent: the item alone would lose the menu's own element
      return { tree: cloneElement(out, undefined, ...nextLists), done: true };
    }
  }
  return { tree: out, done: false };
}

/** The wrappers around Steam's menu component, outermost first; `complete` false when the end was not reached. */
export function wrapperChain(type: any, max = CHAIN_MAX): { chain: any[]; complete: boolean } {
  const chain: any[] = [];
  let current = type;
  for (let i = 0; typeof current === 'function' && i < max; i++) {
    chain.push(current);
    let key = '';
    try { key = Object.keys(current).find((name) => name.endsWith('MainMenuOriginal')) || ''; } catch { key = ''; }
    if (!key) return { chain, complete: true };
    current = current[key];
  }
  return { chain, complete: typeof current !== 'function' };
}

function fiberOf(el: Element): any {
  for (const key of Object.keys(el)) if (key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')) return (el as any)[key];
  return null;
}

/** Steam's menu component above a `role="menu"` element of a main menu window. */
export function findMenu(doc: Document): { fiber: any; host: Element } | null {
  let hosts: Element[] = [];
  try { hosts = Array.from(doc.querySelectorAll('[role="menu"]')); } catch { return null; }
  for (const host of hosts) {
    let fiber = fiberOf(host);
    for (let depth = 0; fiber && depth < 14; depth++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (typeof fiber.type === 'function' && props && typeof props === 'object' && 'menuOpen' in props && 'loggedIn' in props) return { fiber, host };
    }
  }
  return null;
}

/** The documents of Steam's main menu windows (MainMenu_uid…), from its navigation trees and its popups. */
export function menuDocuments(win: any = globalThis): Document[] {
  const out = new Set<Document>();
  const named = (name: unknown) => /^MainMenu/i.test(String(name || ''));
  try {
    const nav = win.SteamUIStore?.m_GamepadNavigationManager ?? win.FocusNavController;
    for (const ctx of nav?.m_rgAllContexts ?? []) for (const tree of ctx?.m_rgGamepadNavigationTrees ?? []) {
      const doc = tree?.m_window?.document || tree?.m_Root?.m_element?.ownerDocument;
      if (doc && named(doc.title)) out.add(doc);
    }
  } catch { /* navigation internals changed */ }
  try {
    win.g_PopupManager?.m_mapPopups?.forEach?.((popup: any, name: string) => {
      const doc = popup?.m_popup?.document || popup?.window?.document;
      if (doc && named(name)) out.add(doc);
    });
  } catch { /* popup manager internals changed */ }
  return [...out];
}

type Patch = { fiber: any; original: (...a: any[]) => any; wrapped: any; host: Element };
type Wrapped = { setState: (patch: Partial<DoorStatus>) => void; get: () => DoorStatus };

/** One wrapper of ConsoleDeck around Steam's menu component, named `id` (its keys `__<id>MainMenuOriginal` and
 * `__<id>MainMenuRender`), put in place and kept there: `render` gets what the menu draws and gives what is shown. The
 * returned function takes it away (the menu is drawn as it came). */
export function startMenuWrapper(id: string, name: string, render: (out: any) => any, st: Wrapped,
  opts: { win?: any; playing?: () => boolean; onGame?: (cb: (running: boolean) => void) => () => void; onTop?: boolean } = {}): () => void {
  const win = opts.win ?? globalThis;
  const mark = `__${id}MainMenuOriginal`, live = `__${id}MainMenuRender`;
  let stopped = false, patch: Patch | null = null, timer: any, misses = 0;
  st.setState({ reason: 'waiting_for_main_menu', patched: false, rendered: false });
  const draw = (out: any) => (stopped ? out : render(out));
  const restore = () => {
    if (!patch) return;
    let onTop = false;
    for (const f of [patch.fiber, patch.fiber?.alternate]) if (f && f.type === patch.wrapped) { f.type = patch.original; onTop = true; }
    // under another plugin's wrapper it cannot be taken out: it stays as a pass-through, and is taken over next time
    if (!onTop && patch.wrapped[live] === draw) patch.wrapped[live] = null;
    patch = null;
  };
  const install = (found: { fiber: any; host: Element }) => {
    const current = found.fiber.type;
    const { chain, complete } = wrapperChain(current);
    st.setState({ wrappers: Math.max(0, chain.length - 1) });
    if (!complete) { st.setState({ patched: false, reason: 'menu_wrapper_chain_too_long' }); return; }
    const mine = chain.filter((fn) => live in fn && typeof fn[mark] === 'function');
    // `onTop`: a wrapper of its own under another plugin's is left as a pass-through and a new one goes over everything —
    // at most ON_TOP_MAX of them in the chain, so that two plugins that both want the top never pile up layers
    const own = opts.onTop && chain[0] !== mine[0] && mine.length < ON_TOP_MAX ? undefined : mine[0];
    if (own) {
      own[live] = draw;
      patch = { fiber: found.fiber, original: own[mark], wrapped: own, host: found.host };
      st.setState({ patched: true, reason: st.get().rendered ? 'door_rendered' : 'door_ready' });
      return;
    }
    const original = current;
    const wrapped: any = function ConsoleDeckMainMenu(this: any, props: any) {
      const out = original.call(this, props);
      const now = wrapped[live];
      return typeof now === 'function' ? now(out) : out;
    };
    wrapped[mark] = original;
    wrapped[live] = draw;
    try { Object.defineProperty(wrapped, 'name', { value: name }); } catch { /* the name stays */ }
    for (const f of [found.fiber, found.fiber.alternate]) if (f) f.type = wrapped;
    patch = { fiber: found.fiber, original, wrapped, host: found.host };
    st.setState({ patched: true, wrappers: chain.length, reason: 'door_ready' });
  };
  const inPlace = () => {
    if (!patch || !patch.host.isConnected || patch.wrapped[live] !== draw) return false;
    const { chain } = wrapperChain(patch.fiber.type);
    if (opts.onTop && chain[0] !== patch.wrapped && chain.filter((fn) => live in fn && typeof fn[mark] === 'function').length < ON_TOP_MAX) return false;
    return chain.includes(patch.wrapped);
  };
  const scan = () => {
    timer = undefined;
    if (stopped) return;
    if (opts.playing?.()) return;                       // in a game: nothing; the end of the game looks again
    try {
      if (!inPlace()) {
        restore();
        st.setState({ scans: st.get().scans + 1 });
        let found: { fiber: any; host: Element } | null = null;
        for (const doc of menuDocuments(win)) { found = findMenu(doc); if (found) break; }
        if (found) install(found);
        else st.setState({ patched: false, reason: 'waiting_for_main_menu' });
      }
    } catch { st.setState({ reason: 'scan_failed' }); }
    misses = patch ? 0 : misses + 1;
    timer = setTimeout(scan, patch ? RECHECK_MS : Math.min(MISS_MAX_MS, 2000 * misses));
  };
  const soon = (ms = 300) => { if (stopped) return; clearTimeout(timer); timer = setTimeout(scan, ms); };
  let unregister: (() => void) | null = null;
  try {
    const handle = win.g_PopupManager?.AddPopupCreatedCallback?.((popup: any) => {
      try { if (/^MainMenu/i.test(String(popup?.GetName?.() ?? popup?.m_strName ?? ''))) soon(); } catch { /* not a menu */ }
    });
    unregister = () => { try { handle?.Unregister?.(); } catch { /* gone */ } };
  } catch { unregister = null; }
  const offGame = opts.onGame?.((running) => { if (running) { clearTimeout(timer); timer = undefined; } else soon(0); }) ?? (() => undefined);
  soon(0);
  return () => {
    stopped = true;
    clearTimeout(timer); timer = undefined;
    offGame(); unregister?.();
    restore();
    st.setState({ patched: false, rendered: false, reason: 'off' });
  };
}

/** Puts the door in place and keeps it there; the returned function takes it away (Steam's entry routes to Steam again). */
export function startHubDoor(route: string, opts: { win?: any; playing?: () => boolean; onGame?: (cb: (running: boolean) => void) => () => void } = {}): () => void {
  broke = false;
  const render = (out: any) => {
    if (broke) return out;
    try {
      const r = withHubDoor(out, route);
      if (r.done !== state.rendered) state = { ...state, rendered: r.done, reason: r.done ? 'door_rendered' : 'settings_item_not_found' };
      return r.tree;
    } catch { state = { ...state, rendered: false, reason: 'door_render_failed' }; return out; }
  };
  return startMenuWrapper('consoledeck', 'ConsoleDeckMainMenu', render,
    { setState: (p) => { state = { ...state, ...p }; }, get: () => state }, opts);
}
