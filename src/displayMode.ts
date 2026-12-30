/* DisplayMode — the resolution of the hub « Paramètres › Image », without drawing.
 * Pure: the modes Steam's display manager gives become a few choices; a change is a plan; the way back is a timer whose
 * clock is given. The rules of a BC-250, where a mode the TV refuses gives a black screen:
 *  - a mode that is not in Steam's own list is never written;
 *  - never during a game (the line is shown greyed, nothing is called);
 *  - after a change, the console comes back to the mode before by itself 15 s later unless « Garder » was pressed — the
 *    timer runs in Steam's interface, which keeps running behind a black screen; the focus starts on « Revenir ».
 * No import of React: Node runs this file in the tests. */
import type { DisplayInfo, DisplayModeInfo } from './steamSettings';

export const REVERT_MS = 15_000;
/** At most this many resolutions as pills; « Autres modes… » opens Steam's page for the rest. */
export const MAX_PILLS = 4;

export type Choice = { key: string; label: string; mode: DisplayModeInfo | null };

/** The screen in a player's words — « Téléviseur · 49 pouces · 1080p », « Écran · 27 pouces · 1440p » — never the
 * manufacturer's EDID string (« Toshiba America Info Systems Inc 49UHD_LCD_TV »), which only the technical details show.
 * A TV when its EDID name says so or when it measures 37 inches or more; the diagonal from the size the EDID gives in
 * millimetres; the definition from the current mode (« 4K » for 2160 lines). */
export function screenWords(d: Pick<DisplayInfo, 'name' | 'widthMm' | 'heightMm'> | null | undefined, mode: { width: number; height: number } | null | undefined,
  tr: (fr: string, en: string) => string): string {
  const w = Number(d?.widthMm) || 0, h = Number(d?.heightMm) || 0;
  const inches = w > 0 && h > 0 ? Math.round(Math.hypot(w, h) / 25.4) : 0;
  const tv = /(^|[^a-z])(tv|hdtv|television)([^a-z]|$)/i.test(String(d?.name || '').replace(/_/g, ' ')) || inches >= 37;
  const lines = Number(mode?.height) || 0;
  const definition = !mode ? '' : lines === 2160 ? '4K' : [720, 1080, 1440].includes(lines) ? `${lines}p` : sizeWords(mode);
  return [tv ? tr('Téléviseur', 'TV') : tr('Écran', 'Display'),
    inches > 0 && inches < 200 ? tr(`${inches}\u00a0pouces`, `${inches}-inch`) : '', definition].filter(Boolean).join(' · ');
}

/** « 1920 × 1080 » (a thin no-break space around × is the page's typography; the tests read the words). */
export const sizeWords = (m: { width: number; height: number }) => `${m.width} × ${m.height}`;

/** One mode per size: the best rate up to 60 Hz (a BC-250 drives a TV), else the lowest above; the sizes from the largest. */
export function bySize(modes: readonly DisplayModeInfo[]): DisplayModeInfo[] {
  const best = new Map<string, DisplayModeInfo>();
  for (const m of modes) {
    const k = `${m.width}x${m.height}`, had = best.get(k);
    const score = (x: DisplayModeInfo) => (x.hz <= 60.5 ? x.hz : -x.hz);
    if (!had || score(m) > score(had)) best.set(k, m);
  }
  return [...best.values()].sort((a, b) => b.width * b.height - a.width * a.height || b.width - a.width);
}

/** A TV's own shape (16:9), the sizes offered first: 4096 × 2160 or 1600 × 1200 are for Steam's page (« Autres modes »). */
const wide = (m: { width: number; height: number }) => Math.abs(m.width / m.height - 16 / 9) < 0.02;

/** The pills: « Automatique », then the TV's sizes (16:9 first, the current one always among them), at most MAX_PILLS. */
export function choices(d: DisplayInfo | null, auto: string): Choice[] {
  if (!d) return [];
  const all = bySize(d.modes);
  const sizes = [...all.filter(wide), ...all.filter((m) => !wide(m))];
  const current = d.modes.find((m) => m.id === d.current) || null;
  let shown = sizes.slice(0, MAX_PILLS);
  if (current && !shown.some((m) => m.width === current.width && m.height === current.height)) shown = [...shown.slice(0, MAX_PILLS - 1), sizes.find((m) => m.width === current.width && m.height === current.height) || current];
  // the mode in place is the one shown for its size, so that « chosen » is true of the mode Steam holds
  shown = shown.map((m) => (current && m.width === current.width && m.height === current.height ? current : m))
    .sort((a, b) => Number(wide(b)) - Number(wide(a)) || b.width * b.height - a.width * a.height);
  return [{ key: 'auto', label: auto, mode: null }, ...shown.map((m) => ({ key: `m${m.id}`, label: sizeWords(m), mode: m }))];
}

/** The pill in place: « Automatique » when Steam chooses (no override), else the current mode's. */
export function chosenKey(d: DisplayInfo | null): string {
  if (!d) return '';
  if (d.override === false) return 'auto';
  return d.current !== null ? `m${d.current}` : '';
}

export type Plan = { kind: 'set'; display: number; mode: number; rgbRange: number; back: Back } | { kind: 'auto'; display: number; back: Back } | { kind: 'none'; why: 'game' | 'unknown' | 'same' };
export type Back = { kind: 'set'; mode: number; rgbRange: number } | { kind: 'auto' };

/** What choosing `key` means, now: nothing during a game, nothing for a mode Steam does not list, nothing for the one in
 * place; else the write and the way back to what is there now. */
export function planChange(d: DisplayInfo | null, key: string, gameRunning: boolean): Plan {
  if (gameRunning) return { kind: 'none', why: 'game' };
  if (!d) return { kind: 'none', why: 'unknown' };
  if (key === chosenKey(d)) return { kind: 'none', why: 'same' };
  const back: Back = d.override === false || d.current === null ? { kind: 'auto' } : { kind: 'set', mode: d.current, rgbRange: d.rgbRange };
  if (key === 'auto') return { kind: 'auto', display: d.id, back };
  const id = Number(key.replace(/^m/, ''));
  const mode = d.modes.find((m) => m.id === id);
  if (!mode || !/^m\d+$/.test(key)) return { kind: 'none', why: 'unknown' };
  return { kind: 'set', display: d.id, mode: mode.id, rgbRange: d.rgbRange, back };
}

export type Clock = { set: (f: () => void, ms: number) => any; clear: (t: any) => void };

/** The way back after a change: `revert` runs once, after REVERT_MS, unless `keep()` or `cancel()` came first (a change
 * made elsewhere meanwhile cancels it: the player chose again in Steam's page, nothing is to be undone). */
export function revertTimer(revert: () => void, clock: Clock, ms = REVERT_MS) {
  let done = false;
  const t = clock.set(() => { if (!done) { done = true; revert(); } }, ms);
  const stop = () => { if (!done) { done = true; clock.clear(t); } };
  return { keep: stop, cancel: stop, back: () => { if (!done) { done = true; clock.clear(t); revert(); } }, pending: () => !done };
}
