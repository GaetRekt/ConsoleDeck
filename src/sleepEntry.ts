/* « Mettre en veille » out of Steam's power menu while « Empêcher la mise en veille » is on.
 *
 * Steam draws that entry whatever systemd-logind answers (CanSuspend « no », the file of nosleep.py in place, and Steam
 * started again: seen on a BC-250), and this console does not come back from sleep. While both settings
 * are on (`no_suspend` and `hide_sleep_entry`, the second a switch of its own so that the entry comes back in one move),
 * the entry is hidden when the menu shows, and the controller's focus, which Steam puts on it, goes to « Annuler »: a
 * press of A too many only closes the menu. Nothing else is touched; with either setting off, the menu is Steam's own
 * again at its next opening. `SteamUIStore.OpenPowerMenu` cannot be wrapped (a fixed, non-writable property): what is
 * watched is the host of Steam's modal layer (the parent of `.ModalOverlayContent`), where its menus and dialogs open,
 * never the whole interface. Node runs this file as it is in the tests. */

export const SLEEP_WORDS = ['mettre en veille', 'veille', 'sleep', 'suspend', 'suspendre', 'ruhezustand', 'suspender'];

export type MenuItem = { text: string; tone: string };

/** The index of the sleep entry among the items of a menu, -1 when the menu is not Steam's power menu or has none:
 * the entry is named like sleep and not marked destructive, beside at least two destructive ones (shut down, restart). */
export function sleepIndex(items: MenuItem[]): number {
  if (!Array.isArray(items) || items.filter((i) => i && i.tone === 'destructive').length < 2) return -1;
  return items.findIndex((i) => i && i.tone !== 'destructive' && SLEEP_WORDS.includes(String(i.text || '').trim().toLowerCase()));
}

/** Hides the sleep entry of the power menus of `doc` (once each); true when one was hidden. */
export function hideIn(doc: any): boolean {
  let done = false;
  for (const menu of Array.from(doc?.querySelectorAll?.('[role="menu"]') || []) as any[]) {
    const nodes = Array.from(menu.querySelectorAll('[role="menuitem"]')) as any[];
    const at = sleepIndex(nodes.map((n) => ({ text: n.textContent || '', tone: n.getAttribute('tone') || '' })));
    if (at < 0) continue;
    const hidden = nodes[at], active = hidden.ownerDocument?.activeElement;
    const focused = active === hidden || !!hidden.classList?.contains?.('gpfocus');
    if (hidden.dataset?.cxHidden === '1' && !focused) continue;
    hidden.style.display = 'none';
    if (hidden.dataset) hidden.dataset.cxHidden = '1';
    try { nodes[nodes.length - 1].focus(); } catch { /* the focus stays where Steam put it */ }   // also when Steam put it back
    done = true;
  }
  return done;
}

/** The element Steam opens its menus and dialogs in: the parent of its modal layer, null when not drawn yet. */
export function modalHost(doc: any): any {
  try { return doc?.getElementById?.('GamepadUI_Full_Root')?.querySelector?.('.ModalOverlayContent')?.parentElement || null; } catch { return null; }
}

/** Watches the modal host of `doc()` and hides the sleep entry of each power menu that opens there while `wanted()`.
 * The host is looked for again every `retryMs` until found. The function returned stops everything. */
export function installSleepHide(doc: () => any, wanted: () => boolean, Observer: any = null,
  later: (fn: () => void, ms: number) => any = (fn, ms) => setTimeout(fn, ms), retryMs = 10000): () => void {
  let observer: any = null, stopped = false, pending = false;
  const look = () => {
    pending = false;
    if (!stopped && wanted()) hideIn(observer?.__host || null);
  };
  const attach = () => {
    if (stopped) return;
    const host = modalHost(doc());
    const Ctor = Observer || host?.ownerDocument?.defaultView?.MutationObserver;   // the main window's own
    if (!host || typeof Ctor !== 'function') { later(attach, retryMs); return; }
    observer = new Ctor((records: any[]) => {
      if (pending || !records.some((r) => r.addedNodes && r.addedNodes.length)) return;
      pending = true;
      later(look, 0);
      later(() => { if (!stopped && wanted()) hideIn(observer?.__host || null); }, 200);   // Steam sets its focus a moment later
    });
    observer.__host = host;
    observer.observe(host, { childList: true, subtree: true });
  };
  attach();
  return () => { stopped = true; try { observer?.disconnect(); } catch { /* gone with the window */ } observer = null; };
}
