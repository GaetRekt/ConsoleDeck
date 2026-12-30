/* The tabs of Steam's Quick Access menu, in the order the player chose, some of them hidden (settings `tab_layout`,
 * `tab_order`, `tab_hidden`). ConsoleDeck only: not a copy shared with MediaDeck.
 *
 * Where: the same place as ui/deckyTabs.ts, Decky's tabs hook (window.__TABS_HOOK_INSTANCE). Decky calls
 * `hook.render(strip, visible)` each time Steam draws the menu, `strip` being the list of Steam's tabs (`{ key, title,
 * tab, panel }`) to which Decky appends its own (`decky: true`). We go around it, as DeckyHub does: on the way in, our
 * last change is undone, so that Decky, its count of tabs and the protection of ui/deckyTabs.ts see Steam's own list
 * (written `previous.call(this, strip, visible)`, the form that protection recognises above it); on the way out, the
 * list is put in the chosen order and the hidden tabs are taken out — kept aside, never deleted, and put back in their
 * place on the next way in, when the setting is turned off, and when ConsoleDeck goes.
 *
 * Guards: ConsoleDeck's own tab is never hidden; without it, Decky's tab is never hidden (ConsoleDeck's settings stay
 * one tab away); at least one tab always stays. No React and no Decky import here: Node runs this file in the tests. */
type Tab = { key?: number | string; title?: unknown; decky?: boolean; [k: string]: any };
export type TabsHook = { tabs?: { id?: number }[]; render?: (...args: any[]) => any; [k: string]: any };
export type Layout = { on: boolean; order: number[]; hidden: number[] };
export type SeenTab = { key: number; title: string; decky: boolean };

export const DECKY_TAB = 999;            // QuickAccessTab.Decky
export const CONSOLEDECK_TAB = 0x434444; // src/index.tsx
export const SHORTCUTS_TAB = 0x435253;   // « Raccourcis » (CRS), src/shortcuts.tsx
export const GAMEDECK_TAB = 0x47444b;
export const MEDIADECK_TAB = 0x4d4444;
export const DECKYHUB_TAB = 0x444855;    // DeckyHub's own tab (« DHU »)
/** Steam's own tabs (QuickAccessTab of @decky/ui): some only show at times (Remote Play Together, voice chat). */
export const NATIVE_TABS = [0, 1, 2, 3, 4, 5, 6, 7];

const keyOf = (tab: Tab) => Number(tab?.key);
const MARK = Symbol.for('ConsoleDeck.tabLayout');

/** The key never hidden in this strip: ConsoleDeck's tab when it is there, else Decky's, else the first one. */
export function keptKey(keys: number[]): number | undefined {
  if (keys.includes(CONSOLEDECK_TAB)) return CONSOLEDECK_TAB;
  if (keys.includes(DECKY_TAB)) return DECKY_TAB;
  return keys[0];
}

/** Puts `strip` in the chosen order, without the hidden tabs (returned, to be put back later). Pure on its argument:
 * the tabs listed in `order` first, in that order, then the others as they came. */
export function arrange(strip: Tab[], layout: Layout): Tab[] {
  const kept = keptKey(strip.map(keyOf));
  const hidden = new Set(layout.hidden.filter((k) => k !== kept));
  let shown = strip.filter((t) => !hidden.has(keyOf(t))), aside = strip.filter((t) => hidden.has(keyOf(t)));
  if (!shown.length) { shown = [...strip]; aside = []; }   // at least one tab, whatever was asked
  const rank = new Map(layout.order.map((k, i) => [k, i]));
  const ordered = shown.map((t, i) => ({ t, i, r: rank.has(keyOf(t)) ? rank.get(keyOf(t))! : Infinity }))
    .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r - b.r)).map((x) => x.t);
  strip.splice(0, strip.length, ...ordered);
  return aside;
}

/**The list Steam draws, arranged in a NEW array (Steam's and Decky's are never touched) — what
 * steamInternals.arrangeQuickAccessStrip hands to the component that draws the tabs, under both Deckys. Off: as it came. */
