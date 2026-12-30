/* The places of Steam's main menu, in the console's order and words: the doors to games come together, « Découvrir »
 * (NovaHome's merged store) first, then « Catalogue » (GameDeck) and « Consoles » (ROMDeck), then the Steam Store and
 * « Boutiques » (SkullKey) — these two leave the menu once « Découvrir » says it opens them itself. Steam's « Contacts
 * et chat » is « Amis »: with NovaHome, it opens NovaHome's friends' page (the one « Amis » of the console, DeckLink's
 * rooms included); without it, Steam's own friends, as before. The Steam Store says « Magasin Steam », Steam's media
 * « Captures », as on the home's dock.
 *
 * Every entry stays the plugin's or Steam's own element (icon, sound, focus, what A does); only its place in the list,
 * its label, and for « Amis » its route change. An entry this list does not know keeps its place. A plugin that is not
 * there leaves its place empty: nothing is drawn for it. Without ConsoleDeck, the menu is the plugins' and Steam's.
 *
 * Its own wrapper around Steam's menu component (mainMenuSettings.startMenuWrapper), put over the others when it is first
 * put in place: the entries the other plugins add are drawn by then, and can be ordered. A plugin installed later puts
 * its own over it: its entry keeps the place it gives itself. Nothing during a game; Steam's menu not recognised: drawn
 * as it came. No import of Steam or Decky beyond React: the tests run it in Node. */
import { cloneElement, isValidElement } from 'react';
import { startMenuWrapper, type DoorStatus } from './mainMenuSettings';
import { tr } from './i18n';

/** The doors to games, in their order (the keys the plugins and Steam give their entries). */
export const GAME_DOORS = ['novahome-discover', 'gamedeck-store', 'romdeck', 'store', 'necro-menu:skullkey'];
/** The doors « Découvrir » can hold, by what it says it opens (NovaHomeDiscover.doors): the Steam Store, SkullKey's stores. */
export const FOLDABLE: Record<string, string> = { store: 'steam', 'necro-menu:skullkey': 'skullkey' };
export const DISCOVER_KEY = 'novahome-discover';
export const FRIENDS_ROUTE = '/novahome/friends';

export type Places = {
  /** NovaHome's friends' page, or null (NovaHome not there): « Amis » then opens Steam's own friends. */
  friendsRoute: string | null;
  /** What « Découvrir » opens itself (« steam », « skullkey »): their own entries leave the menu. */
  inDiscover: string[];
  words: { friends: string; store: string; media: string };
};

export const placeWords = () => ({ friends: tr('Amis', 'Friends'), store: tr('Magasin Steam', 'Steam Store'), media: tr('Captures', 'Captures') });

const keyOf = (x: any): string => (isValidElement(x) && x.key != null ? String(x.key) : '');

/** Steam's menu as rendered, its entries in the console's order and words. `done` false when no list of entries is found
 * (the tree is then given back as it came). */
export function arrangeMenu(out: any, p: Places): { tree: any; done: boolean } {
  if (!isValidElement(out)) return { tree: out, done: false };
  const children = (out.props as any)?.children;
  const lists: any[] = Array.isArray(children) ? children : [children];
  const at = lists.findIndex((l) => Array.isArray(l) && l.some((x: any) => ['home', 'library', 'chat', 'settings'].includes(keyOf(x))));
  if (at < 0) return { tree: out, done: false };
  const items: any[] = lists[at];
  const has = new Set(items.map(keyOf));
  const folded = (k: string) => has.has(DISCOVER_KEY) && !!FOLDABLE[k] && p.inDiscover.includes(FOLDABLE[k]);
  const doors = GAME_DOORS.filter((k) => has.has(k) && !folded(k));
  // a route entry of Steam's own: « Amis » to NovaHome's page is drawn as one (its sound, its focus, the menu closing)
  const routeItem = items.find((x) => ['home', 'library'].includes(keyOf(x)) && typeof (x.props as any)?.route === 'string');
  const next: any[] = [];
  let placed = false;
  for (const x of items) {
    const k = keyOf(x);
    if (GAME_DOORS.includes(k)) {
      if (!placed) { placed = true; for (const d of doors) next.push(items.find((y) => keyOf(y) === d)); }
      continue;
    }
    next.push(x);
  }
  const out2 = next.map((x) => {
    const k = keyOf(x), props = (x?.props || {}) as any;
    if (k === 'chat') {
      if (p.friendsRoute && routeItem) {
        return cloneElement(routeItem, { key: 'chat', route: p.friendsRoute, label: p.words.friends, icon: props.icon, active: 'if-within-route',
          onGamepadFocus: props.onGamepadFocus, routeState: undefined } as any);
      }
      return props.label === p.words.friends ? x : cloneElement(x, { label: p.words.friends });
    }
    if (k === 'store' && typeof props.label === 'string' && props.label !== p.words.store) return cloneElement(x, { label: p.words.store });
    if (k === 'media' && typeof props.label === 'string' && props.label !== p.words.media) return cloneElement(x, { label: p.words.media });
    return x;
  });
  const nextLists = lists.slice();
  nextLists[at] = out2;
  return { tree: Array.isArray(children) ? cloneElement(out, undefined, ...nextLists) : cloneElement(out, undefined, out2), done: true };
}

/** What « Découvrir » says it opens itself: NovaHome's facade `NovaHomeDiscover` (version 1, `doors`: « steam »,
 * « skullkey »). Nothing said: nothing leaves the menu. */
export function discoverDoors(win: any = globalThis): string[] {
  try {
    const f = win?.NovaHomeDiscover;
    if (!f || f.version !== 1) return [];
    const d = typeof f.doors === 'function' ? f.doors() : f.doors;
    return Array.isArray(d) ? d.filter((x: unknown) => typeof x === 'string') : [];
  } catch { return []; }
}

const novaHomeThere = (win: any) => { try { return (win?.DeckyPluginLoader?.plugins || []).some((x: any) => x?.name === 'NovaHome'); } catch { return false; } };

let state: DoorStatus = { patched: false, rendered: false, reason: 'off', scans: 0, wrappers: 0 };
export const placesStatus = (): DoorStatus => ({ ...state });

/** Puts the order in place and keeps it there; the returned function takes it away (the menu as the plugins draw it). */
export function startMenuPlaces(opts: { win?: any; playing?: () => boolean; onGame?: (cb: (running: boolean) => void) => () => void } = {}): () => void {
  const win = opts.win ?? globalThis;
  const render = (out: any) => {
    try {
      const r = arrangeMenu(out, { friendsRoute: novaHomeThere(win) ? FRIENDS_ROUTE : null, inDiscover: discoverDoors(win), words: placeWords() });
      if (r.done !== state.rendered) state = { ...state, rendered: r.done, reason: r.done ? 'places_rendered' : 'menu_not_recognised' };
      return r.tree;
    } catch { state = { ...state, rendered: false, reason: 'places_render_failed' }; return out; }
  };
  return startMenuWrapper('consoledeckplaces', 'ConsoleDeckMenuPlaces', render,
    { setState: (p) => { state = { ...state, ...p }; }, get: () => state }, { ...opts, onTop: true });
}
