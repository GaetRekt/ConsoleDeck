/* « Paramètres » of the console (the gear « Paramètres » of the home, « Paramètres de la console » of the quick menu and of
 * the home's ≡ open it): an application with rubrics in the charter's rail form (CxRailPage), no
 * longer a grid of tiles — each rubric shows its settings on the right without leaving the page:
 *   Réglages avancés de Steam | Affichage · Audio · Manettes · Connexions | Alimentation · Stockage · Mises à jour · Système |
 *   Notifications · Apparence · Accès rapide | Accueil et amis (the home's page). (Steam's pages first — the main
 *   menu's « Paramètres » opens this hub —, one word per place, Steam's when its page is the same place.)
 * The eight pages ConsoleDeck already had are its rubrics: their former routes (a notification opens /consoledeck/updates)
 * show the hub open on them. Each rubric ends with Steam's own page for what the hub does not do. The rubric and the row are
 * remembered when a link leaves for Steam: B there comes back to them. Only the rubric shown reads its sources. */
import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { diskLow } from './cards';
import { Navigation } from '@decky/ui';
import { callable } from '@decky/api';
import { FaBell, FaGamepad, FaHdd, FaHome, FaInfoCircle, FaNetworkWired, FaPalette, FaPowerOff, FaSlidersH, FaSteam, FaSync, FaTv, FaVolumeUp } from 'react-icons/fa';
import { freePercent, tr } from './i18n';
import { forgetStorageFocus } from './storagePage';
import { HubLeave, InHub, OnPage, askHubRubric, hubShown } from './shown';
import { hubBroke } from './mainMenuSettings';
import { CxErrorBoundary, CxRailPage, CxRow, cxFmt, cxTakeFocus, type CxRubric, type CxTone , cxPageWidth } from './ui/console';
import { CxStatusRow } from './ui/dual';
import { mainWindow } from './ui/steamInternals';
import { CxAccessStyle, accessClass, usePrefs } from './prefs';
import { controllers } from './steamSettings';
import { LOW_BATTERY } from './hubPages';
import { useConsoleLook } from './look';

export { StoragePage } from './storagePage';

export const SETTINGS_ROUTE = '/consoledeck/settings';
export const STORAGE_ROUTE = '/consoledeck/storage';
export const NOVAHOME_SETTINGS = '/novahome/settings';
/** The new rubrics' own routes (the eight others keep their former ones: /consoledeck/sound…). */
export const DISPLAY_ROUTE = '/consoledeck/settings/display';
export const CONTROLLERS_ROUTE = '/consoledeck/settings/controllers';
export const SYSTEM_ROUTE = '/consoledeck/settings/system';

const getHealth = callable<[], any>('get_health');
const getStatus = callable<[], any>('get_status');

function open(path: string) {
  askHubRubric(path);
  try { Navigation.CloseSideMenus?.(); Navigation.Navigate(path); } catch { /* the current view stays */ }
}
/** Steam's own settings (the hub's first line): « /settings » itself, which the main menu's door leaves to Steam. */
export const STEAM_SETTINGS = '/settings';
export function openSteamSettings() { open(STEAM_SETTINGS); }

const novaHomeLoaded = () => { try { return ((window as any).DeckyPluginLoader?.plugins || []).some((p: any) => p?.name === 'NovaHome'); } catch { return false; } };

/** A rubric of the hub: its words, its icon (the same as Steam's dressed page for the same place), the family it
 * starts (`gap`). `away`: a line that opens another place. */
export type HubRubric = { id: string; label: [string, string]; icon: ComponentType<{ style?: CSSProperties }>; gap?: boolean; away?: () => void; awaySteam?: boolean; when?: () => boolean };
export const RUBRICS: HubRubric[] = [
  // Steam's own pages first — the main menu's « Paramètres » opens this hub
  // (mainMenuSettings.ts), and this line is the way to Steam's.
  { id: 'steam', label: ['Réglages avancés de Steam', 'Steam’s advanced settings'], icon: FaSteam, away: () => openSteamSettings(), awaySteam: true },
  // one word per place, Steam's when its page is the same place (« Affichage », « Audio »), the console's lexicon otherwise
  { id: 'display', label: ['Affichage', 'Display'], icon: FaTv, gap: true },
  { id: 'sound', label: ['Audio', 'Audio'], icon: FaVolumeUp },
  { id: 'controllers', label: ['Manettes', 'Controllers'], icon: FaGamepad },
  { id: 'connections', label: ['Connexions', 'Connections'], icon: FaNetworkWired },
  { id: 'power', label: ['Alimentation', 'Power'], icon: FaPowerOff, gap: true },
  { id: 'storage', label: ['Stockage', 'Storage'], icon: FaHdd },
  { id: 'updates', label: ['Mises à jour', 'Updates'], icon: FaSync },
  { id: 'system', label: ['Système', 'System'], icon: FaInfoCircle },
  { id: 'notifications', label: ['Notifications', 'Notifications'], icon: FaBell, gap: true },
  { id: 'appearance', label: ['Apparence', 'Appearance'], icon: FaPalette },
  { id: 'tabs', label: ['Accès rapide', 'Quick access'], icon: FaSlidersH },
  { id: 'home', label: ['Accueil et amis', 'Home and friends'], icon: FaHome, gap: true, away: () => open(NOVAHOME_SETTINGS), when: novaHomeLoaded },
];
/** The first rubric of the hub (the first line that is not a way elsewhere). */
export const FIRST = RUBRICS.find((r) => !r.away)!.id;
export const rubricIds = () => RUBRICS.filter((r) => !r.away).map((r) => r.id);

