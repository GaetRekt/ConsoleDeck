/*A plugin's panel opened from one of ConsoleDeck's pages (« Sons de l’interface » opens Audio Loader's):
 * Steam left the focus on an element of the panel without words (Audio Loader's volume slider) — A did nothing, the player
 * had to press to find the first setting. The focus goes to the first named button of the smallest part of the panel
 * around it (Audio Loader: its pack, « Dreamy SFX »). Nothing is done when the focus already stands on a control with
 * words. Node runs this file in the tests: no import; the DOM is handed in. */

const words = (e: any) => String(e?.innerText || '').trim();
/** On screen: the other tabs of the menu stay in its document, hidden (seen on a BC-250: MediaDeck's « Ouvrir MediaDeck »). */
const visible = (e: any) => { try { const r = e.getBoundingClientRect?.(); return !r || (r.width > 0 && r.height > 0); } catch { return false; } };
const named = (root: any, active: any) => (Array.from(root?.querySelectorAll?.('.DialogButton') || []) as any[])
  .find((b) => b !== active && !b.disabled && !!words(b) && visible(b)) ?? null;

/** Where the focus should go in the quick access menu's document now: an element; 'stay' when the focus is already on a
 * control with words (or the player's choice cannot be judged); null when the panel is not drawn yet (try again a little
 * later). Seen on a BC-250: right after the opening the focus is still on a hidden tab's button (MediaDeck's « Ouvrir
 * MediaDeck », 0 × 0), then Steam leaves it on the plugin's icon in the column of tabs (no words): the pack's button is the
 * first named one in the smallest part of the menu around it that has one. */
export function panelStart(doc: any): any {
  const active = doc?.activeElement;
  if (!active || active === doc?.body || !visible(active)) return null;   // a hidden tab's button kept the focus a moment
  if (words(active) || active.classList?.contains?.('DialogButton')) return 'stay';
  let box = active.parentElement;
  for (let depth = 0; box && box !== doc.body && depth < 12; depth++, box = box.parentElement) {
    const first = named(box, active);
    if (first) return first;
  }
  return null;
}
