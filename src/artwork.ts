/*A game's picture for the page Stockage and the notifications' history — Steam's own library art,
 * the custom one first (SteamGridDB, a shortcut's), then the one Steam keeps under /assets for a Steam game (in the
 * folder its overview names, header_filename, then the bare header.jpg of older clients). Read from
 * Steam's appStore when drawn; nothing is downloaded here. Node runs `appOfRoute` and `artUrls` in the tests. */
declare const appStore: any;
const SHORTCUT = 1073741824;

/** The app id a route is about (« /library/app/1234/achievements » → 1234), 0 otherwise. */
export function appOfRoute(route?: string): number {
  const m = /^\/library\/app\/(\d+)(?:\/|$)/.exec(String(route || ''));
  const id = m ? Number(m[1]) : 0;
  return id > 0 && id <= 0xffffffff ? id : 0;
}

/** The landscape pictures of an app, best first: [] when Steam knows none (the caller draws its own tile). */
export function artUrls(appid: number, store: any = (globalThis as any).appStore): string[] {
  if (!appid) return [];
  let app: any = null;
  try { app = store?.GetAppOverviewByAppID?.(appid) ?? null; } catch { app = null; }
  const out: string[] = [];
  const add = (u: unknown) => { for (const x of Array.isArray(u) ? u : [u]) if (typeof x === 'string' && x && !out.includes(x)) out.push(x); };
  if (app) {
    for (const fn of ['GetCustomLandcapeImageURLs', 'GetLandscapeImageURLForApp']) { try { add(store?.[fn]?.(app)); } catch { /* not this one */ } }
  }
  if (!app || app.app_type !== SHORTCUT) {
    // Steam keeps a game's pictures in a folder of their own (« /assets/252950/f980…/library_header.jpg »),
    // named by the overview's header_filename; the bare header.jpg answers 404 for most games on a BC-250.
    const file = typeof app?.header_filename === 'string' ? app.header_filename.replace(/^\/+/, '') : '';
    if (file && !file.includes('..')) add(`/assets/${appid}/${file}`);
    add(`/assets/${appid}/header.jpg`);
  }
  return out;
}
