/*The launch curtain. When Play is pressed, the game's picture and logo cover the whole screen — over the
 * launchers' and Proton's windows — until the game has a window of its own in front, B is pressed, or 20 s have passed
 * (setting `curtain_enabled`, off by default; `curtain_max_seconds`). The decisions are in curtainWatch.ts, the placement
 * in curtainPlace.ts, the page in the backend (overlay.py); it is shown as the rest's black is (overlayView.tsx).
 *
 * The pictures are those Steam's library shows: its custom ones (SteamGridDB, non-Steam games) and its own cache
 * (/assets/<id>/…), loaded by the page from Steam's local server, else read by the backend from the same cache on disk.
 * The line under the logo says « Lancement… », then the launcher GameDeck names: any plugin may tell it with
 *   window.dispatchEvent(new CustomEvent('consoledeck:launcher', { detail: { appid, name } }))
 * and a plugin that asks the player something during the launch says `consoledeck:question`: the curtain goes.
 * Nothing runs by itself: Steam's events only, and the page reads its state four times a second while it shows.
 * Its view is made at the first sign of a launch, on an address kept while the setting is on (Steam's own page and its
 * spinner came first on a BC-250 when it waited for the backend); each decision is logged as « [ConsoleDeck] curtain ». */
import { useEffect, useSyncExternalStore } from 'react';
import { findSP } from '@decky/ui';
import { callable } from '@decky/api';
import { tr } from './i18n';
import { prefs, reducedMotion } from './prefs';
import { runningIds } from './game';
import { cleanPlace, placeFor, type Place } from './curtainPlace';
import { appIdOf, isLaunch, launchBook, watchCurtain, type Watch, type Why } from './curtainWatch';
import { NOTIFICATION, overView, tokens, useComposition } from './overlayView';
import { ToastHost } from './compactToast';

const curtainOpen = callable<[any], any>('curtain_open');
const curtainStatus = callable<[string], any>('curtain_status');
const curtainClose = callable<[string, number], any>('curtain_close');
const curtainReady = callable<[], any>('curtain_ready');

export const LAUNCHER_EVENT = 'consoledeck:launcher';
/** a plugin that asks the player something during a launch (GameDeck's « Choisir un mode pour ce lancement »)
 * says so; the curtain goes at once, as before a question of Steam. Seen on a BC-250: Call of Duty 2 ·
 * CB Launcher, the mode question waited 20 s under the curtain. */
export const QUESTION_EVENT = 'consoledeck:question';
export const PREVIEW_MS = 6000;
const FADE_MS = 560;          // the page sees « closing » within 250 ms, then fades in 280 ms

declare const appStore: any;
const SHORTCUT = 1073741824;

type Shown = { url: string; id: number } | null;
let shown: Shown = null;
const subscribers = new Set<() => void>();
function publish(s: Shown) { shown = s; for (const cb of Array.from(subscribers)) { try { cb(); } catch { /* one reader never stops the others */ } } }
const subscribe = (cb: () => void) => { subscribers.add(cb); return () => { subscribers.delete(cb); }; };
export const useCurtainShown = () => useSyncExternalStore(subscribe, () => shown);
let closedAt = 0;
/** When the last curtain went (the editor's B, pressed to close a preview, is not also a « back »). */
export const lastClosed = () => closedAt;

type Current = { appid: number; action: number; watch: Watch | null; round: number; id: number; preview: boolean; launcher: string };
let current: Current | null = null, serial = 0;
const book = launchBook();                   // the launches under way: one curtain each, forgotten at the game's end
// The address of the curtain's page while the setting is on (curtain_ready): the view is made with it at the first sign
// of a launch, before the backend has answered (seen on a BC-250: Steam's own page and its spinner came first).
let pageUrl = '';
const log = (...a: any[]) => { try { console.log('[ConsoleDeck] curtain', ...a); } catch { /* no console */ } };

/** Each time the settings are read or saved: the curtain's page address, kept while it is on. */
export async function syncCurtain(settings: any) {
  if (settings?.curtain_enabled !== true) { pageUrl = ''; return; }
  const r = await curtainReady().catch(() => null);
  pageUrl = r?.ok && typeof r.url === 'string' ? r.url : '';
}

