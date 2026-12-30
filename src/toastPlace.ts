/*The compact toast « au-dessus de la légende » (setting `toast_place`: 'theme', Steam's toasts where the theme
 * puts them, as before; 'legend', ConsoleDeck's own). A square icon and two lines, centred at the bottom, just above the
 * legend of buttons. Where it goes and what its page is told; Node runs this file as it is in the tests. */
export const TOAST_PLACES = ['theme', 'legend'] as const;
export type ToastPlace = typeof TOAST_PLACES[number];
export const TOAST_MS = 5000;       // shown, then 260 ms to go (the default of « Durée »)
export const TOAST_OUT_MS = 260;
export const TOAST_GAP_MS = 400;    // between two notifications of the queue: never two at once
/** « Durée » in Apparence (setting `toast_seconds`): how long each notification of the console stays. */
export const TOAST_SECONDS = [3, 5, 8, 12] as const;
export const toastMs = (settings: any) => {
  const s = Number(settings?.toast_seconds);
  return ((TOAST_SECONDS as readonly number[]).includes(s) ? s : TOAST_MS / 1000) * 1000;
};
export const TOAST_HEIGHT = 72;
export const TOAST_GAP = 12;        // between the toast and the legend

// The compact layer has no input. Explicit actions must stay in Steam's notification UI.
export const compactWanted = (settings: any, action?: () => void) => settings?.toast_place === 'legend' && !action;

/** Steam's tray keeps one entry per note that replaces (notices.ts `replace`: another plugin's note with a key, DeckLink's
 * reminder of an invitation under the key of its reception). The keys of the toasts drawn INTO the tray, for `windowMs`:
 * the same key again is drawn without a place in the tray (deckyToasts.ts withoutSteamTray) — the first entry stays, nothing
 * of the tray is ever read, moved or removed. A toast drawn elsewhere (the compact one, or without the tray) is not
 * counted: the next one of its key still reaches the tray once. */
export type TrayMemory = { inTray: (key?: string) => boolean; drawn: (key?: string) => void };
export function createTrayMemory(now: () => number = () => Date.now(), windowMs = 24 * 3600_000, max = 100): TrayMemory {
  const keys = new Map<string, number>();
  const prune = () => {
    const t = now();
    for (const [k, at] of keys) if (t - at >= windowMs) keys.delete(k);
    while (keys.size > max) keys.delete(keys.keys().next().value as string);
  };
  return {
    inTray(key) { if (!key) return false; prune(); return keys.has(key); },
    drawn(key) { if (!key) return; keys.delete(key); keys.set(key, now()); prune(); },
  };
}

/** The queue displays one notification at a time. Return false to defer a nonurgent notice while a game runs. */
export type ToastRoute<T> = { playing: () => boolean; enqueue: (t: T) => void };
export function routeToast<T extends { urgent?: boolean }>(t: T, r: ToastRoute<T>): boolean {
  if (!t.urgent && r.playing()) return false;
  r.enqueue(t);
  return true;
}

/** Recheck when a delayed toast can actually appear. A game may have started while another toast was showing. */
export function deferDuringGame(t: { urgent?: boolean; defer?: () => void }, quiet: boolean, playing: () => boolean): boolean {
  if (!t.defer || t.urgent || !quiet || !playing()) return false;
  t.defer();
  return true;
}

/** The queue: one notification drawn at a time, for `ms()`, then the next after a short gap. `draw` says false when it
 * could not draw (no page for the compact toast): the next one comes at once. The same `key` twice while waiting: the
 * newest only. Past MAX_QUEUED the oldest waiting goes (the history keeps it). */
export const MAX_QUEUED = 10;
export type QueueDeps<T> = {
  draw: (t: T, ms: number, current: () => boolean) => Promise<boolean> | boolean;
  hide: () => void;
  ms: () => number;
  later: (cb: () => void, ms: number) => unknown;
  cancel: (handle: unknown) => void;
};
export function createToastQueue<T extends { key?: string }>(d: QueueDeps<T>) {
  let waiting: T[] = [], busy = false, timer: unknown = null, round = 0;
  const pump = async () => {
    if (busy) return;
    const t = waiting.shift();
    if (!t) return;
    busy = true;
    const mine = ++round, ms = d.ms();
    let drawn = false;
    try { drawn = await d.draw(t, ms, () => mine === round); } catch { drawn = false; }
    if (mine !== round) return;                       // cleared meanwhile
    if (!drawn) { busy = false; void pump(); return; }
    timer = d.later(() => {                           // gone after its time and its way out; the next after a gap
      if (mine !== round) return;
      try { d.hide(); } catch { /* the next one still comes */ }
      timer = d.later(() => { if (mine !== round) return; timer = null; busy = false; void pump(); }, TOAST_GAP_MS);
    }, ms + TOAST_OUT_MS);
  };
  return {
    push(t: T) {
      waiting = [...(t.key ? waiting.filter((x) => x.key !== t.key) : waiting), t].slice(-MAX_QUEUED);
      void pump();
    },
    clear() { round++; waiting = []; busy = false; if (timer !== null) d.cancel(timer); timer = null; try { d.hide(); } catch { /* gone */ } },
    waiting: () => waiting.length,
    busy: () => busy,
  };
}

/** Its rectangle on the main window (CSS px): a third of the width, between 360 and 560, centred, above the legend. */
export function toastRect(screen: { width: number; height: number }, legend: number) {
  const width = Math.round(Math.min(560, Math.max(360, screen.width * 0.32), screen.width - 32));
  const y = Math.max(0, screen.height - Math.max(0, legend) - TOAST_GAP - TOAST_HEIGHT);
  return { x: Math.round((screen.width - width) / 2), y: Math.round(y), width, height: TOAST_HEIGHT };
}

/** The query of its page: the two lines, how long, still or not, the console's colours (the page checks each again), the
 * sender's picture (https: or data:image, ui/novaNotify.ts) and, for another plugin's notification, its place (« Catalogue »,
 * « Vidéos et directs »: notices.ts placeOf, never a plugin's name) before the body, unless the title says it already. */
export function toastQuery(t: { title: string; body: string; place?: string; image?: string }, calm: boolean, colors: Record<string, string> = {}, ms = TOAST_MS): string {
  const q = new URLSearchParams();
  const place = String(t.place || '').trim();
  const from = place && place.toLowerCase() !== String(t.title || '').trim().toLowerCase() ? place.slice(0, 40) : '';
  q.set('t', String(t.title || '').slice(0, 120));
  q.set('b', [from, String(t.body || '')].filter(Boolean).join(' · ').slice(0, 200));
  q.set('d', String(ms));
  if (calm) q.set('calm', '1');
  if (t.image && /^(https:\/\/|data:image\/(png|jpe?g|webp|gif);)/i.test(t.image) && t.image.length <= 2048) q.set('i', t.image);
  for (const k of ['ink', 'text', 'dim', 'accent', 'line']) if (colors[k]) q.set(k, colors[k]);
  return q.toString();
}