/** The bodies, given by index.tsx at load (they need its saving functions): one per rubric that is not `away`. */
let BODIES: Partial<Record<string, ComponentType>> = {};
export function setHubBodies(b: Partial<Record<string, ComponentType>>) { BODIES = b; }

/** What the hub remembers between two openings: the rubric, the row left for a page of Steam, and when that page was left
 * from here (B in Steam then comes back to them). Opened from elsewhere (the home, the quick menu), the hub starts on its
 * first rubric. */
export const memory = { open: FIRST, row: -1, away: 0 };
/** How long a page of Steam may keep the player before the hub forgets where they were. */
export const AWAY_KEEP_MS = 10 * 60 * 1000;

export function openConsoleSettings() {
  memory.open = FIRST; memory.row = -1; memory.away = 0;
  open(SETTINGS_ROUTE);
}
export function openStorage() {
  forgetStorageFocus();
  open(STORAGE_ROUTE);
}

/** Where the hub opens: the rubric asked by the route, else the one left for Steam a moment ago, else the first. */
export function openingRubric(asked: string | undefined, now = Date.now()): { open: string; row: number } {
  const ids = rubricIds();
  const back = !!memory.away && now - memory.away < AWAY_KEEP_MS && ids.includes(memory.open);
  // a former route (« /consoledeck/sound ») left for Steam comes back to its row too
  if (asked && ids.includes(asked)) return { open: asked, row: back && memory.open === asked ? memory.row : -1 };
  if (back) return { open: memory.open, row: memory.row };
  return { open: FIRST, row: -1 };
}

const pendingCount = (status: any) => {
  const st = status?.state || {}, set = status?.settings || {};
  return (st.packages || []).length + (set.flatpaks ? (st.flatpaks || []).length + (st.flatpaks_user || []).length : 0);
};

/** The rail's pill of a rubric (13 px), only when something asks for attention — never a count: « Prêtes » when updates
 * wait, « 4 % libres » for a disk nearly full (under 10 % and short of room in GiB: cards.tsx diskLow), « Pile 20 % » for a wireless controller under 25 %. */
export const LOW_ROOM = 10;
export function rubricChip(id: string, health: any, status: any, pads: { battery: number | null; charging: boolean }[] | null): { tone?: CxTone; text: string } | null {
  if (id === 'updates' && status?.state) { const n = pendingCount(status); return n ? { text: tr(n > 1 ? 'Prêtes' : 'Prête', 'Ready') } : null; }
  if (id === 'storage') {
    const disks: any[] = Array.isArray(health?.disks) ? health.disks : [];
    // the same rule as the alert and the page (cards.tsx diskLow): under 10 % AND short of room in GiB (24/12)
    const low = disks.filter((d) => typeof d?.free_percent === 'number' && d.free_percent < LOW_ROOM && diskLow(d)).sort((a, b) => a.free_percent - b.free_percent)[0];
    return low ? { tone: 'warn', text: tr(`${cxFmt.percent(freePercent(low.free_percent))} libres`, `${freePercent(low.free_percent)}% free`) } : null;
  }
  if (id === 'controllers' && pads) {
    const low = pads.filter((p) => p.battery !== null && p.battery < LOW_BATTERY && !p.charging).sort((a, b) => (a.battery ?? 0) - (b.battery ?? 0))[0];
    return low ? { tone: 'warn', text: tr(`Pile ${cxFmt.percent(low.battery ?? 0)}`, `Battery ${cxFmt.percent(low.battery ?? 0)}`) } : null;
  }
  return null;
}