export function arrangedCopy(strip: Tab[], layout: Layout): Tab[] {
  if (!layout.on || !Array.isArray(strip)) return strip;
  const copy = [...strip];
  arrange(copy, layout);
  return copy;
}

type Record_ = { natural: Tab[]; aside: Tab[] };
/** Undoes `arrange`: the hidden tabs back (a plugin's tab only while Decky still registers it), Steam's order again. */
export function restore(strip: Tab[], rec: Record_, registered: (key: number) => boolean): void {
  const back = rec.aside.filter((t) => !strip.includes(t) && (t?.decky !== true || registered(keyOf(t))));
  const all = [...strip, ...back];
  const place = new Map(rec.natural.map((t, i) => [t, i]));
  const sorted = all.map((t, i) => ({ t, i, p: place.has(t) ? place.get(t)! : Infinity }))
    .sort((a, b) => (a.p === b.p ? a.i - b.i : a.p - b.p)).map((x) => x.t);
  strip.splice(0, strip.length, ...sorted);
}

type State = { stop: () => void };
/** A tab's title as words. Steam's new client gives its tabs' titles as React
 * elements, no longer strings — `<M4 locId="#QuickAccess_Tab_Settings_Title">` (a token of Steam's own words), a fragment
 * for Friends — and Decky 4 gives null for its own and the plugins' tabs; every title was read '' and the page « Onglets et
 * raccourcis » said « Onglet d'un plugin (434444) ». Read here: a string as it is; an element's `locId` (or `token`) in
 * Steam's language by `localize` (LocalizationManager.LocalizeString), never the token itself; else its children's words;
 * '' when there are none (the page then names the tab itself). */
export function tabTitle(title: unknown, localize: (token: string) => unknown = steamLocalize, depth = 0): string {
  if (title == null || typeof title === 'boolean' || depth > 6) return '';
  if (typeof title === 'string') return title.replace(/\s+/g, ' ').trim();
  if (typeof title === 'number') return String(title);
  if (Array.isArray(title)) return title.map((x) => tabTitle(x, localize, depth + 1)).filter(Boolean).join(' ').trim();
  const props = (title as any)?.props;
  if (!props || typeof props !== 'object') return '';
  for (const k of ['locId', 'token']) {
    const token = props[k];
    if (typeof token !== 'string' || !token) continue;
    let w: unknown = '';
    try { w = localize(token); } catch { w = ''; }
    if (typeof w === 'string' && w.trim() && w.trim() !== token && !w.trim().startsWith('#')) return w.replace(/\s+/g, ' ').trim();
  }
  return tabTitle(props.children, localize, depth + 1);
}
/** Steam's words for one of its tokens (both clients: LocalizationManager), or '' when Steam does not say. */
export function steamLocalize(token: string): string {
  try {
    const lm = (globalThis as any).LocalizationManager;
    const w = typeof lm?.LocalizeString === 'function' ? lm.LocalizeString(token) : (globalThis as any).LocalizeString?.(token);
    return typeof w === 'string' ? w : '';
  } catch { return ''; }
}
/** The tabs of a strip as the settings list them: their key, their title in words, whether Decky added them. */
export function seenOf(strip: Tab[], localize?: (token: string) => unknown): SeenTab[] {
  return (Array.isArray(strip) ? strip : []).filter((t: Tab) => Number.isFinite(keyOf(t)))
    .map((t: Tab) => ({ key: keyOf(t), title: tabTitle(t?.title, localize), decky: t?.decky === true }));
}
/** The titles seen in the menu, kept by key (the newest words win, an empty one never erases a known one). */
export function noteTitles(strip: Tab[], into: Map<number, string>, localize?: (token: string) => unknown): void {
  for (const t of seenOf(strip, localize)) if (t.title) into.set(t.key, t.title);
}
/** `seen` (whatever reported it) with the titles kept by `noteTitles` where it has none. */
export function withTitles(seen: SeenTab[], titles: Map<number, string>): SeenTab[] {
  return seen.map((t) => (t.title ? t : { ...t, title: titles.get(t.key) || '' }));
}

