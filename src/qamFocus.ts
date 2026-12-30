// Back from a plugin's panel, Decky shows its list of plugins again but gives the controller nothing to stand on: no
// button has the focus, the footer loses « Select », and it takes one or two presses of the D-pad to find it again.
// Put the focus back on the plugin just left, as a console menu does. Nothing is done while the player has already
// moved it, nor when the quick access menu is closed.
// The focus is given through Steam's navigation tree (ui/console.tsx, cxTakeFocus) — Steam's
// controller did not follow `button.focus()` — and the panel's first focus is the shared cxFocusPanelStart.

import { cxButtonName, cxFocusPanelStart, cxQuickAccessDocument, cxTakeFocus, cxWatchQuickAccessOpen } from './ui/console';
import { panelStart } from './panelFocus';
import { panelLeft, type FromPage } from './panelBack';
import { Navigation } from '@decky/ui';

function refocus(name: string, tries = 6) {
  const doc = cxQuickAccessDocument();
  if (!doc) return;
  const active = doc.activeElement as HTMLElement | null;
  if (active && active !== doc.body && active.closest('.gpfocus, .gpfocuswithin')) return;   // the player already moved
  const button = [...doc.querySelectorAll('.DialogButton')].find((b) => cxButtonName(b) === name) as HTMLElement | undefined;
  if (button) {
    cxTakeFocus(button);
    return;
  }
  if (tries > 0) setTimeout(() => refocus(name, tries - 1), 80);   // the list is still being drawn
}

/*A plugin's panel opened from one of our pages (openPluginPanel: Audio Loader, Sound Toasts,
 * Game Theme Music — hidden from Decky's list) took three B to get back: B left the panel for Decky's list, where the
 * hidden plugin has no line (no focus at all), B closed the menu, B again. Now the first B that leaves such a panel closes
 * the menu: the player is back on the page at once, as when the panel opened. Closing the menu otherwise forgets it, and
 * Decky shows its list again the next time (not the other plugin's panel, out of nowhere). */
let fromPage: FromPage = null;
export function notePanelFromPage(name: string) {
  fromPage = { name };
  const doc = cxQuickAccessDocument();
  if (!doc || watchedHide === doc) return;
  watchedHide?.removeEventListener('visibilitychange', onMenuHidden);
  watchedHide = doc;
  doc.addEventListener('visibilitychange', onMenuHidden);
}
let watchedHide: Document | null = null;
function onMenuHidden() {
  if (!watchedHide || watchedHide.visibilityState !== 'hidden' || !fromPage) return;
  fromPage = null;                     // the menu closed some other way: Decky opens on its list next time
  try { (window as any).DeckyPluginLoader?.deckyState?.setActivePlugin?.(null); } catch { /* Decky keeps the panel */ }
}
function closeMenu() {
  try { Navigation.CloseSideMenus?.(); } catch { /* the menu stays */ }
}

export function watchQuickAccessBack(): () => void {
  const state = (window as any).DeckyPluginLoader?.deckyState;
  const bus: EventTarget | undefined = state?.eventBus;
  if (!state || !bus?.addEventListener) return () => undefined;
  let open: string | null = state._activePlugin?.name ?? null;
  const onUpdate = () => {
    const now: string | null = state._activePlugin?.name ?? null;
    if (open !== now) {
      const step = panelLeft(fromPage, open, now);
      fromPage = step.from;
      if (step.close) { open = now; closeMenu(); return; }
    }
    if (open && !now) {
      const left = open;
      setTimeout(() => refocus(left), 120);
    }
    open = now;
  };
  bus.addEventListener('update', onUpdate);
  return () => {
    bus.removeEventListener('update', onUpdate);
    watchedHide?.removeEventListener('visibilitychange', onMenuHidden);
    watchedHide = null; fromPage = null;
  };
}

export const watchQuickAccessOpen = cxWatchQuickAccessOpen;
export const focusPanelStart = cxFocusPanelStart;

/** Another plugin's panel just opened from a page (openPluginPanel): the focus on its first setting when Steam left it on a
 * bare element (panelFocus.ts), watched for 1.5 s while the menu opens. The shared cxFocusPanelStart needs the
 * button's words, which a plugin's own panel does not promise (Audio Loader's is the pack in use). */
export function focusOpenedPanel(tries = 18): void {
  setTimeout(() => focusPanelNow(tries), tries === 18 ? 150 : 100);
}
function focusPanelNow(tries: number): void {
  const doc = cxQuickAccessDocument();
  const target = doc ? panelStart(doc) : null;
  if (target && target !== 'stay') cxTakeFocus(target as HTMLElement);
  // seen on a BC-250: Steam ends the menu's opening by giving the focus back to the plugin's icon, after a first take —
  // so the whole window is watched, the focus given again while it stands on something without words
  if (tries > 0) focusOpenedPanel(tries - 1);
}