/** A rubric that breaks (after a change of Steam) says so in its pane, with « Réessayer »; the others stay. */
function RubricError({ retry }: { retry: () => void }) {
  return <CxRow label={tr('Cette rubrique n’a pas pu s’afficher.', 'This section could not be shown.')} description={tr('Le reste des paramètres n’est pas touché.', 'The rest of the settings are not affected.')}
    onActivate={retry} legend={{ ok: tr('Réessayer', 'Try again') }} />;
}

/** The focusable things of the pane, in their order (Steam's Focusable carries the class « Focusable »). */
const focusablesOf = (box: Element | null) => (box ? Array.from(box.querySelectorAll('.Focusable')) as HTMLElement[] : []);
export const ROW_TRIES_MS = [150, 500, 1200, 2500];
/** After a rubric is opened from the rail, the focus stays on its line that long while the rubric draws (CxRailPage). */
export const HOLD_RAIL_MS = 2500;

/** Whether a rubric's pane shows nothing yet: no text and no focusable thing in it. */
export function paneEmpty(box: { textContent?: string | null; querySelector?: (s: string) => unknown } | null): boolean {
  if (!box) return true;
  try { return !String(box.textContent || '').trim() && !box.querySelector?.('.Focusable, input, img, svg'); } catch { return false; }
}

const PADS_EVERY_MS = 10_000;

/** A rubric's body, with « Chargement… » above it as long as it draws nothing (a body that waits for its sources draws
 * nothing at first): the pane is never blank under « A Entrer ». */
