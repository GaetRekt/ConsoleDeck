/* The buttons of the web remote, pressed inside Steam.
 *
 * Why not a virtual controller (uinput, as root): Steam would see one more controller — a new player in games, a
 * « controller connected » notice, a layout of its own — and every press would reach the game too. The remote is meant to
 * drive Steam's interface, so it goes through the same doors a plugin already uses to move in it:
 *  - Steam and the quick access menu: Steam's own router (Navigation.OpenSideMenu / OpenQuickAccessMenu / CloseSideMenus),
 *    as Decky opens its own menu;
 *  - the directions: Steam's gamepad event (`vgp_onbuttondown`, the one a Focusable's onButtonDown / onGamepadDirection
 *    receives) is sent to what has the focus; when nothing took it and the focus has not moved, the nearest element in
 *    that direction among Steam's navigation nodes takes it (`BTakeFocus`, as Steam's own buttons do and as NovaHome
 *    gives the focus on a BC-250);
 *  - A: a click on what has the focus (Steam's buttons and Focusables activate on a click as on A);
 *  - B: Steam's gamepad event first (a page that handles B itself), else a side menu closes, else the router goes back;
 *  - X and Y: Steam's gamepad event, for the pages that offer them.
 * While a game is on screen (`covered`), Steam's page is still there behind it, with a focus nobody sees: only the two menus
 * open then, and the other buttons work in them, never on that page.
 * The geometry below (`neighbour`) runs as it is in the tests (Node); the rest needs Steam. */

export type Rect = { left: number; top: number; right: number; bottom: number };
export type Dir = 'up' | 'down' | 'left' | 'right';

/** The index of the rectangle the focus should go to from `from` in direction `dir`; -1 when there is none. The nearest
 * along the direction wins, a rectangle that shares the row (or the column) being favoured over a nearer one beside it. */
export function neighbour(from: Rect, list: Rect[], dir: Dir): number {
  const cx = (from.left + from.right) / 2, cy = (from.top + from.bottom) / 2;
  let best = -1, bestScore = Infinity;
  list.forEach((r, i) => {
    const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    let along: number, across: number;
    if (dir === 'down' || dir === 'up') {
      if (dir === 'down' ? y <= cy + 1 : y >= cy - 1) return;
      along = Math.max(0, dir === 'down' ? r.top - from.bottom : from.top - r.bottom);
      across = Math.max(0, r.left - from.right, from.left - r.right);
    } else {
      if (dir === 'right' ? x <= cx + 1 : x >= cx - 1) return;
      along = Math.max(0, dir === 'right' ? r.left - from.right : from.left - r.right);
      across = Math.max(0, r.top - from.bottom, from.top - r.bottom);
    }
    const score = along + 3 * across;
    if (score < bestScore) { bestScore = score; best = i; }
  });
  return best;
}

// Steam's GamepadButton values (@decky/ui), written here so that this file needs no import.
export const BUTTON = { a: 1, b: 2, x: 3, y: 4, up: 9, down: 10, left: 11, right: 12 } as const;

type Steam = {
  navigation: { OpenSideMenu?: (m: number) => void; OpenQuickAccessMenu?: (t?: number) => void; CloseSideMenus?: () => void; NavigateBack?: () => void };
  focusController: () => any;
  documents: () => Document[];
  openSideMenu: () => number;      // 0 none, 1 main menu, 2 quick access (Steam's SideMenu)
  covered?: () => boolean;         // a game is on screen, over Steam's page
};

function navTreesOf(ctl: any): any[] {
  const out: any[] = [];
  try {
    for (const c of [ctl?.m_ActiveContext, ctl?.m_LastActiveContext, ...(Array.isArray(ctl?.m_rgAllContexts) ? ctl.m_rgAllContexts : [])])
      for (const t of c?.m_rgGamepadNavigationTrees || []) if (t && !out.includes(t)) out.push(t);
  } catch { /* no controller */ }
  return out;
}

/** Steam's navigation leaves shown in `doc`: element → node. */
function leaves(steam: Steam, doc: Document): Map<HTMLElement, any> {
  const out = new Map<HTMLElement, any>(), seen = new Set<any>();
  const stack = navTreesOf(steam.focusController()).map((t) => t?.m_Root || t?.Root).filter(Boolean);
  while (stack.length && seen.size < 20000) {
    const n = stack.pop(); if (!n || seen.has(n)) continue; seen.add(n);
    const kids = n.m_rgChildren || n.Children || [];
    for (const c of kids) stack.push(c);
    const el: HTMLElement | undefined = n.m_element || n.Element;
    if (kids.length || !el || el.ownerDocument !== doc || !el.isConnected) continue;
    const r = el.getBoundingClientRect(), view = doc.defaultView;
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > (view?.innerHeight ?? 1e5) || r.left > (view?.innerWidth ?? 1e5)) continue;
    if (el.closest('[aria-hidden="true"]') || (el as any).disabled) continue;
    out.set(el, n);
  }
  return out;
}

/** Steam's windows, those of its two menus included: a menu's window is in no list of popups, only in Steam's navigation. */
function windows(steam: Steam): Document[] {
  const docs = [...steam.documents()];
  for (const t of navTreesOf(steam.focusController())) {
    try { const d = (t.m_Root || t.Root)?.m_element?.ownerDocument; if (d && !docs.includes(d)) docs.push(d); } catch { /* closed window */ }
  }
  return docs;
}

