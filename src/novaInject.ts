/* Fallback for Steam's new client: BC250 Nova put in
 * Steam's windows by ConsoleDeck when CSS Loader no longer does it. No translation at run time: Nova's assembled sheets
 * carry each class under the name the current client gives it.
 *
 * The windows: every document Steam's React draws into (the main window « bigpicture », MainMenu, QuickAccess,
 * notificationtoasts — browser views of the same script, reached by the fibers' DOM nodes, no module needed) and the
 * popups of g_PopupManager. Each gets one <style data-nova="file"> per sheet whose targets name it (CSS Loader's names:
 * a window's title, a pattern such as « notificationtoasts.* », « bigpicture » for the main window). Steam's store, another
 * browser, is not reached here (left to CSS Loader, or to a later step through Decky's injectCssIntoTab).
 * CSS Loader's patch of the navigation (REQUIRE_NAV_PATCH: a node hidden by the theme is skipped by the D-pad) is made on
 * the prototype of a live node of a navigation tree (steamInternals.focusNavNodePrototype).
 *
 * OFF by default (`nova_own`); never while CSS Loader runs with Nova on. `stop()` takes every tag and the patch away.
 * No import: Node runs it as it is. */

export type NovaSheet = { file: string; targets: string[]; css: string };
export const NOVA_ATTR = 'data-nova';

/** The name CSS Loader matches a document by: « bigpicture » for Steam's main window, else its title. */
export function windowName(doc: any, main: any): string {
  try { if (doc && doc === main) return 'bigpicture'; } catch { /* below */ }
  try { return String(doc?.title || ''); } catch { return ''; }
}

/** Whether a sheet's target names this window (exact name, its name without « _uid… », or a pattern). */
export function targets(target: string, name: string): boolean {
  if (!target || !name) return false;
  if (target === name) return true;
  const bare = name.replace(/_uid\d+$/, '');
  if (target === bare) return true;
  if (/[.*+?^$()[\]{}|\\]/.test(target)) {
    try { return new RegExp(`^(?:${target})$`).test(name) || new RegExp(`^(?:${target})$`).test(bare); } catch { return false; }
  }
  return false;
}

/** The sheets of one window, in order. */
export function sheetsFor(sheets: NovaSheet[], name: string): NovaSheet[] {
  return (sheets || []).filter((s) => Array.isArray(s?.targets) && s.targets.some((t) => targets(t, name)));
}

/** Every document of Steam's script: the fibers' DOM nodes from React's root, Steam's popups, the given ones. */
export function steamDocuments(root: any, popups: Iterable<any> = [], extra: any[] = []): any[] {
  const docs = new Set<any>();
  const add = (d: any) => { try { if (d && d.nodeType === 9) docs.add(d); } catch { /* closed */ } };
  for (const d of extra) add(d);
  try { for (const p of popups) add(p?.m_popup?.document ?? p?.window?.document); } catch { /* none */ }
  let n = 0;
  const walk = (f: any) => {
    while (f && n < 50000) {
      n++;
      try { const s = f.stateNode; if (s && s.nodeType === 1) add(s.ownerDocument); } catch { /* gone */ }
      if (f.child) walk(f.child);
      f = f.sibling;
    }
  };
  try { walk(root?.current ?? root); } catch { /* as far as it went */ }
  return Array.from(docs);
}

/** Puts Nova's sheets in `doc` (once each; a changed sheet replaced); takes away ours that are no longer wanted. */
export function injectInto(doc: any, sheets: NovaSheet[]): number {
  let n = 0;
  try {
    const head = doc.head || doc.documentElement;
    const mine = new Map<string, any>();
    for (const el of Array.from(doc.querySelectorAll(`style[${NOVA_ATTR}]`)) as any[]) mine.set(el.getAttribute(NOVA_ATTR), el);
    const wanted = new Set(sheets.map((s) => s.file));
    for (const [file, el] of mine) if (!wanted.has(file)) el.remove();
    for (const s of sheets) {
      let el = mine.get(s.file);
      if (!el) { el = doc.createElement('style'); el.setAttribute(NOVA_ATTR, s.file); head.appendChild(el); }
      if (el.textContent !== s.css) el.textContent = s.css;
      n++;
    }
  } catch { /* that window refuses: drawn as Steam draws it */ }
  return n;
}

export function clearFrom(doc: any): void {
  try { for (const el of Array.from(doc.querySelectorAll(`style[${NOVA_ATTR}]`)) as any[]) el.remove(); } catch { /* gone */ }
}

/** CSS Loader's patch of the navigation: the D-pad skips a child whose element the theme hides (display: none). */
export function skipHiddenNav(proto: any): (() => void) | null {
  if (!proto || typeof proto.FindNextFocusableChildInDirection !== 'function') return null;
  const original = proto.FindNextFocusableChildInDirection;
  let active = true;
  const patched = function (this: any, ...args: any[]) {
    if (!active || !Array.isArray(this?.m_rgChildren)) return original.apply(this, args);
    try {
      const [start, dir, how] = args;
      const step = dir == 1 ? 1 : -1;   // Steam's own comparison (a direction may come as a string)
      for (let i = start + step; i >= 0 && i < this.m_rgChildren.length; i += step) {
        const node = this.m_rgChildren[i]?.FindFocusableNode?.(how);
        const el = node?.m_element;
        const view = el?.ownerDocument?.defaultView;
        if (node && (!el || !view || view.getComputedStyle(el).display !== 'none')) return node;
      }
      return null;
    } catch { return original.apply(this, args); }
  };
  proto.FindNextFocusableChildInDirection = patched;
  return () => {
    if (!active) return;
    active = false;
    if (proto.FindNextFocusableChildInDirection === patched) proto.FindNextFocusableChildInDirection = original;
  };
}

export type NovaHandle = { stop: () => void; refresh: () => number; windows: () => string[] };

/** Nova in every window Steam's script draws: now, and again on `refresh()` (a new popup: g_PopupManager's callback). */
export function injectNova(sheets: NovaSheet[], deps: { documents: () => any[]; main: () => any; navProto?: () => any; navPatch?: boolean;
  onPopup?: (cb: () => void) => void }): NovaHandle {
  let active = true;
  const touched = new Set<any>();
  const seen: string[] = [];
  const refresh = () => {
    if (!active) return 0;
    let n = 0;
    seen.length = 0;
    const main = deps.main();
    for (const doc of deps.documents()) {
      const name = windowName(doc, main);
      const mine = sheetsFor(sheets, name);
      if (!mine.length && !touched.has(doc)) continue;
      n += injectInto(doc, mine);
      touched.add(doc);
      if (mine.length) seen.push(name);
    }
    return n;
  };
  const unNav = deps.navPatch ? skipHiddenNav(deps.navProto?.()) : null;
  refresh();
  try { deps.onPopup?.(() => { if (active) setTimeoutSafe(refresh); }); } catch { /* new windows wait for the next refresh */ }
  return {
    refresh,
    windows: () => [...seen],
    stop() {
      if (!active) return;
      active = false;
      for (const d of touched) clearFrom(d);
      touched.clear();
      unNav?.();
    },
  };
}

// a popup's document is filled a moment after Steam says it exists
function setTimeoutSafe(fn: () => void) { try { (globalThis as any).setTimeout(fn, 400); } catch { fn(); } }