export function RubricPane({ id, children }: { id: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(true);
  useEffect(() => {
    const el = box.current;
    let watch: any = null;
    // once the body draws something the watch ends: a long list or a slider held would read the whole text at each change
    const look = () => { const blank = paneEmpty(el); setEmpty(blank); if (!blank) watch?.disconnect(); };
    const View = (el?.ownerDocument?.defaultView as any)?.MutationObserver;
    if (!paneEmpty(el)) { setEmpty(false); return undefined; }
    setEmpty(true);
    if (!el || typeof View !== 'function') return undefined;
    watch = new View(look);
    watch.observe(el, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [id]);
  return <>
    {empty && <CxStatusRow tone="busy" label={tr('Chargement…', 'Loading…')} />}
    <div ref={box} style={{ display: 'contents' }}>{children}</div>
  </>;
}

/** The largest size of the hub's title: « Paramètres » in Steam's own font (5.56 times its size) stays one word in the rail
 * at « Taille du texte » 130 %, without a theme's narrower font. */
export const TITLE_MAX = 39;

export function SettingsHub({ open: asked }: { open?: string }) {
  const start = useMemo(() => openingRubric(asked), []);
  const [rubric, setRubric] = useState(start.open);
  // the same route opened again while on screen (a toast, a card of the menu): its rubric shown again.
  // ConsoleDeck's own openers tell the hub (askHubRubric); another plugin's is seen in Steam's history of its main window,
  // a new entry (PUSH: never Steam's own REPLACE) on this same path
  // The focus goes to that rubric's line too: the rail opens the line the focus stays on (CX_RAIL_FOCUS_OPEN_MS), and
  // the line of the rubric left would open it again (seen on the console: Stockage shown for 170 ms, then « Mises à jour »)
  const showAgain = (id: string) => {
    setRubric(id);
    const rail = body.current?.closest?.('[data-cx-template="rail"]');
    cxTakeFocus((rail?.querySelector(`[data-cx-rubric="${id}"]`) as HTMLElement | null) ?? null, '');
  };
  useEffect(() => hubShown({ asked, show: showAgain }), [asked]);
  useEffect(() => {
    if (!asked) return undefined;
    try {
      const history = mainWindow()?.m_history;
      const here = String(history?.location?.pathname || '');
      if (!here || typeof history?.listen !== 'function') return undefined;
      const stop = history.listen((loc: any, action?: string) => {
        if ((action ?? history.action) === 'PUSH' && String(loc?.pathname ?? history.location?.pathname ?? '') === here) showAgain(asked);
      });
      return typeof stop === 'function' ? () => { try { stop(); } catch { /* gone */ } } : undefined;
    } catch { return undefined; }
  }, [asked]);
  const [health, setHealth] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [pads, setPads] = useState(() => controllers());
  // the battery chip follows a controller put on charge or taken away: read again every ten seconds and at each rubric
  useEffect(() => {
    const again = () => setPads((was) => { const now = controllers(); return JSON.stringify(now) === JSON.stringify(was) ? was : now; });
    again();
    const t = setInterval(again, PADS_EVERY_MS);
    return () => clearInterval(t);
  }, [rubric]);
  const set = usePrefs();
  const body = useRef<HTMLDivElement>(null);
  // back to a row: the rail does not keep the focus at the opening (it would take it back from that row)
  const [hold, setHold] = useState(start.row >= 0 ? 0 : HOLD_RAIL_MS);
  memory.open = rubric;
  useEffect(() => {
    memory.away = 0;
    let over = false;
    void getHealth().then((r) => { if (!over) setHealth(r); }).catch(() => undefined);
    void getStatus().then((r) => { if (!over) setStatus(r); }).catch(() => undefined);
    // back from Steam's page: the row left, once the rubric has drawn its state (a body may draw its rows a moment later)
    const row = start.row;
    let done = false;
    const timers = row >= 0 ? ROW_TRIES_MS.map((ms) => setTimeout(() => {
      const all = focusablesOf(body.current);
      if (done || all.length <= row) return;
      const now = body.current?.ownerDocument?.querySelector('.gpfocus');
      if (now && body.current?.contains(now)) { done = true; return; }      // the player went in already
      if (cxTakeFocus(all[row], '')) done = true;
    }, ms)) : [];
    if (row >= 0) timers.push(setTimeout(() => setHold(HOLD_RAIL_MS), ROW_TRIES_MS[ROW_TRIES_MS.length - 1] + 100));
    return () => { over = true; timers.forEach((t) => clearTimeout(t)); };
  }, []);
  /** Leaves for a page of Steam from inside a rubric: the rubric and the row are kept for B. */
  const leave = (route: string) => {
    memory.row = focusablesOf(body.current).findIndex((el) => el.classList.contains('gpfocus'));
    memory.away = Date.now();
    open(route);
  };
  const rubrics: CxRubric[] = RUBRICS.filter((r) => !r.when || r.when()).map((r) => ({
    id: r.id, label: tr(r.label[0], r.label[1]), icon: r.icon, gap: r.gap, away: !!r.away,
    ok: r.away ? (r.awaySteam ? tr('Ouvrir dans Steam', 'Open in Steam') : tr('Ouvrir', 'Open')) : undefined,
    chip: rubricChip(r.id, health, status, pads),
  }));
  const pick = (id: string) => {
    const r = RUBRICS.find((x) => x.id === id);
    if (r?.away) { memory.row = -1; memory.away = Date.now(); r.away(); return; }
    if (r) setRubric(id);
  };
  const Body = BODIES[rubric];
  const look = useConsoleLook();   // the console's look (look.tsx) on the hub, with or without a theme
  return <div data-cx-look="" style={{ ...look, display: 'contents' } as any}><CxRailPage title={<span style={{ fontSize: `min(1em, ${TITLE_MAX}px)` }}>{tr('Paramètres', 'Settings')}</span>} rubrics={rubrics} open={rubric} onPick={pick} holdRail={hold}>
    <CxAccessStyle />
    <div ref={body} data-cx-hub={rubric} className={accessClass(set, true)} style={{ display: 'flex', flexDirection: 'column', minWidth: 0, maxWidth: cxPageWidth('settings') }}>
      <HubLeave.Provider value={leave}><InHub.Provider value={true}><OnPage.Provider value={true}>
        <RubricPane key={rubric} id={rubric}>
          {Body ? <CxErrorBoundary name="ConsoleDeck" fallback={(retry) => <RubricError retry={retry} />}><Body /></CxErrorBoundary> : null}
        </RubricPane>
      </OnPage.Provider></InHub.Provider></HubLeave.Provider>
    </div>
  </CxRailPage></div>;
}

/** The hub open on one rubric: the former route of a page (« /consoledeck/sound ») and the new rubrics' own. */
export const hubAt = (id: string) => { const At = () => <SettingsHub open={id} />; return At; };

/** The hub's own route (/consoledeck/settings), the one the main menu's « Paramètres » opens (mainMenuSettings.ts). If the
 * hub breaks while drawing (a change of Steam), Steam's own settings open in its place — the safe way back of the one door —
 * and the door gives the entry back to Steam until ConsoleDeck starts again. */
function SteamInstead() {
  useEffect(() => {
    hubBroke();
    try { Navigation.NavigateBack?.(); } catch { /* stays */ }
    const t = setTimeout(() => open(STEAM_SETTINGS), 60);
    return () => clearTimeout(t);
  }, []);
  return null;
}
export function HubRoute(props: { open?: string }) {
  return <CxErrorBoundary name="ConsoleDeck" fallback={() => <SteamInstead />}><SettingsHub {...props} /></CxErrorBoundary>;
}