/** What has Steam's gamepad focus now: the `.gpfocus` element of the window that has the focus, else of any window. */
export function focused(steam: Steam): HTMLElement | null {
  const docs = windows(steam);
  const pick = (d: Document) => d.querySelector('.gpfocus') as HTMLElement | null;
  for (const d of docs) { try { if (d.hasFocus() && pick(d)) return pick(d); } catch { /* closed window */ } }
  for (const d of docs) { try { const el = pick(d); if (el) return el; } catch { /* closed window */ } }
  try { const a = docs[0]?.activeElement as HTMLElement | null; return a && a !== docs[0].body ? a : null; } catch { return null; }
}

/** A mouse was used last (many games take one): Steam draws no focus and answers no arrow until a controller speaks. The
 * press then does what a controller's first one does: it shows where the focus is. False when the focus is shown already. */
function showFocus(steam: Steam): boolean {
  const ctl = steam.focusController();
  try {
    if (ctl?.m_navigationSourceSupportsFocus?.Value !== false || typeof ctl.UpdateSourceToGamepad !== 'function') return false;
    ctl.UpdateSourceToGamepad(true);
    return true;
  } catch { return false; }
}

function fire(el: HTMLElement | null, type: string, button: number, repeat = false): boolean {
  if (!el) return false;
  try {
    const view: any = el.ownerDocument?.defaultView || globalThis;
    const Ev = view.CustomEvent || CustomEvent;
    const ev = new Ev(type, { bubbles: true, cancelable: true, detail: { button, source: 1, is_repeat: repeat } });
    el.dispatchEvent(ev);
    return ev.defaultPrevented;
  } catch { return false; }
}

function take(node: any, el: HTMLElement): boolean {
  try {
    if (typeof node?.BTakeFocus === 'function') return node.BTakeFocus(3) !== false;
    if (typeof node?.TakeFocus === 'function') { node.TakeFocus(3); return true; }
  } catch { /* the page's own focus below */ }
  try { el.focus(); return true; } catch { return false; }
}

function move(steam: Steam, from: HTMLElement | null, dir: Dir): string {
  const doc = from?.ownerDocument || steam.documents()[0];
  if (!doc) return 'none';
  const map = leaves(steam, doc);
  const els = Array.from(map.keys()).filter((e) => e !== from && !(from && e.contains(from)));
  if (!els.length) return 'none';
  const rects = els.map((e) => e.getBoundingClientRect());
  let i: number;
  if (from) i = neighbour(from.getBoundingClientRect(), rects, dir);
  else i = rects.reduce((b, r, k) => (r.top + r.left < rects[b].top + rects[b].left ? k : b), 0);   // nothing focused: the first one
  if (i < 0) return 'edge';
  els[i].scrollIntoView?.({ block: 'nearest' });
  return take(map.get(els[i]), els[i]) ? 'moved' : 'none';
}

/** How long a press of the remote is held before its release (a real press lasts about as long). */
export const RELEASE_MS = 70;
/** How long after the release the focus is looked at again, before the nearest element is given it. */
export const SETTLE_MS = 60;
const DIRS = ['up', 'down', 'left', 'right'];

/** One press of the remote: a down, then its up RELEASE_MS later — never a button left down, so nothing repeats on its
 * own (on a BC-250 a down and an up sent at once moved NovaHome's strip by nine tiles for one press: the up never reached
 * what was holding the down). The up goes to what had the focus at the down and, when the focus moved meanwhile, to what
 * has it now. `repeat`: the phone holds the key (its page sends the press again while held), told to Steam as is_repeat.
 * Returns how it went through (for the log): 'menu', 'shown', 'page', 'sent', 'click'…; 'game' when a game hides what it would press. */
export function press(steam: Steam, name: string, later: (fn: () => void, ms: number) => void = (fn, ms) => { setTimeout(fn, ms); },
  repeat = false): string {
  const nav = steam.navigation;
  if (name === 'steam' || name === 'qam') {
    const want = name === 'steam' ? 1 : 2;
    if (steam.openSideMenu() === want) { nav.CloseSideMenus?.(); return 'menu-closed'; }
    if (want === 1) nav.OpenSideMenu?.(1); else nav.OpenQuickAccessMenu?.();
    return 'menu';
  }
  const button = (BUTTON as Record<string, number>)[name];
  if (!button) return 'unknown';
  const hidden = () => steam.covered?.() === true && !steam.openSideMenu();
  if (hidden()) return 'game';
  const el = focused(steam);
  if (!el && name !== 'b' && showFocus(steam)) return 'shown';
  if (name === 'a') {
    if (!el) return 'none';
    try { el.click(); return 'click'; } catch { return 'none'; }
  }
  const taken = fire(el, 'vgp_onbuttondown', button, repeat);
  later(() => {
    const now = focused(steam);
    for (const target of [el, now].filter((x, i, all) => x && (x as any).isConnected !== false && all.indexOf(x) === i))
      fire(target, 'vgp_onbuttonup', button);
    if (taken || name === 'x' || name === 'y') return;
    // Steam may have answered the event itself (the focus moved, a menu closed, a page went back); if not, once:
    later(() => {
      if (focused(steam) !== el || hidden()) return;      // hidden: the menu over the game has just closed
      if (DIRS.includes(name)) { move(steam, el, name as Dir); return; }
      if (steam.openSideMenu()) nav.CloseSideMenus?.(); else nav.NavigateBack?.();   // B
    }, SETTLE_MS);
  }, RELEASE_MS);
  return taken ? 'page' : 'sent';
}
