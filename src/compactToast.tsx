/*ConsoleDeck's notifications, at the place chosen in Apparence (setting `toast_place`):
 *  - 'theme' (the default): Steam's toasts through the charter (cxToast), where BC250 Nova puts them;
 *  - 'legend': ConsoleDeck's own compact toast, a square icon and two lines centred just above the legend of buttons,
 *    drawn as the rest's black is (overlayView.tsx: a view of Steam's main window over everything, its page served by
 *    the backend). One at a time, in order; the same rule over a game as cxToast (nothing unless urgent).
 * The compact toast never takes focus. A sender's actionable notification therefore uses Steam's toast instead.
 * The history keeps the text from either style. */
import { useEffect, useSyncExternalStore, type ComponentType, type CSSProperties, type ReactElement } from 'react';
import { callable } from '@decky/api';
import { cxLevelOf, cxPlayLevelSound, cxToast, type CxLevel } from './ui/console';
import { refresh as gameNow } from './game';
import { prefs, reducedMotion } from './prefs';
import { filmFullScreen } from './moments';
import { NOTIFICATION, legendHeight, overView, screenOf, tokens, useComposition } from './overlayView';
import { compactWanted, createToastQueue, createTrayMemory, deferDuringGame, routeToast, toastMs, toastQuery, toastRect } from './toastPlace';
import { withoutSteamTray } from './deckyToasts';
import { playMessageSound } from './messageSound';

const toastUrl = callable<[], any>('toast_url');

/*Every notification of the console comes here (ui/novaNotify.ts: MediaDeck, NovaHome, GameDeck hand
 * theirs to ConsoleDeck), and one queue draws them, one at a time, for the time chosen in Apparence (« Durée »), at the
 * place chosen: the compact view, or Steam's toast through the charter (cxToast without `source`: drawn here, never sent
 * back to the queue). */
type Toast = { title: string; body: string; icon: ComponentType<{ style?: CSSProperties }> | ReactElement; onClick?: () => void; urgent?: boolean;
  source?: string; place?: string; image?: string; key?: string; defer?: () => void; fallbackClick?: () => void; level?: CxLevel;
  /**A trial asked on a page (« Écouter », Apparence's « Essayer »): ConsoleDeck's own compact view
   * and the level's sound, never Steam's toast — nothing is left in Steam's tray. */
  trial?: boolean;
  /** false for a toast of Decky or of another plugin (deckyToasts.ts): Steam's toast without a place in its tray —
   * the queue showed it and the history keeps it. */
  tray?: boolean;
  /** A person's message: drawn silent, the message sound played beside it (messageSound.ts). */
  message?: boolean;
  /** The same `key` replaces the former note (notices.ts `replace`): once in Steam's tray, never a second entry there. */
  replace?: boolean };
type Shown = { id: number; url: string } | null;
let shown: Shown = null, serial = 0;
const subscribers = new Set<() => void>();
function publish(s: Shown) { shown = s; for (const cb of Array.from(subscribers)) { try { cb(); } catch { /* one reader never stops the others */ } } }
const subscribe = (cb: () => void) => { subscribers.add(cb); return () => { subscribers.delete(cb); }; };
const quiet = () => prefs().quiet_in_game !== false;
// MediaDeck full screen is a game for the notifications (moments.ts)
const busyScreen = () => gameNow() || filmFullScreen();
const deferred = (t: Toast) => deferDuringGame(t, quiet(), busyScreen);

/** The compact view: false when its page cannot be had (not drawn — never Steam's toast as well; the history keeps it). */
async function drawCompact(t: Toast, ms: number, current: () => boolean): Promise<boolean> {
  const r = await toastUrl().catch(() => null);
  if (!current()) return false;
  if (!r?.ok || !r.url) { console.warn('[ConsoleDeck] compact toast: no page', r?.error || ''); return false; }
  if (deferred(t)) return false;
  publish({ id: ++serial, url: `${r.url}?${toastQuery(t, reducedMotion(), tokens(), ms)}` });
  return true;
}

/**The compact view is a page of its own, without a sound: the level's sound is played beside it
 * (charter: by importance, never by where it shows), as Steam's toast plays it. */
async function compactWithSound(t: Toast, ms: number, current: () => boolean): Promise<boolean> {
  // a trial is heard even when its view cannot be drawn — a message's own sound for « Écouter un message »
  if (t.trial) { if (t.message) playMessageSound(); else cxPlayLevelSound(cxLevelOf(t)); }
  const drawn = await drawCompact(t, ms, current);
  if (drawn && !t.trial) { if (t.message) playMessageSound(); else cxPlayLevelSound(cxLevelOf(t)); }
  return drawn;
}

// the keys whose toast is already in Steam's tray (toastPlace.ts createTrayMemory)
const tray = createTrayMemory();
const queue = createToastQueue<Toast>({
  draw: (t, ms, current) => {
    if (deferred(t)) return false;
    if (t.trial || compactWanted(prefs(), t.onClick)) return compactWithSound(t, ms, current);
    const steam = () => cxToast({ title: t.title, body: t.body, icon: t.icon, onClick: t.onClick ?? t.fallbackClick, urgent: true, duration: ms, level: t.message ? 'info' : t.level ?? (t.urgent ? 'action' : 'info') });
    const replacing = !!t.replace && tray.inTray(t.key);
    const drawn = t.tray === false || replacing ? withoutSteamTray(steam) : steam();
    if (drawn && t.replace && t.tray !== false && !replacing) tray.drawn(t.key);
    if (drawn && t.message) playMessageSound();
    return drawn;
  },
  hide: () => { if (shown) publish(null); },
  ms: () => toastMs(prefs()),
  later: (cb, ms) => setTimeout(cb, ms),
  cancel: (h) => clearTimeout(h as any),
});

/** A notification of the console, at the place chosen; false when it could not show (a game runs and it is not urgent). */
export function consoleToast(t: Toast): boolean {
  return routeToast(t, { playing: () => quiet() && busyScreen(), enqueue: (x) => queue.push(x) });
}

const TRIAL_KEY = 'cx-trial';

/**A trial asked by the player on a page — the level's sound and ConsoleDeck's compact view, above
 * the buttons, wherever the notifications are set to show: never Steam's toast, so nothing stays in Steam's tray, and
 * never the history. Shown even over a game (asked). */
export function trialToast(t: Omit<Toast, 'trial' | 'urgent' | 'onClick'>): boolean {
  // one trial waits at most: presses in a row replace it, instead of ten trials and their sounds played late
  return consoleToast({ ...t, trial: true, urgent: true, key: TRIAL_KEY });
}

/** Drops what waits and what shows (ConsoleDeck going). */
export function stopToasts() { queue.clear(); publish(null); }

function ToastView({ url }: { url: string }) {
  useComposition(NOTIFICATION, 'ConsoleDeck.toast');
  useEffect(() => overView(url, 'consoledeck-toast', toastRect(screenOf(), legendHeight()), undefined, 120) || undefined, [url]);
  return null;
}

/** Drawn by curtain.tsx's OverlayHost (Decky's global component). */
export function ToastHost() {
  const s = useSyncExternalStore(subscribe, () => shown);
  return s ? <ToastView key={s.id} url={s.url} /> : null;
}
