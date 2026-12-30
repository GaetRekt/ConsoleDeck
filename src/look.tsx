/* ConsoleDeck in the console's look (ui/console.tsx: the registry without a host, ui/palettes.ts: the palettes; the rules of
 * the copy and of the first start: lookSync.ts).
 *  - At its load, ConsoleDeck joins the registry like every console plugin (the tag `cx-look` of each Steam window, the
 *    place followed), and leaves it at its unload.
 *  - Once its settings are read: the stored look, its copy in the backend, the former settings (lookAtStart).
 *  - Then, whoever changes the console's look (ConsoleDeck's page Apparence or another plugin's): the copy follows, the size of
 *    the text and reduced motion become ConsoleDeck's own settings, Steam's « Réduire les mouvements » follows reduced
 *    motion, the theme's « Palette » follows the preset (only a theme that has that option), the console's screensaver its colours.
 *  - Every full-screen page of ConsoleDeck carries the look of its place (system) on its root: the same with and without a
 *    theme (useConsoleLook). */
import type { CSSProperties } from 'react';
import { CX_LOOK_KEY, CX_LOOK_REGISTRY, cxConsoleLook, cxLookJoin, cxLookSave, cxLookSetScope, cxOwnLook, useLook } from './ui/console';
import { cxLookClean, type CxLook } from './ui/palettes';
import { LOOK_ID, lookAtStart, lookPatch, type ThemeChoice } from './lookSync';

/** The look of ConsoleDeck's pages (their place: the settings), to spread on a page's root style. */
export function useConsoleLook(): CSSProperties {
  return useLook(LOOK_ID, 'system').vars;
}

/** The console's look as stored now, null when none is. */
export function storedLook(store: Storage | null = (() => { try { return (globalThis as any).localStorage ?? null; } catch { return null; } })()): CxLook | null {
  try {
    const raw = store?.getItem(CX_LOOK_KEY);
    if (raw == null) return null;
    return cxLookClean(JSON.parse(raw));
  } catch { return null; }
}

export type LookIO = {
  /** ConsoleDeck's settings now (prefs). */
  settings: () => any;
  /** Saves a patch of the settings in the backend; the settings saved are given back (applied by index.tsx). */
  save: (patch: Record<string, any>) => Promise<any>;
  /** The size and motion of a patch, applied at once to Steam's windows (before the backend answers). */
  applyNow: (settings: any) => void;
  /** Steam's own « Réduire les mouvements ». */
  steamMotion: (on: boolean) => Promise<boolean>;
  /** What the theme says of a former choice of colour (read once, the first time only). */
  themeChoice: () => Promise<ThemeChoice>;
  /** The theme's « Palette » set to a preset (nothing when the theme has no such option). */
  themePalette: (palette: string) => Promise<void>;
  /** The console's screensaver told the look's colours. */
  screensaver: () => void;
  warn?: (what: string, e: unknown) => void;
};

/** Joins the registry at once; `begin(settings)` once the backend's settings are read. Returns { begin, stop }. */
export function startLook(io: LookIO) {
  const leave = cxLookJoin(LOOK_ID);
  // ConsoleDeck sets the console: a setting of its own left by an older build is given back to the console
  try { if (cxOwnLook(LOOK_ID)) cxLookSetScope(LOOK_ID, 'console'); } catch { /* nothing kept */ }
  let seen = JSON.stringify(storedLook());
  let lastPalette = storedLook()?.palette ?? cxConsoleLook().palette;
  let begun = false, stopped = false;
  const warn = io.warn || ((what, e) => console.warn(`[ConsoleDeck] look: ${what}`, e));
  const changed = () => {
    if (!begun || stopped) return;
    const look = storedLook();
    const now = JSON.stringify(look);
    if (now === seen) return;                          // a preview of the moment, or nothing new: nothing saved
    seen = now;
    const s = io.settings() || {};
    const patch = lookPatch(look, s);
    if (patch) {
      if ('text_scale' in patch || 'reduced_motion' in patch) io.applyNow({ ...s, ...patch });
      void io.save(patch).catch((e) => warn('save', e));
      if ('reduced_motion' in patch) void io.steamMotion(!!patch.reduced_motion).catch(() => false);
    }
    const palette = (look || cxConsoleLook()).palette;
    if (palette !== lastPalette) { lastPalette = palette; void io.themePalette(palette).catch((e) => warn('theme palette', e)); }
    io.screensaver();
  };
  const registry = (): any => { try { const r = (globalThis as any)[CX_LOOK_REGISTRY]; return r?.subs instanceof Set ? r : null; } catch { return null; } };
  const sub = registry();
  sub?.subs.add(changed);
  const begin = async (settings: any) => {
    if (begun || stopped) return;
    const stored = storedLook();
    let theme: ThemeChoice = {};
    if (!stored && !(settings?.look && typeof settings.look === 'object') && settings?.look_migrated !== true) {
      try { theme = await io.themeChoice(); } catch { theme = {}; }
    }
    if (stopped) return;
    const { write, save } = lookAtStart(stored, settings || {}, theme);
    if (save) await io.save(save).catch((e) => warn('save', e));
    if (stopped) return;
    begun = true;
    seen = '';                                         // the first look is followed like any change (its size, its motion)
    if (write) { try { cxLookSave(LOOK_ID, write); } catch (e) { warn('storage', e); } }   // tells every plugin, the tags too
    changed();
  };
  return {
    begin,
    stop() {
      stopped = true;
      registry()?.subs.delete(changed);
      leave();
    },
  };
}
