/*The sections of the quick access panel (rest, remote, health…) also live on full-screen pages of
 * ConsoleDeck (« Alimentation et repos », « Connexions », « Mises à jour »). They read the console while they are shown:
 * in the menu, while it is open (Decky keeps the panel mounted once it is closed, during a game too); on a page, while the
 * page is there. */
import { createContext, useContext } from 'react';
import { useQuickAccessVisible } from '@decky/api';

/** True inside a full-screen page of ConsoleDeck. */
export const OnPage = createContext(false);

/** Whether the section is on screen: its page, or the quick access menu open. */
export function useShown(): boolean {
  const page = useContext(OnPage);
  const menu = useQuickAccessVisible();
  return page || menu;
}

/** True inside a rubric of the hub « Paramètres »: a page's own shell (title, full screen, its own B)
 * gives way to the hub's rail; its content is drawn in the hub's right-hand pane. */
export const InHub = createContext(false);

/** The hub's way to leave for another page (a page of Steam): it remembers the rubric and the row first, so that B in Steam
 * comes back to them. Null outside the hub: the page simply navigates. */
export const HubLeave = createContext<((route: string) => void) | null>(null);

/** The hub on screen and the rubric its route asked for. A route of the hub opened again while it is on screen
 * on that same route (A on a toast of Stockage while the player moved to « Mises à jour » with RB) is the same page for
 * Steam's router: the hub is not drawn anew and kept the rubric shown. Whoever opens a route tells the hub first. */
type HubOnScreen = { asked?: string; show: (id: string) => void };
let hubOnScreen: HubOnScreen | null = null;
/** The hub says it is on screen; the function returned says it left. */
export function hubShown(hub: HubOnScreen): () => void {
  hubOnScreen = hub;
  return () => { if (hubOnScreen === hub) hubOnScreen = null; };
}
/** `route` is about to be opened: the hub on screen on that same route shows its rubric again. True when it did. */
export function askHubRubric(route: string): boolean {
  const id = /^\/consoledeck\/(?:settings\/)?([a-z]+)$/.exec(String(route || ''))?.[1];
  if (!id || !hubOnScreen || hubOnScreen.asked !== id) return false;
  hubOnScreen.show(id);
  return true;
}
