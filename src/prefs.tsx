/* The settings as last read or saved, for what lives outside the panel (the quick access tabs, the toasts, the full-screen
 * pages), and the two settings of accessibility:
 *  - « Grands textes » (`large_text`): 17 px at least for every text of ConsoleDeck's panel and tabs (Decky's components
 *    carry Steam's sizes, down to 12 px: raised by a rule aimed at our own wrapper, `.cx-large`); the full-screen pages
 *    are drawn 1.25 times larger (their smallest text, 13 px, becomes 16 px; the usual 15 and 18 px become 19 and 22 px).
 *  - « Animations réduites » (`reduced_motion`): ConsoleDeck's toasts appear and go without sliding; our pages no longer
 *    lift or grow what has the focus. Steam draws the toasts: the rule that stills them aims only at the boxes holding our
 *    own mark (`.cx-toast-calm`, the toast's icon), in the windows where Steam draws toasts, and is taken away with the
 *    setting or with ConsoleDeck. */
import { useSyncExternalStore, type ComponentType, type CSSProperties, type ReactElement } from 'react';
import { findSP } from '@decky/ui';
import { cx } from './ui/console';

let current: Record<string, any> = {};
const subscribers = new Set<() => void>();
export const prefs = () => current;
export function setPrefs(settings: any) {
  if (!settings || typeof settings !== 'object') return;
  current = settings;
  for (const cb of Array.from(subscribers)) { try { cb(); } catch { /* one reader never stops the others */ } }
}
const subscribe = (cb: () => void) => { subscribers.add(cb); return () => { subscribers.delete(cb); }; };
export const usePrefs = () => useSyncExternalStore(subscribe, prefs);

export const largeText = (s: any = current) => s?.large_text === true;
export const reducedMotion = (s: any = current) => s?.reduced_motion === true;

// ---- for the whole console ------------------------------------------------------------------------
// « Taille du texte » and « Animations réduites » are the console's, not ConsoleDeck's alone: they write the charter's two
// variables on the root of every Steam window — --cx-text-scale (1, 1.15, 1.3: every full-screen page of the four plugins
// draws its text by cxPage/cxFont, which multiply by it) and --cx-motion (0: every duration of the charter, cxDur, is 0).
// BC250 Nova defines both at 1 on :root; this rule wins by !important, and goes with the setting or with ConsoleDeck.
export const TEXT_SCALES = [100, 115, 130] as const;
export const SCALE_ID = 'consoledeck-console-scale';
/** The text's scale as a factor (1, 1.15, 1.3); the former « Grands textes » reads as 1.3. */
export function textScale(s: any = current): number {
  const n = Number(s?.text_scale);
  if ((TEXT_SCALES as readonly number[]).includes(n)) return n / 100;
  return s?.large_text === true ? 1.3 : 1;
}
/** The rule written on each window's root: '' when both are at their default (nothing written then). */
export function scaleCss(s: any = current): string {
  const parts: string[] = [];
  const k = textScale(s);
  if (k !== 1) parts.push(`--cx-text-scale:${k} !important`);
  if (reducedMotion(s)) parts.push('--cx-motion:0 !important');
  return parts.length ? `html{${parts.join(';')}}` : '';
}
/** Writes (or takes away) the console's scale and motion in every Steam window open now. */
export function applyConsoleScale(s: any = current) {
  const css = scaleCss(s);
  for (const doc of steamDocuments()) {
    try {
      let el = doc.getElementById(SCALE_ID);
      if (!css) { el?.remove(); continue; }
      if (!el) { el = doc.createElement('style'); el.id = SCALE_ID; (doc.head || doc.documentElement).appendChild(el); }
      if (el.textContent !== css) el.textContent = css;
    } catch { /* that window refuses: it keeps Nova's sizes */ }
  }
}
export const dropConsoleScale = () => applyConsoleScale({});

