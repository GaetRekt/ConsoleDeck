/* The page « Notifications »: one page for the console's notifications, with two parts.
 * « Récentes »: the last 20 kept by the backend (notices.py). Each line names the screen it is about (`route`: Stockage
 * for a disk alert, the updates, a game's achievements, the plugin that sent it); A opens it, B comes back to the line.
 * A line about nothing in particular is not a stop of the focus.
 * « Réglages »: « Ne pas déranger pendant un jeu », the achievements, then the place, size, style, duration and sounds of
 * the notifications with the small screen beside them (appearance.tsx's NotificationLook), and Steam's own notification
 * settings one press away. Until then the same page had three names and its settings lived in three places. */
import { useContext, useEffect, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { callable } from '@decky/api';
import { Focusable, Navigation } from '@decky/ui';
import { FaBell, FaDownload, FaHdd, FaTrophy } from 'react-icons/fa';
import { cap, clock, french, tr, when } from './i18n';
import { declinedGame, natureOf, outdatedNote, placeOf, plainName, sourceOf, type DeckyFacts, type Note, type NoteKind } from './notices';
import { QUIET_FROM_CHOICES, QUIET_TO_CHOICES, quietSpan } from './quietHours';
import { CHOICE_ROW, choiceNav, choiceRowNav, showChoiceRow } from './choiceNav';
import { CxButton, CxStatus, confirmDestructive, cx, cxFmt, cxFrenchSpaces, cxLegend, cxOn, cxPage, type CxTone } from './ui/console';
import { SteamNotificationRows } from './hubPages';
import { HubLeave, OnPage, askHubRubric } from './shown';
import { ApShell, NotificationLook, PageToggle } from './appearance';
import { prefs as prefsNow, setPrefs, usePrefs } from './prefs';
import { forgetStorageFocus } from './storagePage';
import { appOfRoute } from './artwork';
import { Thumb } from './thumb';
import { deckyRoutes, historyActions, routeOpen } from './historyActions';

type Entry = Pick<Note, 'title' | 'body' | 'kind' | 'source' | 'key' | 'route' | 'image' | 'offer' | 'restate'> & { held: boolean; at: number; count?: number; only?: boolean };
type Reply = { ok: boolean; notices: Entry[] };

/** Lines written with « 7% »: read in French, a percentage gets the charter's
 * thin no-break space again (« 7 % »), and the spaces of cxFrenchSpaces; English as it was written. */
export function readEntry<E extends { title?: string; body?: string }>(e: E, isFrench: boolean): E {
  if (!isFrench || !e || typeof e !== 'object') return e;
  const fix = (t: unknown) => (typeof t === 'string' ? cxFrenchSpaces(t.replace(/(\d)%/g, '$1\u202f%')) : t);
  return { ...e, title: fix(e.title), body: fix(e.body) } as E;
}
/** Lines never shown — Decky Toolkit's « remote input » (a remote session; the backend
 * drops it too), and « Version X disponible » of a plugin once that version or a newer one is installed. `installed`: Decky's plugins and their versions. */
const newer = (a: string, b: string) => {
  const x = a.split(/[.-]/).map((n) => parseInt(n, 10) || 0), y = b.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
};
export function shownEntry(e: Pick<Entry, 'key' | 'title' | 'body' | 'source' | 'offer'>, installed: Record<string, string>): boolean {
  const key = String(e?.key || '');
  if (key.startsWith('decky-toolkit:remote')) return false;
  const up = /^update:([^:]+):/.exec(key);
  if (up) {
    const v = /(\d+\.\d+\.\d+(?:-[\w.]+)?)/.exec(e.offer || `${e.body || ''} ${e.title || ''}`)?.[1];
    const have = installed[up[1]];
    if (v && have && !newer(v, have)) return false;
  }
  return true;
}
/** Decky's plugins and their versions, as the loader knows them now. */
export function installedPlugins(): Record<string, string> {
  try {
    const list = (globalThis as any).DeckyPluginLoader?.plugins;
    return Object.fromEntries((Array.isArray(list) ? list : []).filter((p: any) => p?.name && p?.version).map((p: any) => [String(p.name), String(p.version)]));
  } catch { return {}; }
}
/** What Decky knows now (notices.ts outdatedNote): its plugins and their versions, the ones
 * turned off on purpose, how many updates of plugins it offers (null while it is not known, or while Steam's update was
 * held: its list was then masked) and its own version. */
export function deckyFacts(held = false): DeckyFacts {
  let state: any = null;
  try { state = (globalThis as any).DeckyPluginLoader?.deckyState?.publicState?.() ?? null; } catch { state = null; }
  const disabled = Array.isArray(state?.disabledPlugins) ? state.disabledPlugins.map((p: any) => String(p?.name ?? p ?? '')).filter(Boolean) : [];
  const updates = state?.updates;
  const pending = !held && updates instanceof Map ? updates.size : null;
  const loader = String(state?.versionInfo?.current || '');
  return { installed: installedPlugins(), disabled, pending, ...(loader ? { loader } : {}) };
}
const forgetOutdated = callable<[{ pending: number | null; loader: string }], Reply & { gone?: number }>('forget_outdated');
/** The lines of the history that no longer say something true leave it (the backend reads the plugins' versions and the
 * disabled ones itself; Decky's pending updates and its version come from here). */
export function forgetOutdatedOf(facts: DeckyFacts) {
  void forgetOutdated({ pending: facts.pending ?? null, loader: facts.loader || '' })
    .then((r: any) => { if (r?.ok && r.gone) changed(); }).catch(() => undefined);
}
const getNotices = callable<[], Reply>('get_notices');
const addNotice = callable<[Omit<Entry, 'at'>], Reply>('add_notice');
const clearNotices = callable<[], Reply>('clear_notices');
const forgetLoadErrors = callable<[string[]], Reply>('forget_load_errors');
/** The history without « Un plugin n'a pas démarré » for the plugins that run now. */
export function forgetLoadErrorsOf(loaded: string[]) {
  if (!loaded.length) return;
  void forgetLoadErrors(loaded).then((r: any) => { if (r?.ok && r.gone) changed(); }).catch(() => undefined);
}
const forgetKeys = callable<[string[]], Reply & { gone?: number }>('forget_notices');
/** The lines of these keys leave the history (what they said is no longer true: the saves' problem was fixed). */
export function forgetNotices(keys: string[]) {
  if (!keys.length) return;
  void forgetKeys(keys).then((r: any) => { if (r?.ok && r.gone) changed(); }).catch(() => undefined);
}
const changes = new EventTarget();
const changed = () => changes.dispatchEvent(new Event('change'));

export const NOTIFICATIONS_ROUTE = '/consoledeck/notifications';
let lastRow = -1;     // the line A opened: B comes back to it (forgotten when the page is opened anew)

export function openNotifications() {
  lastRow = -1;
  askHubRubric(NOTIFICATIONS_ROUTE);
  try { Navigation.CloseSideMenus?.(); Navigation.Navigate(NOTIFICATIONS_ROUTE); } catch { /* The current view stays open. */ }
}

/** The page of the plugin a notification came from (one sent through the console's queue keeps no action of its own). */
// the pages of the console's other places (Salons, Consoles, Jeu à plusieurs): a line of theirs opens them
const SOURCE_ROUTES: Record<string, string> = { MediaDeck: '/mediadeck', NovaHome: '/novahome/friends', GameDeck: '/gamedeck',
  DeckLink: '/decklink', ROMDeck: '/romdeck', SplitDeck: '/splitdeck' };
export const sourceRoute = (source?: string) => (source ? SOURCE_ROUTES[source] : undefined);
// What a notification of « Vidéos et directs » is about has its own address there: the film, the channel, the video (when the
// version in place knows it; its home otherwise)
const MEDIA_OPEN = '/mediadeck/open/', MEDIA_KEY = /^(seerr|tw|kick|yt):[\w:-]+$/i;
/** The screen of a note — its own when it names one, else the screen of what it is about, else its sender's: an update
 * of a plugin (the console's update module, key `update:<plugin>:`) opens the console's updates, a friend's message the
 * friends' page, the rest of NovaHome's notes the home — never NovaHome's friends' page for everything. A line kept
 * before with its sender's page is read again the same way. */
export function noteRoute(n: Pick<Note, 'source' | 'kind' | 'key' | 'route' | 'title' | 'body'>, routes = deckyRoutes()): string | undefined {
  const source = String(n.source || '').trim();
  const media = source === 'MediaDeck' && MEDIA_KEY.test(String(n.key || '')) ? MEDIA_OPEN + encodeURIComponent(String(n.key)) : '';
  if (media) return routes && routeOpen(media, routes) ? media : SOURCE_ROUTES.MediaDeck;
  const own = n.route && n.route !== SOURCE_ROUTES[source] ? n.route : '';
  if (own) return own;
  if (String(n.key || '').startsWith('update:')) return '/consoledeck/updates';
  if (source !== 'NovaHome') return sourceRoute(source);
  const nature = natureOf(n);
  return nature === 'update' ? '/consoledeck/updates' : nature === 'friends' ? SOURCE_ROUTES.NovaHome : '/library/home';
}
/** A notification's screen; Stockage opens at its top (not on the game left there last time). */
export function openRoute(route: string) {
  if (route === '/consoledeck/storage') forgetStorageFocus();
  askHubRubric(route);
  try { Navigation.CloseSideMenus?.(); Navigation.Navigate(route); } catch { /* the current view stays */ }
}

/** The actions other plugins handed with their notes (DeckLink's invitation): A on their line does them (historyActions.ts). */
export const lineActions = historyActions();
/** A note of the console's queue keeps its sender's action for its line of the history. */
export function keepLineAction(n: Pick<Note, 'source' | 'key' | 'onClick'>) { lineActions.keep(n); }

export function rememberNotice(n: Note, held: boolean) {
  // the sender's picture is kept with the line when it is an address (never a data: picture)
  const image = typeof n.image === 'string' && /^(https:\/\/|\/assets\/|\/customimages\/)/.test(n.image) && n.image.length <= 400 ? n.image : undefined;
  void addNotice({ title: n.title, body: n.body, kind: n.kind, held, source: n.source || '', key: n.key, route: noteRoute(n), image, ...(n.offer ? { offer: n.offer } : {}), ...(n.restate ? { restate: true } : n.historyOnly ? { only: true } : {}) })
    .then((r) => { if (r?.ok) changed(); }).catch(() => undefined);
}

/** Each kind's icon and colour (a disk alert in the warning colour). */
export const KINDS: Record<NoteKind, { icon: ComponentType<{ style?: CSSProperties }>; color: string }> = {
  update: { icon: FaDownload, color: cx.accent }, achievement: { icon: FaTrophy, color: cx.accent }, complete: { icon: FaTrophy, color: cx.accent },
  almost: { icon: FaTrophy, color: cx.accent }, disk: { icon: FaHdd, color: cx.warn }, other: { icon: FaBell, color: cx.accent },
};

function keyed(notes: Entry[]) {
  const counts = new Map<string, number>();
  return [...notes].reverse().map((entry) => {
    const fingerprint = JSON.stringify([entry.at, entry.source, entry.title, entry.body, entry.kind, entry.held]);
    const number = (counts.get(fingerprint) ?? 0) + 1;
    counts.set(fingerprint, number);
    return { entry, key: `${fingerprint}:${number}` };
  }).reverse();
}

/** A line whose title only repeats its place (the head of the line) says its body as its title instead — the place once, then what happened. */
export function lineWords(n: Pick<Entry, 'title' | 'body'>, place: string): { title: string; body: string } {
  const title = String(n.title || ''), body = String(n.body || '');
  return body && plainName(title) && plainName(title) === plainName(place) ? { title: body, body: '' } : { title, body };
}

/** « 3 fois · dernière à 17:26 » (today) or « 3 fois · dernière hier 18:34 » for an entry that came more than once, else its time (words, not « ×3 »). */
export function stamp(n: Pick<Entry, 'at' | 'count'>) {
  if (!n.count || n.count < 2) return cap(when(n.at));
  // the day too when the last one was not today (« 3 fois · dernière hier 18:34 »)
  const d = new Date(n.at * 1000), today = d.toDateString() === new Date().toDateString();
  return today ? tr(`${n.count} fois · dernière à ${clock(d)}`, `${n.count} times · last at ${clock(d)}`)
    : tr(`${n.count} fois · dernière ${when(n.at)}`, `${n.count} times · last ${when(n.at)}`);
}

const panel = { border: `1px solid ${cx.line}`, borderRadius: cx.radius, background: cx.surface };
const scroll = (e: any) => (e.currentTarget as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
const toTop = (e: any) => { try { (e.currentTarget as HTMLElement | null)?.closest?.('.cx-scroll')?.scrollTo?.({ top: 0 }); } catch { /* stays */ } };

export function Row({ n, i, routes }: { n: Entry; i: number; routes?: Set<string> }) {
  const { icon: Icon, color } = KINDS[n.kind] || KINDS.other;
  const route = noteRoute(n, routes);
  // a page of another plugin or of Steam is left for through the hub, which gives the focus back to this line on B
  const leave = useContext(HubLeave);
  // the sender's own action while it runs (an invitation: A opens it as A on its toast did), else its screen while it is
  // there — a line of a plugin gone is no stop of the focus (historyActions.ts)
  const action = lineActions.of(n);
  const target = route && routeOpen(route, routes) ? route : undefined;
  // a game's picture when the line is about a game (its route, or the sender's picture), else the icon
  const appid = appOfRoute(route);
  const art = appid || n.image;
  const place = placeOf(n, tr), words = lineWords(n, place);
  const body = <>
    {art ? <Thumb appid={appid} name={n.title} width={120} urls={n.image ? [n.image] : undefined} style={{ marginTop: 2 }} />
      : <Icon aria-hidden="true" style={{ fontSize: cxPage(21), marginTop: 4, color }} />}
    <div style={{ overflowWrap: 'anywhere' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '3px 16px', color: cx.dim, fontSize: cxPage(16) }}>
        {/* A place or a nature, never the name of a plugin of the console */}
        <span data-cx-source={sourceOf(n)}>{place}{n.only ? <span> · {tr('Dans l’historique seulement', 'In the history only')}</span> : n.held && <span style={{ color: cx.accent }}> · {tr('Montrée plus tard', 'Shown later')}</span>}</span>
        <span>{stamp(n)}</span>
      </div>
      <div style={{ fontSize: cxPage(21), fontWeight: 750, marginTop: 3 }}>{words.title}</div>
      {words.body && <div style={{ fontSize: cxPage(19), marginTop: 3 }}>{words.body}</div>}
    </div>
  </>;
  const look: CSSProperties = { ...panel, display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', alignItems: 'start', gap: 14, padding: '12px 16px' };
  if (!action && !target) return <div className="cx-notification-row" data-cx-route="" style={{ ...look, background: 'transparent' }}>{body}</div>;
  const open = () => {
    lastRow = i;
    if (action) {
      try { Navigation.CloseSideMenus?.(); } catch { /* none open */ }
      try { action(); return; } catch (e) { console.warn('[ConsoleDeck] a line’s action failed', e); }
    }
    if (target && leave && !target.startsWith('/consoledeck/')) leave(target);
    else if (target) openRoute(target);
  };
  return <Focusable className="cx-item cx-notification-row" focusClassName="cx-focus-flat" noFocusRing data-cx-route={target || ''}
    data-cx-action={action ? 'sender' : undefined} autoFocus={i === lastRow} onActivate={open}
    {...cxLegend({ ok: tr('Ouvrir', 'Open') })} onGamepadFocus={scroll} style={look}>{body}</Focusable>;
}

function Title({ children }: { children: string }) {
  return <div style={{ fontSize: cxPage(24), fontWeight: 800, margin: '10px 0 4px' }}>{children}</div>;
}

type Flag = 'quiet_in_game' | 'achievement_sounds' | 'achievement_complete' | 'achievement_almost' | 'quiet_hours';

/** A row of hours (« Début », « Fin » of the quiet hours), the page's choice buttons. */
function HourRow({ label, hours, value, pick }: { label: string; hours: readonly number[]; value: number; pick: (h: number) => void }) {
  return <div {...CHOICE_ROW}>
    <div className="cx-ap-label" style={{ fontSize: cxPage(16) }}>{label}</div>
    <Focusable flow-children="row" {...choiceRowNav} className="cx-ap-row">
      {hours.map((h) => {
        const on = h === value, nav = choiceNav(on, false, { choose: tr('Choisir', 'Choose') });
        return <Focusable key={h} className="cx-item cx-ap-choice" focusClassName="cx-focus" noFocusRing data-on={on} data-cx-hour={h}
          preferredFocus={nav.preferredFocus} onActivate={() => { if (!on) pick(h); }} onGamepadFocus={(e: any) => showChoiceRow(e.currentTarget)}
          {...cxLegend({ ok: nav.legendOk })} style={{ fontSize: cxPage(19) }}>{clock(new Date(2026, 0, 1, h, 0, 0, 0))}</Focusable>;
      })}
    </Focusable>
  </div>;
}
/** Whether the Catalog (GameDeck) is there: Decky runs it, or its achievements' facade is up. */
export const gameDeckThere = (): boolean => {
  try {
    const g = globalThis as any;
    return !!g.GameDeckAchievements || g.DeckyPluginLoader?.hasPlugin?.('GameDeck') === true
      || (Array.isArray(g.DeckyPluginLoader?.plugins) && g.DeckyPluginLoader.plugins.some((p: any) => p?.name === 'GameDeck'));
  } catch { return false; }
};
/** GameDeck plays its achievements' sound itself — the console then adds none (achievements.ts). */
const gameDeckSounds = (): boolean => { try { return (globalThis as any).GameDeckAchievements?.sounds === true; } catch { return false; } };

export function NotificationsPage({ save }: { save: (patch: any) => Promise<any> }) {
  const [notes, setNotes] = useState<Entry[] | null>(null);
  const [heldOnly, setHeldOnly] = useState(false);
  const [failed, setFailed] = useState(false);
  const [clearFailed, setClearFailed] = useState(false);
  const [said, setSaid] = useState<{ tone: CxTone; text: string } | null>(null);
  const clearing = useRef(false);
  const set = usePrefs();
  const [local, setLocal] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true, request = 0;
    const refresh = async () => {
      const current = ++request;
      try {
        const reply = await getNotices();
        if (!reply?.ok || !Array.isArray(reply.notices)) throw new Error('Invalid notification history');
        const have = installedPlugins(), facts = deckyFacts();
        // a line that no longer says something true is not shown even before the backend took it out
        // nor the update of a game the user turned down
        const declined = prefsNow().declined_updates;
        if (active && current === request) { setNotes(reply.notices.filter((e) => shownEntry(e, have) && !outdatedNote(e, facts) && !declinedGame(e, declined)).map((e) => readEntry(e, french))); setFailed(false); }
      } catch {
        if (active && current === request) setFailed(true);
      }
    };
    changes.addEventListener('change', refresh);
    void refresh();
    return () => { active = false; changes.removeEventListener('change', refresh); };
  }, []);

  // the destructive question: what is lost first, the focus on « Garder », X does nothing
  const confirmClear = async () => {
    if (clearing.current) return;
    const count = notes?.length ?? 0;
    const yes = await confirmDestructive({ title: tr('Effacer l’historique ?', 'Clear the history?'),
      loss: [tr(`${count} notification${count > 1 ? 's' : ''} conservée${count > 1 ? 's' : ''} sur cette console ${count > 1 ? 'seront effacées' : 'sera effacée'}.`,
        `${count} notification${count === 1 ? '' : 's'} kept on this console will be cleared.`)],
      confirm: tr('Effacer', 'Clear') });
    if (!yes || clearing.current) return;
    clearing.current = true;
    setClearFailed(false);
    try {
      if (!(await clearNotices())?.ok) throw new Error('Could not clear notification history');
      changed();
    } catch { setClearFailed(true); }
    finally { clearing.current = false; }
  };
  const on = (key: Flag) => local[key] ?? set[key] !== false;
  const [hours, setHours] = useState<{ quiet_from?: number; quiet_to?: number }>({});
  const hourOf = (k: 'quiet_from' | 'quiet_to', d: number) => { const v = hours[k] ?? set[k]; return Number.isInteger(v) ? Number(v) : d; };
  const pickHour = (k: 'quiet_from' | 'quiet_to') => (h: number) => {
    setHours((cur) => ({ ...cur, [k]: h })); setSaid(null);
    void save({ [k]: h }).then((r: any) => { if (!r?.settings) throw new Error('not saved'); setPrefs(r.settings); })
      .catch(() => { setHours((cur) => { const { [k]: _gone, ...rest } = cur; return rest; }); setSaid({ tone: 'error', text: tr('Ce choix n’a pas été enregistré.', 'This choice wasn’t saved.') }); });
  };
  const span = quietSpan({ quiet_from: hourOf('quiet_from', 23), quiet_to: hourOf('quiet_to', 8) }, clock);
  const flip = (key: Flag) => (v: boolean) => {
    setLocal((cur) => ({ ...cur, [key]: v })); setSaid(null);
    void save({ [key]: v }).then((r: any) => { if (!r?.settings) throw new Error('not saved'); setPrefs(r.settings); })
      .catch(() => { setLocal((cur) => { const { [key]: _gone, ...rest } = cur; return rest; }); setSaid({ tone: 'error', text: tr('Ce choix n’a pas été enregistré.', 'This choice wasn’t saved.') }); });
  };
  const declinedNow: string[] = Array.isArray(set.declined_updates) ? set.declined_updates.map(String) : [];
  const [declinedSeen] = useState<string[]>(() => declinedNow.slice());
  const decline = (name: string, off: boolean) => {
    const next = off ? [...declinedNow.filter((n) => n !== name), name] : declinedNow.filter((n) => n !== name);
    setSaid(null);
    void save({ declined_updates: next }).then((r: any) => { if (!r?.settings) throw new Error('not saved'); setPrefs(r.settings); changed(); })
      .catch(() => setSaid({ tone: 'error', text: tr('Ce choix n’a pas été enregistré.', 'This choice wasn’t saved.') }));
  };
  const total = notes?.length ?? 0;
  const held = notes?.filter((n) => n.held) ?? [];
  const shown = heldOnly ? held : notes ?? [];
  const choices = [
    { held: false, text: tr(`${total} dernière${total > 1 ? 's' : ''}`, `Last ${total}`) },
    { held: true, text: tr(`Montrées plus tard · ${held.length}`, `Shown later · ${held.length}`) },
  ];
  // the routes Decky knows, read once per drawing of the page (a plugin turned off since: its lines stay, not openable)
  const routes = deckyRoutes();
  const routed = shown.some((n) => lineActions.of(n) || routeOpen(noteRoute(n, routes), routes));

  return <ApShell title={tr('Notifications', 'Notifications')} trial>
    {/* drawn again once the history is read: the line A opened (or the first filter) takes the focus then */}
    {/* The whole width of the page — no band of 420 px left empty on the right at 1920 × 1080 */}
    <style>{'.cx-notifications .cx-ap-body{max-width:none;}'}</style>
    <Focusable key={notes ? 'ready' : 'waiting'} flow-children="column" className="cx-notifications" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Title>{tr('Récentes', 'Recent')}</Title>
      <Focusable flow-children="row" className="cx-notification-filters" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        {choices.map(({ held, text }) => <Focusable key={String(held)} className="cx-item" focusClassName="cx-focus-flat" noFocusRing
          autoFocus={!held && !!notes && (lastRow < 0 || !routed)} aria-pressed={heldOnly === held} onActivate={() => { lastRow = -1; setHeldOnly(held); }}
          // the first row of the page brings the page back to its top (its title), even coming back from Steam's top bar
          onGamepadFocus={toTop}
          {...cxLegend({ ok: tr('Filtrer', 'Filter') })}
          style={{ ...panel, ...(heldOnly === held ? cxOn : {}), padding: '10px 16px', fontSize: cxPage(19), fontWeight: 700 }}>
          {notes ? text : held ? tr('Montrées plus tard', 'Shown later') : tr('Dernières', 'Latest')}
        </Focusable>)}
        {total > 0 && <CxButton kind="danger" onClick={confirmClear} legend={{ ok: tr('Effacer', 'Clear') }} style={{ marginInlineStart: 'auto' }}>
          {tr('Effacer l’historique', 'Clear the history')}
        </CxButton>}
      </Focusable>
      {failed && <Focusable className="cx-item" focusClassName="cx-focus-flat" noFocusRing onActivate={changed}
        {...cxLegend({ ok: tr('Réessayer', 'Retry') })} style={{ ...panel, padding: 14, fontSize: cxPage(19) }}>
        <CxStatus tone="error" label={tr('L’historique n’a pas pu être lu.', 'Could not read the history.')} />
      </Focusable>}
      {clearFailed && <div style={{ fontSize: cxPage(19) }}><CxStatus tone="error" label={tr('L’historique n’a pas pu être effacé.', 'Could not clear the history.')} /></div>}
      {!notes && !failed && <div style={{ fontSize: cxPage(19) }}><CxStatus tone="busy" label={tr('Lecture de l’historique…', 'Reading notification history…')} /></div>}
      {notes && !shown.length && <div style={{ fontSize: cxPage(19) }}><CxStatus label={heldOnly
        ? tr('Aucune notification retenue.', 'No notifications held.')
        : tr('Aucune notification pour l’instant.', 'No notifications yet.')} /></div>}
      {shown.length > 0 && <Focusable flow-children="column" style={{ display: 'grid', gap: 8 }}>
        {keyed(shown).map(({ entry: n, key }, i) => <Row key={key} n={n} i={i} routes={routes} />)}
      </Focusable>}

      <Title>{tr('Réglages', 'Settings')}</Title>
      {said && <div style={{ fontSize: cxPage(19) }}><CxStatus tone={said.tone} label={said.text} /></div>}
      <div style={{ display: 'grid', gap: 10 }}>
        <PageToggle label={tr('Ne pas déranger pendant un jeu', 'Do not disturb during a game')} on={on('quiet_in_game')} flip={flip('quiet_in_game')}
          hint={tr('Les notifications de la console attendent la fin du jeu. Les messages des amis passent, comme ceux de Steam. Tout reste dans « Récentes ».', 'Console notifications wait until the game ends. Friends’ messages still come through, like Steam’s. Everything stays in “Recent”.')} />
        <PageToggle label={tr('Heures calmes', 'Quiet hours')} on={on('quiet_hours')} flip={flip('quiet_hours')}
          hint={tr(`De ${span.from} à ${span.to} : aucune notification ni son, sauf un appel ou le message d’un ami, comme ceux de Steam. Les autres, erreurs comprises, s’affichent à la fin des heures calmes. Celles de Steam suivent son mode Ne pas déranger.`,
            `From ${span.from} to ${span.to}: no notifications and no sounds, except calls and friends’ messages, like Steam. The rest, errors included, show when quiet hours end. Steam’s own notifications follow its Do Not Disturb setting.`)} />
        {on('quiet_hours') && <>
          <HourRow label={tr('Début', 'Start')} hours={QUIET_FROM_CHOICES} value={hourOf('quiet_from', 23)} pick={pickHour('quiet_from')} />
          <HourRow label={tr('Fin', 'End')} hours={QUIET_TO_CHOICES} value={hourOf('quiet_to', 8)} pick={pickHour('quiet_to')} />
        </>}
        {/* only with the Catalog (GameDeck), whose games it is about: the setting is kept without it */}
        {gameDeckThere() && <PageToggle label={tr('Succès hors Steam : un son selon la rareté', 'Non-Steam achievements: a sound by rarity')} on={on('achievement_sounds')} flip={flip('achievement_sounds')}
          hint={gameDeckSounds()
            ? tr('Le Catalogue joue déjà le son de ses succès : la console n’en ajoute pas. Steam joue le sien pour ses jeux.', 'The Catalog already plays its own achievement sound, so the console adds none. Steam plays its own for its games.')
            : tr(`Pour les jeux du Catalogue sans Steam, avec leur notification : le son des succès pour un rare (moins de ${cxFmt.percent(5)} des joueurs), un son court sous ${cxFmt.percent(20)}. Jamais de son sans notification visible. Steam joue déjà le sien pour ses jeux.`, `For Catalog games outside Steam, with their notification: the achievement sound for a rare one (under ${cxFmt.percent(5)} of players), a short sound under ${cxFmt.percent(20)}. Never a sound without a visible notification. Steam plays its own for its games.`)} />}
        {/* A game whose update the user turned down — its offer is not announced; turned on here,
            it is again (the names seen when the page opened stay, so that it can be turned off again) */}
        {declinedSeen.map((name) => <PageToggle key={name} label={tr(`Annoncer la mise à jour · ${name}`, `Announce the update · ${name}`)}
          on={!declinedNow.includes(name)} flip={(v) => decline(name, !v)}
          hint={tr('Coupé : la mise à jour de ce jeu a été refusée. Elle n’est ni annoncée ni gardée dans « Récentes », et rien ne la lance d’ici.',
            'Off: you turned down this game’s update. It isn’t announced or kept in “Recent”, and nothing here starts it.')} />)}
        <PageToggle label={tr(`Succès : ${cxFmt.percent(100)}`, `Achievements: ${cxFmt.percent(100)}`)} on={on('achievement_complete')} flip={flip('achievement_complete')}
          hint={tr('Une notification quand tous les succès d’un jeu sont obtenus.', 'A notification when you’ve unlocked every achievement in a game.')} />
        <PageToggle label={tr('Succès : « Plus que 2 »', 'Achievements: “Only 2 left”')} on={on('achievement_almost')} flip={flip('achievement_almost')}
          hint={tr('Un rappel quand il ne reste que deux succès à obtenir.', 'A reminder when only two achievements are left.')} />
      </div>
      <div style={{ marginTop: 18 }}><NotificationLook /></div>
      {/* Steam's own notifications, during a game and with a sound, then its page */}
      <OnPage.Provider value={true}><SteamNotificationRows /></OnPage.Provider>
    </Focusable>
  </ApShell>;
}