// ---- Steam's pictures of a game, as its library shows them -----------------------------------------------------------
function overview(appid: number): any {
  try { return appStore?.GetAppOverviewByAppID?.(appid) || null; } catch { return null; }
}
function custom(fn: string, app: any): string[] {
  try { const u = appStore?.[fn]?.(app); return (Array.isArray(u) ? u : u ? [u] : []).filter((x: any) => typeof x === 'string'); } catch { return []; }
}
/** The picture and logo addresses of a game: its custom ones first, then Steam's own cache; relative to Steam's window. */
export function pictures(appid: number): { title: string; hero: string[]; logo: string[] } {
  const app = overview(appid);
  const own = (file: string) => (app?.app_type === SHORTCUT ? [] : [`/assets/${appid}/${file}`]);
  return { title: String(app?.display_name || ''),
    hero: app ? [...custom('GetCustomHeroImageURLs', app), ...own('library_hero.jpg')] : own('library_hero.jpg'),
    logo: app ? [...custom('GetCustomLogoImageURLs', app), ...own('logo.png')] : own('logo.png') };
}
const absolute = (urls: string[]) => {
  let origin = 'https://steamloopback.host';
  try { origin = findSP()?.location?.origin || origin; } catch { /* Steam's own */ }
  return urls.map((u) => { try { return new URL(u, origin).href; } catch { return ''; } }).filter(Boolean);
};

const launching = (name: string) => (name ? tr(`Lancement par ${name}…`, `Launching through ${name}…`) : tr('Lancement…', 'Launching…'));

function finish(me: Current, why: Why, detail = '') {
  if (current !== me) return;
  current = null;
  me.watch?.close(why, detail);
  closedAt = Date.now();
  log('closed', me.appid, detail ? `${why}:${detail}` : why);
  if (me.round) void curtainClose(why, me.round).catch(() => undefined);
  // the page fades once the backend says « closing »; a page the backend never knew is only black: taken away at once
  const wait = me.round && !reducedMotion() ? FADE_MS : 0;
  setTimeout(() => { if (shown?.id === me.id) publish(null); }, wait);
}

function open(appid: number, action: number, source: 'action' | 'start' | 'preview', preview: Place | null = null) {
  const s = prefs();
  if (source !== 'preview') {
    const why = book.decide({ settings: s, appid, source, running: runningIds(), currentApp: current && !current.preview ? current.appid : 0, now: Date.now() });
    log(source, appid, why);
    if (why !== 'open') return;
  } else if (!appid) return;
  if (current) finish(current, 'replaced');
  const me: Current = { appid, action, watch: null, round: 0, id: ++serial, preview: !!preview, launcher: '' };
  current = me;
  me.watch = watchCurtain({ appid, maxMs: preview ? PREVIEW_MS : Math.max(5, Number(s.curtain_max_seconds) || 20) * 1000,
    later: (ms, fn) => setTimeout(fn, ms), cancel: (t) => clearTimeout(t), close: (why, detail) => finish(me, why, detail) });
  if (pageUrl) publish({ url: pageUrl, id: me.id });      // at once: black until the backend knows the game
  void tell(me, s, preview);
}

async function tell(me: Current, s: any, preview: Place | null) {
  const pic = pictures(me.appid);
  const r = await curtainOpen({ appid: me.appid, title: pic.title, hero: absolute(pic.hero), logo: absolute(pic.logo),
    place: preview || placeFor(s, me.appid), status: preview ? tr('Aperçu · B pour fermer', 'Preview · B to close') : launching(me.launcher),
    calm: reducedMotion(s), colors: tokens(), preview: !!preview }).catch(() => null);
  if (!r?.ok || !r.url) { log('refused', me.appid, r?.error || 'no answer'); finish(me, 'off'); return; }
  me.round = Number(r.round) || 1;
  if (current !== me) { void curtainClose('gone', me.round).catch(() => undefined); return; }   // closed while the backend answered
  if (!me.preview) pageUrl = r.url;
  if (shown?.id !== me.id || shown.url !== r.url) publish({ url: r.url, id: me.id });   // no address kept, or an older one
  if (me.launcher) void curtainStatus(launching(me.launcher)).catch(() => undefined);
}

