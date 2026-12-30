/*Decky Ludusavi's own toasts (« Ludusavi Backup Complete - … », in English, with Decky's logo) are
 * turned off while ConsoleDeck copies the saves and says it in French through the console's queue — by Decky Ludusavi's
 * own `set_config`, its value of before kept by ConsoleDeck's backend (ludusaviquiet.py) and given back when ConsoleDeck
 * stops managing the saves. Without Decky Ludusavi, nothing. Everything is handed in: Node runs this file in the tests. */
export const LUDUSAVI = 'Decky Ludusavi';
export const LUDUSAVI_TOASTS = 'auto_backup_toast_enabled';

export type LudusaviQuietDeps = {
  /** Whether Decky Ludusavi is loaded in Decky. */
  loaded: () => boolean;
  /** Decky Ludusavi's `get_config(key)` and `set_config(key, value)`. */
  get: (key: string) => Promise<any>;
  set: (key: string, value: boolean) => Promise<any>;
  /** ConsoleDeck's backend: what to set ({set} or {}), then what was done. */
  plan: (current: any) => Promise<any>;
  done: (before: any, now: boolean) => Promise<any>;
};

/** One look: 'absent' (no Decky Ludusavi), 'kept' (nothing to change), 'set' (changed, and told to the backend), 'failed'. */
export async function quietLudusavi(d: LudusaviQuietDeps): Promise<'absent' | 'kept' | 'set' | 'failed'> {
  try {
    if (!d.loaded()) return 'absent';
    const current = await d.get(LUDUSAVI_TOASTS);
    const p = await d.plan(current === undefined ? null : current);
    if (!p || typeof p.set !== 'boolean') return 'kept';
    await d.set(LUDUSAVI_TOASTS, p.set);
    const now = await d.get(LUDUSAVI_TOASTS);
    if (now !== p.set) return 'failed';                // Decky Ludusavi did not keep it: no copy is kept either
    await d.done(current === undefined ? null : current, p.set);
    return 'set';
  } catch {
    return 'failed';
  }
}
