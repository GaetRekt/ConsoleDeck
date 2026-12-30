/* A page over everything, as the rest mode, the launch curtain and the compact toast draw it.
 * A page of Steam's main window alone stays under Steam's top bar and its legend of buttons, and under a game. Over it, a
 * view of Steam's main window (`CreateBrowserView`) loads a page of the backend (127.0.0.1), with Steam asked to keep that
 * layer composed over everything (UI composition « Notification ») — the way MediaDeck's picture in picture shows over a
 * game. The view never takes the focus: the page or the game under it keeps the controller. */
import { findSP } from '@decky/ui';
import { mainWindow as steamMainWindow, useComposition as holdWhileShown } from './ui/steamInternals';
import { cxConsoleLook } from './ui/console';
import { cxLookColours } from './ui/palettes';

// Steam keeps a window's layer composed over a game while someone asks for it: on both clients, the main window's own store
// (CompositionStateStore.Add/RemoveMinimumCompositionStateRequest, steamInternals.useComposition), one name per view.
export const NOTIFICATION = 1;       // EUIComposition.Notification
export function useComposition(level: number, name = 'ConsoleDeck.overlay') { holdWhileShown(level, name); }

export function mainWindow(): any { return steamMainWindow(); }

/** The main window in CSS pixels, as SetBounds takes them (1500 × 844 on a BC-250, not 1920 × 1080). */
export function screenOf(win: any = mainWindow()): { width: number; height: number } {
  const bw = win?.BrowserWindow || win?.m_BrowserWindow || null;
  return { width: bw?.innerWidth || 1280, height: bw?.innerHeight || 800 };
}

export type Rect = { x: number; y: number; width: number; height: number };

/** A view over everything of Steam's main window, loading `url` in `rect` (the whole window by default); what takes it
 * away. `showAfter` (ms): shown once its page had that long to draw (a small view has no black page under it). Null when
 * Steam offers no view. */
/**Every view ConsoleDeck opens over Steam is kept by name on Steam's window, which outlives
 * ConsoleDeck's own reloads. A view left by a load that went without closing it (a reload while a toast or the rest page
 * showed) stays composed over everything — a flat surface nobody can take away until Steam restarts. Opening a view of a
 * name closes the former one of that name first, and a new load closes every view a former load left (dropOrphanViews). */
const VIEWS = Symbol.for('consoledeck.overlayViews');
type Kept = Map<string, { destroy: () => void }>;
const kept = (scope: any = globalThis): Kept => { try { return (scope[VIEWS] ??= new Map()); } catch { return new Map(); } };

/** Closes every view a former load of ConsoleDeck left open; how many. Called once at load. */
export function dropOrphanViews(scope: any = globalThis): number {
  const all = kept(scope);
  let n = 0;
  for (const [name, view] of Array.from(all.entries())) { try { view.destroy(); } catch { /* gone with Steam */ } all.delete(name); n += 1; }
  return n;
}

export function overView(url: string, name: string, rect: Rect | null = null, win: any = mainWindow(), showAfter = 0, scope: any = globalThis): (() => void) | null {
  if (!url || typeof win?.CreateBrowserView !== 'function') return null;
  let v: any = null, b: any = null, timer: any = null;
  const views = kept(scope);
  const former = views.get(name);
  if (former) { try { former.destroy(); } catch { /* gone */ } views.delete(name); }
  try {
    v = win.CreateBrowserView(name);
    b = v?.GetBrowser?.() || v;
    const s = screenOf(win), r = rect || { x: 0, y: 0, width: s.width, height: s.height };
    b.SetBounds(Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height));
    try { b.SetFocus?.(false); } catch { /* the page under it keeps the controller */ }
    if (showAfter > 0) { try { b.SetVisible?.(false); } catch { /* shown below */ } }
    if (v.LoadURL) v.LoadURL(url); else b.LoadURL(url);
    if (showAfter > 0) timer = setTimeout(() => { try { b.SetVisible?.(true); } catch { /* gone */ } }, showAfter);
    else b.SetVisible?.(true);
  } catch {
    try { v?.Destroy?.(); } catch { /* gone */ }
    return null;
  }
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (timer) clearTimeout(timer);
    try { b?.SetVisible?.(false); } catch { /* going */ }
    try { v?.Destroy?.(); } catch { /* gone with Steam */ }
    if (views.get(name)?.destroy === close) views.delete(name);
  };
  views.set(name, { destroy: close });
  return close;
}

/** How high Steam's legend of buttons reaches from the bottom edge of its main window (CSS px; `fallback` when none is
 * drawn, during a game for instance): whatever spans the bottom edge, at most a fifth of the screen high. */
export function legendHeight(doc: Document | null | undefined = (() => { try { return findSP()?.document; } catch { return undefined; } })(), fallback = 40): number {
  try {
    const win = doc?.defaultView;
    if (!doc || !win) return fallback;
    const H = win.innerHeight, W = win.innerWidth;
    let top = H;
    for (const el of doc.elementsFromPoint(W / 2, H - 2) as HTMLElement[]) {
      if (el === doc.body || el === doc.documentElement) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom >= H - 2 && r.height > 0 && r.height < H / 5 && r.width > W / 2) top = Math.min(top, r.top);
    }
    return top < H ? Math.round(H - top) : fallback;
  } catch { return fallback; }
}

/** The console's colours as the main window computes them (the look's tag, ui/console.tsx), for a page that lives outside
 * it (the backend checks each); what the window does not give comes from the console's look at home itself. */
export function tokens(doc: Document | null | undefined = (() => { try { return findSP()?.document; } catch { return undefined; } })()): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const win = doc?.defaultView;
    if (doc && win) {
      for (const el of [doc.documentElement, doc.body]) {
        const css = win.getComputedStyle(el);
        for (const k of ['ink', 'text', 'dim', 'accent', 'line']) {
          const v = css.getPropertyValue(`--cx-${k}`).trim();
          if (v && !out[k]) out[k] = v;
        }
      }
    }
  } catch { /* the look below */ }
  try {
    const c = cxLookColours(cxConsoleLook(), 'home');
    for (const [k, v] of Object.entries({ ink: c.ink, text: c.text, dim: c.dim, accent: c.accent, line: c.line })) if (!out[k]) out[k] = v;
  } catch { /* the page keeps its own */ }
  return out;
}
