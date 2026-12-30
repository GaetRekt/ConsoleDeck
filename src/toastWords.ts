/* Two of Steam's notifications in the console's words, in French: « Manette connectée » and « Manette déconnectée », as the
 * console says it everywhere (Steam's French has « Contrôleur »).
 *
 * How: Steam reads a notification's words from its table of the current language (LocalizationManager.m_mapTokens) each time
 * it draws one. Only a line that says exactly Steam's French is changed; another language, another wording or another client
 * keeps its own. Stopped, the two lines say Steam's words again, unless someone changed them since. Read again after Steam
 * loaded another language (its own callback). No import: Node runs it as it is. */

export const WORDS: Record<string, [string, string]> = {
  Notification_ControllerConnected: ['Contrôleur connecté', 'Manette connectée'],
  Notification_ControllerDisconnected: ['Contrôleur déconnecté', 'Manette déconnectée'],
};

const table = (loc: any): any => { const m = loc?.m_mapTokens; return m && typeof m.get === 'function' && typeof m.set === 'function' ? m : null; };

function swap(loc: any, from: 0 | 1): number {
  let n = 0;
  try {
    const m = table(loc);
    if (m) for (const [token, pair] of Object.entries(WORDS)) if (m.get(token) === pair[from]) { m.set(token, pair[1 - from]); n += 1; }
  } catch { /* Steam's words stay */ }
  return n;
}

/** Puts the console's words in; what it returns gives Steam's back. */
export function startToastWords(loc: () => any): () => void {
  const manager = (() => { try { return loc() ?? null; } catch { return null; } })();
  swap(manager, 0);
  let watch: any = null;
  try { watch = manager?.m_cbkTokensChanged?.Register?.(() => swap(manager, 0)) ?? null; } catch { /* read once */ }
  return () => {
    try { (watch?.Unregister ?? watch?.unregister)?.call(watch); } catch { /* gone */ }
    swap(manager, 1);
  };
}