export type TabLayoutHandle = { stop: () => void; seen: () => SeenTab[] };

/** Goes around Decky's render while `get().on`; `stop()` puts every list back and leaves the chain (or stays in it as
 * a mere pass-through when another plugin wrapped it since). Null when Decky has no tabs hook. */
export function installTabLayout(hook: TabsHook | null | undefined, get: () => Layout): TabLayoutHandle | null {
  if (!hook || typeof hook.render !== 'function') return null;
  (hook as any)[MARK]?.stop?.();          // an instance left by a hot reload of ConsoleDeck: ours replaces it
  const previous = hook.render;
  const records = new Map<Tab[], Record_>();
  let active = true, seen: SeenTab[] = [];
  const registered = (key: number) => !Array.isArray(hook.tabs) || hook.tabs.some((t) => Number(t?.id) === key);
  const undo = (strip: Tab[]) => { const rec = records.get(strip); if (rec) { restore(strip, rec, registered); records.delete(strip); } };
  function arranged(this: TabsHook, strip: any, visible: any) {
    if (!active || !Array.isArray(strip)) return previous.call(this, strip, visible);
    undo(strip);
    const result = previous.call(this, strip, visible);
    try {
      seen = seenOf(strip);
      const layout = get();
      if (layout.on) {
        const natural = [...strip];
        const aside = arrange(strip, layout);
        if (records.size >= 4 && !records.has(strip)) records.delete(records.keys().next().value!);
        records.set(strip, { natural, aside });
      }
    } catch { /* Steam's list stays as Decky left it */ }
    return result;
  }
  const state: State = { stop: () => {
    if (!active) return;
    active = false;
    for (const strip of Array.from(records.keys())) undo(strip);
    if (hook.render === arranged) hook.render = previous;
    if ((hook as any)[MARK] === state) delete (hook as any)[MARK];
  } };
  hook.render = arranged;
  (hook as any)[MARK] = state;
  return { stop: state.stop, seen: () => seen.map((t) => ({ ...t })) };
}

/** Every tab worth listing in the settings: those chosen before, those seen in the menu, Decky's registered ones and
 * Steam's own. */
export function listedTabs(order: number[], seen: SeenTab[], registry: number[]): number[] {
  const out: number[] = [];
  for (const k of [...order, ...seen.map((t) => t.key), ...NATIVE_TABS, DECKY_TAB, ...registry]) if (Number.isFinite(k) && !out.includes(k)) out.push(k);
  return out;
}

/** One tab a step up (-1) or down (1) in the list shown. */
export function moved(order: number[], key: number, step: -1 | 1): number[] {
  const out = [...order], i = out.indexOf(key), j = i + step;
  if (i < 0 || j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** Hides or shows one tab; the guarded key (and ConsoleDeck's own) never goes in. */
export function toggledHidden(hidden: number[], key: number, guarded: number | undefined): number[] {
  if (key === CONSOLEDECK_TAB || key === guarded) return hidden.filter((k) => k !== key);
  return hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
}

/**Decky's list of plugins follows its `pluginOrder`; a plugin missing from it goes first (indexOf = -1), so
 * twelve plugins installed later pushed ConsoleDeck down to the 17th place. The plugins loaded but not in the order. */
export function missingFromOrder(order: unknown, loaded: string[]): string[] {
  const known = new Set(Array.isArray(order) ? order.map(String) : []);
  return loaded.filter((name) => name && !known.has(name));
}

/** The order with the missing plugins put at its end, in the order Decky loaded them; nothing else moves. */
export function withMissingAtEnd(order: unknown, loaded: string[]): string[] {
  const kept = Array.isArray(order) ? order.map(String).filter((n, i, all) => n && all.indexOf(n) === i) : [];
  return [...kept, ...missingFromOrder(kept, loaded)];
}
