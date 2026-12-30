/*Leaving the rest's black page. A wake by B went back one page too far (seen twice on a BC-250: from
 * /library/home, with /consoledeck/settings before it, Repos then B came back to the settings; the cross came back home).
 * Steps back used to be counted on `shown`, which stays true until React unmounts the page: the backend's « woke » event,
 * the page's own ms later and the second try 1.5 s later could each go back once more. Now a step back is
 * taken only while Steam's route is still the rest's own, read just before — never one page more than the rest added.
 * Node runs this file in the tests: no import. */

export type LeaveDeps = { shown: () => boolean; route: () => string; back: () => void; later: (fn: () => void, ms: number) => void };

/** Goes back from the rest page if Steam still shows it; once more `again` ms later if it is still there (once in
 * four wakes the page stayed over the game until another Back). Returns whether a step back was taken now. */
export function leaveRest(restRoute: string, deps: LeaveDeps, again = 1500): boolean {
  if (!deps.shown()) return false;
  const here = deps.route();
  if (here && here !== restRoute) return false;       // already left: Steam's own Back, or an earlier step
  try { deps.back(); } catch { /* the page closes with the next route */ }
  if (again > 0) deps.later(() => { leaveRest(restRoute, deps, 0); }, again);
  return true;
}
