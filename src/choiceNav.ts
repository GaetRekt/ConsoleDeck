/* A row of choices (the page's pills: « Volume du test », « Après »…; Appearance's rows: « Wi-Fi,
 * Bluetooth et mode avion » with « Masquer »…). Entering the row from above or below, the focus lands on the choice in
 * place, not on the row's first one (Steam's navigation: the row prefers its child marked `preferredFocus`); and the
 * legend says what A is about: « Choisir » on another choice, nothing on the choice in place (A leaves it as it is; « A Choisi » would read as a state). Node runs this file in the tests: no import. */

/** NavEntryPositionPreferences.PREFERRED_CHILD of @decky/ui (its enum: FIRST 0, LAST 1, MAINTAIN_X 2, MAINTAIN_Y 3). */
export const PREFERRED_CHILD = 4;

/** The props of the row holding the choices. */
export const choiceRowNav = { navEntryPreferPosition: PREFERRED_CHILD } as const;

/** The props of one choice: the one in place is the row's preferred child, and A's words in the legend ('' hides A: on the
 * choice in place, A does nothing). `chosen` stays for the callers' sake; it is no longer shown. */
export function choiceNav(on: boolean, disabled: boolean, words: { choose: string; chosen?: string }) {
  return { preferredFocus: on, legendOk: disabled || on ? '' : words.choose };
}

/** The block of a row of choices: its title, its choices (and what is said under them). Spread on the element that holds
 * them all. */
export const CHOICE_ROW = { 'data-cx-choices': '' } as const;

/** Brings a choice that takes the focus into view with its whole row, its title included: coming back from below, the
 * choice alone was brought in, and the title of the row stayed under Steam's top bar (« Volume du test »). The page's `scroll-padding-top` still keeps its room above. Outside such a row, the element itself. */
export function showChoiceRow(el: any, smooth = true): void {
  try {
    const box = el?.closest?.('[data-cx-choices]') || el;
    box?.scrollIntoView?.({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
  } catch { /* left where it is */ }
}
