/* The check made after a change of Steam's client: once Steam runs a version of its client the backend has not seen
 * checked yet (steamrefresh.client_versions, read in package/), ConsoleDeck looks, read only, at
 *  - what the console's plugins reach inside Steam (ui/steamInternals: the interface's store, its main window, its sounds,
 *    its client settings, its Remote Play, its navigation, its screensavers, and the store of notifications);
 *  - the theme put in Steam's main window: how many of the class names its sheets name are still among the classes of
 *    Steam's own sheets (a new client that renames them leaves the theme without hold);
 * and hands it to the backend, which keeps it and, when the version changed since the last check, writes one line in
 * ConsoleDeck's history. When something is missing the backend hands back an alert (`alert`): it is said as a notification
 * that opens the Updates page, which keeps a line about it until a later check finds everything; while that alert stands,
 * the check is made again at each start (a plugin updated since may have mended it). No import: Node runs this file with
 * the tests' doubles. */

export type ProbeResult = { missing: string[]; checked: number; nova: { sheets: number; classes: number; found: number } | null };

/** The pieces of Steam the console's plugins need, by name, each read by a function that returns it or null. */
export type Finders = Record<string, () => unknown>;

/** The names of `finders` that find nothing now (a throw counts as nothing). */
export function probeInternals(finders: Finders): { missing: string[]; checked: number } {
  const missing: string[] = [];
  let checked = 0;
  for (const [name, find] of Object.entries(finders)) {
    checked += 1;
    let got: unknown = null;
    try { got = find(); } catch { got = null; }
    if (got === null || got === undefined) missing.push(name);
  }
  return { missing, checked };
}

/** A sheet of the theme: CSS Loader's and ConsoleDeck's own copy both carry the theme's colour variables. */
export const NOVA_MARK = /--nova-[\w-]+\s*:/;
const CLASS_TOKEN = /\.(-?[_a-zA-Z][\w-]*)|\[class[~*^|$]?=\s*['"]?([^'"\]\s]+)['"]?\s*\]/g;

/** The class names a selector names (`.a`, `[class~='b']`, `[class*="c"]`). */
export function classesOf(selector: string): string[] {
  const out: string[] = [];
  if (typeof selector !== 'string') return out;
  CLASS_TOKEN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CLASS_TOKEN.exec(selector))) out.push(m[1] || m[2]);
  return out;
}

function eachSelector(rules: any, visit: (sel: string) => void, depth = 0) {
  if (depth > 4) return;
  let list: any[] = [];
  try { list = Array.from(rules || []); } catch { return; }
  for (const r of list) {
    if (typeof r?.selectorText === 'string') visit(r.selectorText);
    else if (r?.cssRules) eachSelector(r.cssRules, visit, depth + 1);
  }
}

/** In `doc` (Steam's main window): the theme's sheets, the distinct class names they name, and how many of those are
 * among the classes of Steam's own sheets (a sheet without an owner id: a plugin's <style> has one). null without a
 * document. */
export function probeNova(doc: any): ProbeResult['nova'] {
  let sheets: any[];
  try { sheets = Array.from(doc?.styleSheets || []); } catch { return null; }
  if (!doc) return null;
  const steam = new Set<string>(), theme = new Set<string>();
  let themeSheets = 0;
  for (const sheet of sheets) {
    let own: any = null, text = '';
    try { own = sheet.ownerNode; } catch { own = null; }
    const isStyle = String(own?.tagName || '').toUpperCase() === 'STYLE';
    try { text = isStyle ? String(own.textContent || '') : ''; } catch { text = ''; }
    const isTheme = isStyle && NOVA_MARK.test(text);
    const isPlugin = isStyle && !isTheme && !!(own?.id || own?.getAttribute?.('data-nova'));
    if (isPlugin) continue;
    let rules: any = null;
    try { rules = sheet.cssRules; } catch { continue; }
    if (isTheme) themeSheets += 1;
    eachSelector(rules, (sel) => { for (const c of classesOf(sel)) (isTheme ? theme : steam).add(c); });
  }
  let found = 0;
  for (const c of theme) if (steam.has(c)) found += 1;
  return { sheets: themeSheets, classes: theme.size, found };
}

/** The whole check: the pieces of Steam, then the theme in `doc`. */
export function probeSteam(finders: Finders, doc: any): ProbeResult {
  const { missing, checked } = probeInternals(finders);
  let nova: ProbeResult['nova'] = null;
  try { nova = probeNova(doc); } catch { nova = null; }
  return { missing, checked, nova };
}

type Deps = {
  /** The backend's word: { installed, pending, probed: { version } | null }. */
  client: () => Promise<any>;
  /** Hands the check of `version` to the backend; its answer may carry `alert`, the line to say. */
  done: (version: string, result: ProbeResult) => Promise<any>;
  /** Says the backend's alert (a notification and its line in the history). */
  alert?: (entry: any) => void;
  /** The check itself (probeSteam with Steam's finders and main window). */
  probe: () => ProbeResult;
  /** Calls `fn` after `ms`; returns what cancels it. */
  later: (fn: () => void, ms: number) => () => void;
};

/** Steam's interface takes a while to be all there after a start (the theme is put in by CSS Loader, the late chunks of
 * the new client are read by Decky): the check waits that long after the plugin's start. */
export const PROBE_AFTER_MS = 90_000;

/** Once, PROBE_AFTER_MS after the start: checks when the version Steam runs is not the last one checked, or while an
 * alert of a former check stands. */
export function startClientProbe(d: Deps): () => void {
  let gone = false;
  const cancel = d.later(() => {
    void (async () => {
      const c = await d.client().catch(() => null);
      const version = String(c?.installed || '');
      if (gone || !/^\d+$/.test(version) || (String(c?.probed?.version || '') === version && !c?.alert)) return;
      let result: ProbeResult;
      try { result = d.probe(); } catch { return; }
      if (gone) return;
      const r = await d.done(version, result).catch(() => null);
      if (!gone && r?.alert && d.alert) { try { d.alert(r.alert); } catch { /* the page keeps its line */ } }
    })();
  }, PROBE_AFTER_MS);
  return () => { gone = true; try { cancel(); } catch { /* gone */ } };
}
