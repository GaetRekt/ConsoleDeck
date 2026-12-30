/* ConsoleDeck and the console's look (ui/palettes.ts, ui/console.tsx: `cx.look.v1` in Steam's shared storage, the
 * registry without a host). ConsoleDeck sets the console's look (its page Apparence has no « scope »), and it is the one
 * plugin with a backend that lasts: it keeps a copy of the look in its settings file, so that a look survives Steam's
 * storage being emptied, and it turns its own former settings into the look once.
 * No React and no Decky import here: Node runs this file as it is in the tests.
 *
 *  - At the start (lookAtStart): the stored look wins and the copy follows it; no stored look but a copy: the copy is put
 *    back; neither, the first time: the former « Taille du texte », « Animations réduites » and the theme's accent chosen by
 *    the player become the look (cxLookMigrate) — nothing is written when they were all at their default.
 *  - On each change of the console's look (lookPatch): the copy follows (none kept for the default look: nothing left
 *    behind), and ConsoleDeck's own `text_scale` / `reduced_motion` — which its toasts, its panel, its web remote and its
 *    launch curtain read — follow the look's size and motion. */
import { CX_PALETTE_IDS, cxLookClean, cxLookColours, cxLookDiff, cxLookMigrate, cxOver, type CxLook, type CxPaletteId } from './ui/palettes';

/** ConsoleDeck's name in the registry (it never has a setting of its own: it sets the console's). */
export const LOOK_ID = 'ConsoleDeck';

/** The settings of the backend this file reads and writes. */
export type LookSettings = { look?: unknown; look_migrated?: boolean; text_scale?: number; large_text?: boolean; reduced_motion?: boolean };

/** The look as the backend keeps it: null for the default look (nothing to keep). */
export function lookCopy(look: CxLook | null): CxLook | null {
  if (!look) return null;
  const clean = cxLookClean(look);
  return Object.keys(cxLookDiff(clean)).length ? clean : null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The size of the text of ConsoleDeck's settings, in percent (the former « Grands textes » reads as 130). */
export function settingsTextPct(s: LookSettings): number {
  const n = Number(s?.text_scale);
  if (n === 115 || n === 130) return n;
  if (n === 100) return 100;
  return s?.large_text === true ? 130 : 100;
}

/** What the theme says of a choice of colour made by the player before the palettes: its former accent when it was not
 * its default, its « Palette » (Nova 3) when it was not its default. */
export type ThemeChoice = { accent?: string; palette?: string };
const PALETTE_NAMES: Record<string, CxPaletteId> = { escales: 'escales', 'veillée': 'veillee', veillee: 'veillee', craie: 'craie', ardoise: 'ardoise', 'menthe 2026': 'menthe' };

/** The former settings as a look (cxLookMigrate, and the theme's palette when the player had chosen one). */
export function formerLook(s: LookSettings, theme: ThemeChoice = {}): CxLook {
  const look = cxLookMigrate({ textPct: settingsTextPct(s), calm: s?.reduced_motion === true, accent: theme.accent });
  const named = PALETTE_NAMES[String(theme.palette || '').trim().toLowerCase()];
  if (named && (CX_PALETTE_IDS as readonly string[]).includes(named)) look.palette = named;
  return look;
}

/** At ConsoleDeck's start: what to put in Steam's storage (`write`, null: nothing) and what to save in the backend
 * (`save`, null: nothing). `stored`: the console's look as stored now (null when none is). */
export function lookAtStart(stored: CxLook | null, s: LookSettings, theme: ThemeChoice = {}): { write: CxLook | null; save: Record<string, any> | null } {
  const save: Record<string, any> = {};
  let write: CxLook | null = null;
  if (stored) {
    let look = cxLookClean(stored);
    if (s.look_migrated !== true) {                  // another plugin wrote a look first: the size and motion of before join it
      const former = formerLook(s, theme);
      const merged = cxLookClean({ ...look, ...(look.text === undefined && former.text ? { text: former.text } : {}),
        ...(look.calm === undefined && former.calm ? { calm: true } : {}) });
      if (!same(merged, look)) { write = merged; look = merged; }
    }
    const copy = lookCopy(look);
    if (!same(copy, s.look)) save.look = copy;
  } else if (s.look && typeof s.look === 'object') {
    write = cxLookClean(s.look);                     // Steam's storage was emptied: the copy is put back
  } else if (s.look_migrated !== true) {
    const former = formerLook(s, theme);
    if (lookCopy(former)) { write = former; save.look = lookCopy(former); }
  }
  if (s.look_migrated !== true) save.look_migrated = true;
  return { write, save: Object.keys(save).length ? save : null };
}

/** After a change of the console's look: what the backend saves (null: nothing differs). The size and the motion of the
 * look become ConsoleDeck's own settings; the copy follows the look. */
export function lookPatch(look: CxLook | null, s: LookSettings): Record<string, any> | null {
  const clean = cxLookClean(look || {});
  const patch: Record<string, any> = {};
  const copy = lookCopy(look ? clean : null);
  if (!same(copy, s.look)) patch.look = copy;
  const pct = clean.text ?? 100;
  if (pct !== settingsTextPct(s)) patch.text_scale = pct;
  const calm = clean.calm === true;
  if (calm !== (s.reduced_motion === true)) patch.reduced_motion = calm;
  return Object.keys(patch).length ? patch : null;
}

/** The colours the console's screensaver draws with: the console's look at home (its accent and its ink). */
export function screensaverColours(look: CxLook | null): { accent: string; ink: string } {
  const c = cxLookColours(cxLookClean(look || {}), 'home');
  return { accent: c.accent, ink: c.ink };
}

/** The colours of ConsoleDeck's pages outside Steam — the web remote on the phone, the time on the rest's black
 * (py_modules/consoledeck/page_look.py) —: the console's look in ConsoleDeck's place (the settings), its keys and their
 * pressed shade laid over the ink. No colour is written here: all come from the palette. */
export const PAGE_LOOK_KEYS = ['ink', 'raised', 'key', 'key2', 'line', 'text', 'dim', 'mute', 'accent', 'onAccent', 'warn', 'clock'] as const;
export function pageColours(look: CxLook | null): Record<(typeof PAGE_LOOK_KEYS)[number], string> {
  const c = cxLookColours(cxLookClean(look || {}), 'system');
  return { ink: c.ink, raised: c.raised, key: cxOver(c.text, c.ink, 0.1), key2: cxOver(c.text, c.ink, 0.14), line: c.line, text: c.text,
    dim: c.dim, mute: cxOver(c.text, c.ink, 0.55), accent: c.accent, onAccent: c.onAccent, warn: c.warn,
    // the rest's time: the dim words a third lit on the ink (never seen from far, never marking the screen)
    clock: cxOver(c.dim, c.ink, 0.34) };
}