// ---- in our own tree -----------------------------------------------------------------------------------------------------
export const LARGE_MIN_PX = 17;
const ACCESS_CSS = `
.cx-large *{font-size:${LARGE_MIN_PX}px !important;line-height:1.3 !important;}
.cx-calm .cx-item,.cx-calm .cx-item *{transition:none !important;animation:none !important;}
.cx-calm .cx-focus,.cx-calm .cx-focus-grow{transform:none !important;}
`;
/** Our accessibility rules: once in a panel or a page that uses the classes above. */
export function CxAccessStyle() { return <style>{ACCESS_CSS}</style>; }
/** The classes of a panel's wrapper, or of a full-screen page's root (`page`: its text grows by `pageZoom` instead). */
export const accessClass = (s: any = current, page = false) =>
  [largeText(s) && !page ? 'cx-large' : '', reducedMotion(s) ? 'cx-calm' : ''].filter(Boolean).join(' ') || undefined;
/** The zoom of a full-screen page's content (not of its root: its place under Steam's bar stays measured).
 * The pages drawn with cxPage/cxFont grow by --cx-text-scale already (no zoom: it would count twice);
 * `legacy` for a page still sized by cxSize (none left, the VPN page, the log and the curtain's editor take cxFont). */
export const pageZoom = (s: any = current, legacy = false): CSSProperties => {
  const k = textScale(s);
  return legacy && k !== 1 ? { zoom: k } : {};
};

// ---- the toasts ------------------------------------------------------------------------------------------------------------
export const CALM_ID = 'consoledeck-calm-toasts';
const levels = Array.from({ length: 8 }, (_, i) => `*:has(> ${'* > '.repeat(i)}.cx-toast-calm)`);
export const CALM_TOAST_CSS = `:is(${levels.join(', ')}):not(html):not(body){animation-duration:1ms !important;animation-delay:0s !important;transition-duration:1ms !important;transition-delay:0s !important;}`;

/** The documents where Steam may draw a toast: this one, Steam's main window, its other windows (the in-game overlay). */
export function steamDocuments(): Document[] {
  const docs = new Set<Document>();
  const add = (d: any) => { if (d && typeof d.createElement === 'function') docs.add(d); };
  try { add(document); } catch { /* no document */ }
  try { add(findSP()?.document); } catch { /* no main window */ }
  try {
    const pm = (globalThis as any).g_PopupManager;
    const list = pm?.GetPopups?.() ?? Array.from(pm?.m_mapPopups?.values?.() ?? []);
    for (const p of list as any[]) add(p?.m_popup?.document ?? p?.window?.document);
  } catch { /* no other window */ }
  return Array.from(docs);
}
/** The rule that stills our toasts, in each of those documents (once). */
export function ensureCalmToasts() {
  for (const doc of steamDocuments()) {
    try {
      if (doc.getElementById(CALM_ID)) continue;
      const style = doc.createElement('style');
      style.id = CALM_ID; style.textContent = CALM_TOAST_CSS;
      (doc.head || doc.documentElement).appendChild(style);
    } catch { /* that window refuses: its toasts slide as before */ }
  }
}
export function dropCalmToasts() {
  for (const doc of steamDocuments()) { try { doc.getElementById(CALM_ID)?.remove(); } catch { /* gone */ } }
}

/** Another plugin's logo, drawn by ConsoleDeck (ui/novaNotify.ts): marked the same way, so that it stays still too. */
export function calmLogo(logo: ReactElement): ReactElement {
  if (!reducedMotion()) return logo;
  ensureCalmToasts();
  return <span className="cx-toast-calm" style={{ display: 'block', width: '100%', height: '100%' }}>{logo}</span>;
}

/** The icon of a toast: the plugin's own, marked when the toasts are to stay still (the rule above finds the toast by it). */
export function toastIcon(Icon: ComponentType<{ style?: CSSProperties }>): ComponentType<{ style?: CSSProperties }> | ReactElement {
  if (!reducedMotion()) return Icon;
  ensureCalmToasts();
  return <span className="cx-toast-calm" style={{ display: 'block', width: '100%', height: '100%' }}>
    <Icon style={{ width: '100%', height: '100%', padding: '18%', boxSizing: 'border-box', color: cx.accent }} />
  </span>;
}