/** « Essayer » of the editor: the curtain of `appid` with `place`, for 6 s; B closes it. */
export function previewCurtain(appid: number, place: Place) { open(appid, 0, 'preview', cleanPlace(place)); }
export function closeCurtain() { if (current) finish(current, 'button', 'page'); }

/** `{kind: 'curtain', button, round}` of the backend: B was pressed on a controller. */
export function onCurtainEvent(event: any) {
  if (event?.button && current && current.round === Number(event.round)) current.watch?.button('controller');
}

function onQuestion() {
  if (current && !current.preview) current.watch?.button('question');
}

function onLauncher(e: any) {
  const d = e?.detail || {}, name = String(d.name || '').replace(/[^\p{L}\p{N} .:'’&()+-]/gu, '').trim().slice(0, 40);
  const me = current;
  if (!me || me.preview || !name || (d.appid !== undefined && appIdOf(d.appid) !== me.appid)) return;
  me.launcher = name;
  if (me.round) void curtainStatus(launching(name)).catch(() => undefined);
}

/** Once, when the plugin loads: Steam's events of launches, windows and games (each one does nothing while no curtain
 * is wanted); returns what takes them all away. */
export function startCurtain(client: any = (globalThis as any).SteamClient): () => void {
  const handles: any[] = [];
  const reg = (fn: () => any) => { try { const h = fn(); if (h) handles.push(h); } catch { /* that event is missing */ } };
  const mine = (id: any, app: any) => !!current && !current.preview && (Number(id) === current.action || appIdOf(app) === current.appid);
  reg(() => client?.Apps?.RegisterForGameActionStart?.((id: any, app: any, action: any) => {
    if (isLaunch(action)) open(appIdOf(app), Number(id), 'action'); else log('action', appIdOf(app), String(action));
  }));
  reg(() => client?.Apps?.RegisterForGameActionTaskChange?.((id: any, app: any, _action: any, a: any, b: any) => {
    if (mine(id, app)) { log('task', appIdOf(app), String(a ?? ''), String(b ?? '')); current!.watch?.task(a, b); }
  }));
  reg(() => client?.Apps?.RegisterForGameActionUserRequest?.((id: any, app: any, _action: any, asked: any) => {
    if (mine(id, app)) { log('user request', appIdOf(app), String(asked ?? '')); current!.watch?.request(String(asked ?? '')); }
  }));
  reg(() => client?.Apps?.RegisterForGameActionShowError?.((id: any, app: any, _action: any, error: any) => { if (mine(id, app)) current!.watch?.error(String(error ?? '')); }));
  reg(() => client?.System?.UI?.RegisterForFocusChangeEvents?.((e: any) => { if (current && !current.preview) current.watch?.focus(e?.focusedApp); }));
  reg(() => client?.GameSessions?.RegisterForAppLifetimeNotifications?.((n: any) => {
    if (n?.bRunning) { open(Number(n?.unAppID), 0, 'start'); return; }      // the same launch, when its game action was missed
    book.stopped(Number(n?.unAppID));                                        // its end: the next start is a new launch
    if (current) current.watch?.stopped(Number(n?.unAppID));
  }));
  try { window.addEventListener(LAUNCHER_EVENT, onLauncher); window.addEventListener(QUESTION_EVENT, onQuestion); } catch { /* no window */ }
  return () => {
    for (const h of handles) { try { h?.unregister?.(); } catch { /* gone */ } }
    try { window.removeEventListener(LAUNCHER_EVENT, onLauncher); window.removeEventListener(QUESTION_EVENT, onQuestion); } catch { /* no window */ }
    if (current) finish(current, 'off');
    publish(null);
  };
}

function CurtainView({ url }: { url: string }) {
  useComposition(NOTIFICATION, 'ConsoleDeck.curtain');
  useEffect(() => overView(url, 'consoledeck-curtain') || undefined, [url]);
  return null;
}

/** Decky's global component: the curtain and the compact toast, over everything, only while one shows. */
export function OverlayHost() {
  const c = useCurtainShown();
  return <>{c && <CurtainView key={`${c.id}-${c.url}`} url={c.url} />}<ToastHost /></>;
}
