/* One slider for every sound of the console's notifications. Decky Sound Toasts
 * plays its own sounds for Steam's notifications (a message, an achievement, a capture) through an Audio of its own, at
 * its categories' volumes (0,8 on a BC-250) times its « Master volume » — outside Steam's playback, so outside the gain of
 * « Volume des sons de l’interface » (soundVolume.ts). That slider now also sets Sound Toasts' master volume.
 *
 * Sound Toasts keeps its settings in Steam's localStorage under « sound-toasts:settings » and reads them once, when it
 * loads (then from a copy in memory). So: the stored master volume is written (only that field; its categories, files
 * and switches are never touched, and nothing is created when Sound Toasts has never saved its settings), and — once the
 * slider has settled — Sound Toasts' interface alone is loaded again by Decky (DeckyPluginLoader.importPlugin, the reload
 * Decky itself does after an update; its backend untouched, nothing of Steam reloaded), so that it reads the new value.
 * Nothing when the value is already the one stored. Everything is handed in: Node runs this file in the tests. */

export const SOUND_TOASTS = 'Decky Sound Toasts';
export const SOUND_TOASTS_KEY = 'sound-toasts:settings';
/** The pause after the last move of the slider before Sound Toasts is loaded again. */
export const SETTLE_MS = 1500;

type Storage = { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };

/** Sound Toasts' stored master volume set to `percent` (0..100): 'written', 'same' (already so) or 'none' (no settings of
 * Sound Toasts stored, unreadable, or no storage). */
export function writeMaster(storage: Storage | null, percent: number): 'written' | 'same' | 'none' {
  if (!storage) return 'none';
  const v = Math.max(0, Math.min(100, Math.round(Number(percent))));
  if (!Number.isFinite(v)) return 'none';
  let raw: string | null = null, cfg: any = null;
  try { raw = storage.getItem(SOUND_TOASTS_KEY); cfg = raw ? JSON.parse(raw) : null; } catch { return 'none'; }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return 'none';
  if (cfg.masterVolume === v) return 'same';
  try { storage.setItem(SOUND_TOASTS_KEY, JSON.stringify({ ...cfg, masterVolume: v })); } catch { return 'none'; }
  return 'written';
}

export type SoundToastsDeps = {
  storage: () => Storage | null;
  /** window.DeckyPluginLoader, or null. */
  loader: () => any;
  later?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
  warn?: (e: unknown) => void;
};

let pending: unknown = null;

/** Sound Toasts loaded again by Decky, when it runs: true when asked. */
export function reloadSoundToasts(loader: any, warn?: (e: unknown) => void): boolean {
  try {
    const p = (Array.isArray(loader?.plugins) ? loader.plugins : []).find((x: any) => x?.name === SOUND_TOASTS);
    if (!p || typeof loader.importPlugin !== 'function') return false;
    void Promise.resolve(loader.importPlugin(SOUND_TOASTS, p.version)).catch((e: unknown) => warn?.(e));
    return true;
  } catch (e) { warn?.(e); return false; }
}

/** The console's volume given to Sound Toasts: written at once, Sound Toasts loaded again `settle` ms after the last call
 * (0: now). What it returns: what writeMaster said. */
export function syncSoundToasts(percent: number, deps: SoundToastsDeps, settle = SETTLE_MS): 'written' | 'same' | 'none' {
  let storage: Storage | null = null;
  try { storage = deps.storage(); } catch { storage = null; }
  const r = writeMaster(storage, percent);
  if (r !== 'written') return r;
  const later = deps.later ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancel = deps.cancel ?? ((h: unknown) => clearTimeout(h as any));
  if (pending !== null) { try { cancel(pending); } catch { /* gone */ } pending = null; }
  const go = () => { pending = null; reloadSoundToasts(deps.loader(), deps.warn); };
  if (settle <= 0) go(); else pending = later(go, settle);
  return r;
}

/** On the console: Steam's localStorage and Decky's loader. */
export function soundToastsFollow(percent: unknown, settle = SETTLE_MS): 'written' | 'same' | 'none' {
  const n = Number(percent);
  return syncSoundToasts(Number.isFinite(n) ? n : 100, {
    storage: () => { try { return (globalThis as any).localStorage ?? null; } catch { return null; } },
    loader: () => { try { return (globalThis as any).DeckyPluginLoader ?? null; } catch { return null; } },
    warn: (e) => console.warn('[ConsoleDeck] Sound Toasts reload', e),
  }, settle);
}
