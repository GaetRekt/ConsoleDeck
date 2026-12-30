/*A plugin's panel opened from one of our pages (openPluginPanel) is left by ONE B, back to the
 * page — the decision, without Decky nor the DOM (Node runs this file in the tests; qamFocus.ts applies it). */

/** The panel opened from a page, by its plugin's name in Decky; null when none. */
export type FromPage = { name: string } | null;

/** Decky's active plugin went from `left` to `now` (null: its list). `close`: the menu closes (the player is back on the
 * page); `from`: what is still remembered. Another plugin opened meanwhile forgets the page. */
export function panelLeft(from: FromPage, left: string | null, now: string | null): { close: boolean; from: FromPage } {
  if (!from) return { close: false, from: null };
  if (left === from.name) return { close: !now, from: null };
  return { close: false, from: now && now !== from.name ? null : from };
}
