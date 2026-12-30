/* The rest mode, on the console's side: black over the whole screen while the console rests, Steam's downloads
 * paused if chosen, everything given back at the first touch. The screen is made black here (nothing lit, nothing moving,
 * no cursor); since the backend also cuts the TV's signal through gamescopectl (`rest_screen_off`, on by
 * default: rest.py and screen.py), and this black page stays under it — what shows if the signal cut is off or fails.
 *
 * A page of Steam's main window alone stays under Steam's top bar (clock, icons) and its legend of buttons.
 * Over it, a view of Steam's main window (`CreateBrowserView`) loads the backend's black page
 * (127.0.0.1, only while resting), sized to the whole window in its CSS pixels (1500 × 844 on a BC-250), with Steam asked
 * to keep that layer composed over everything (UI composition « Notification ») — the way MediaDeck's picture in picture
 * shows over a game. The view never takes the focus: the page under it keeps the controller, and wakes on its buttons.
 *
 * The backend decides (rest.py): it cuts the sound, watches the controllers, and tells `{kind: 'rest', on}`. The page
 * also wakes the console itself on any button, key, click or touch, once its first second has passed (the press that
 * asked for the rest is not a wake). Never a system sleep.
 *
 * The full rest: a game running is frozen (`rest_freeze`), the console draws less (`rest_low_power`), and it may
 * switch itself off after N hours (`rest_poweroff_hours`) — the backend asks here first whether Steam downloads
 * (`{kind: 'rest', do: 'downloads'}`). « Empêcher la mise en veille » (`no_suspend`) lives in this card too: the
 * backend's file in /etc/systemd/sleep.conf.d, and what systemd-logind answers now.
 * Also:
 *  - the TV's signal is cut too (`rest_screen_off`, rest.py and screen.py: gamescopectl), the black page staying under it;
 *  - « Empêcher la mise en veille » is folded under « Avancé » and asks before it is turned off (one A had brought
 *    back the sleep that a BC-250 does not come back from); on the page, the focus starts on the first setting, never on
 *    « Mettre en repos », which stays first;
 *  - a manual rest pauses MediaDeck's playback, when MediaDeck offers it (MediaDeckNowPlaying.pause). */
import { useEffect, useRef, useState } from 'react';
import { Focusable, Navigation } from '@decky/ui';
import { mainWindow as steamMainWindow } from './ui/steamInternals';
import { callable } from '@decky/api';
import { ButtonItem, CxDetail, CxMore, CxStatusRow, DropdownItem, PanelSection, PanelSectionRow, ToggleField } from './ui/dual';
import { useShown } from './shown';
import { colon, tr } from './i18n';
import { reducedMotion } from './prefs';
import { confirmDestructive, cx } from './ui/console';
import { NOTIFICATION, mainWindow, overView, useComposition } from './overlayView';
import { leaveRest } from './restLeave';
import { bc250Loaded, bc250Profiles } from './gameMode';
import { lowPowerHint, restProfileName } from './gameModeWatch';

const restStart = callable<[], any>('rest_start');
const restEnd = callable<[string], any>('rest_end');
const restDownloads = callable<[number, boolean | null], any>('rest_downloads');
const getPower = callable<[], any>('get_power');
export const REST_ROUTE = '/consoledeck/rest';
const QUIET_MS = 4000;       // the same grace as the backend's: the press that asked for the rest is not a wake

let shown = false;            // the black page is on screen
let resting = false;          // the backend said the console rests (until it says it woke)
/** Whether the console rests now (as the backend last said): the notifications wait for the wake. */
export const restingNow = () => resting;
let blackUrl = '';            // the backend's black page, loaded by the view over Steam

let pausedByUs = false;       // Steam's downloads were paused by the rest, and are to be resumed by it

/** Whether Steam's downloads are paused now: its overview, read once (null when Steam does not say within 800 ms). */
export function downloadsPaused(downloads: any = (globalThis as any).SteamClient?.Downloads, wait = 800): Promise<boolean | null> {
  return new Promise((resolve) => {
    let done = false, handle: any = null;
    const finish = (v: boolean | null) => { if (done) return; done = true; try { handle?.unregister?.(); } catch { /* gone */ } resolve(v); };
    try { handle = downloads?.RegisterForDownloadOverview?.((o: any) => finish(typeof o?.paused === 'boolean' ? o.paused : null)); } catch { finish(null); }
    setTimeout(() => finish(null), wait);
  });
}

async function pauseDownloads() {
  const downloads = (globalThis as any).SteamClient?.Downloads;
  if (typeof downloads?.EnableAllDownloads !== 'function') return;
  if ((await downloadsPaused(downloads)) === false) {    // already paused by the player: left as it is, and not resumed
    try { downloads.EnableAllDownloads(false); pausedByUs = true; } catch { /* Steam refused */ }
  }
}
function resumeDownloads() {
  if (!pausedByUs) return;
  pausedByUs = false;
  try { (globalThis as any).SteamClient?.Downloads?.EnableAllDownloads?.(true); } catch { /* Steam refused */ }
}

/** Whether Steam downloads now (not paused, an app being fetched): its overview, read once; null when Steam does not say. */
export function steamDownloading(downloads: any = (globalThis as any).SteamClient?.Downloads, wait = 800): Promise<boolean | null> {
  return new Promise((resolve) => {
    let done = false, handle: any = null;
    const finish = (v: boolean | null) => { if (done) return; done = true; try { handle?.unregister?.(); } catch { /* gone */ } resolve(v); };
    try {
      handle = downloads?.RegisterForDownloadOverview?.((o: any) => finish(!o ? null : o.paused === true ? false : Number(o.update_appid) > 0));
    } catch { finish(null); }
    setTimeout(() => finish(null), wait);
  });
}

/** `{kind: 'rest', on, pause_downloads}` of the backend; `{kind: 'rest', do: 'downloads', id}`: its question before a
 * power-off. */
export function onRest(event: any) {
  if (event?.do === 'downloads') {
    void steamDownloading().then((busy) => restDownloads(Number(event.id) || 0, busy)).catch(() => undefined);
    return;
  }
  if (event?.on === true || event?.on === false) resting = !!event.on;
  if (event?.on) {
    try { Navigation.CloseSideMenus?.(); } catch { /* no menu */ }
    if (event.source === 'button' || event.source === 'remote') pauseMediaDeck();
    blackUrl = typeof event.black === 'string' && event.black.startsWith('http://127.0.0.1:') ? event.black : '';
    if (!shown) { try { Navigation.Navigate(REST_ROUTE); } catch { /* the sound is cut all the same */ } }
    if (event.pause_downloads) void pauseDownloads();
  } else {
    resumeDownloads();
    leaveRestPage();
  }
}

/** A rest asked by the player: MediaDeck's playback paused (never stopped), when MediaDeck offers it (its interface v1
 * may carry `pause`); nothing otherwise. The automatic rest only comes with nothing playing. */
export function pauseMediaDeck(scope: any = globalThis): boolean {
  try { const face = scope?.MediaDeckNowPlaying; if (face?.get?.() && typeof face.pause === 'function') { face.pause(); return true; } } catch { /* left playing */ }
  return false;
}

/** Steam's route in its main window now ('' when it cannot be read: the step back is then taken as before). */
function routeNow(): string {
  try { return String(steamMainWindow()?.m_history?.location?.pathname || ''); } catch { return ''; }
}

/** the page left at the rest's end, and once more 1.5 s later if it is still there (on a BC-250, once in four wakes the game ran again under the page, which stayed until another Back); only
 * while Steam's route is still the rest's (restLeave.ts) — a wake by B went back one page too far. */
export function leaveRestPage(again = 1500) {
  leaveRest(REST_ROUTE, { shown: () => shown, route: routeNow, back: () => Navigation.NavigateBack(), later: (fn, ms) => { setTimeout(fn, ms); } }, again);
}

/** The black view over everything of Steam's main window (overlayView.tsx, as the launch curtain's since); what
 * takes it away. Null when Steam offers no view. */
export function blackView(url: string, win: any = mainWindow()): (() => void) | null {
  return overView(url, 'consoledeck-rest', null, win);
}

/** A press on the page: the rest ended; and when the backend says it was already over, the page goes all the same. */
function endFromPage(reason = 'page') {
  void restEnd(reason).then((r: any) => { if (!r?.resting) setTimeout(() => leaveRestPage(0), 400); })
    .catch(() => leaveRestPage(0));
}

/** The rest ended for something that calls the player (a call, an invitation: notices.ts wakesScreen), as a press would
 * end it — the signal lit, the sound and a frozen game given back. False when the console was not resting. */
export function wakeFromRest(reason = 'call'): boolean {
  if (!resting) return false;
  endFromPage(String(reason).slice(0, 20));
  return true;
}

export function RestPage() {
  useComposition(NOTIFICATION, 'ConsoleDeck.rest');
  const root = useRef<HTMLDivElement>(null);
  const opened = useRef(Date.now());
  useEffect(() => blackView(blackUrl) || undefined, []);
  useEffect(() => {
    shown = true; opened.current = Date.now();
    const win = root.current?.ownerDocument.defaultView;
    const wake = () => { if (Date.now() - opened.current > QUIET_MS) endFromPage(); };
    const events = ['keydown', 'pointerdown', 'wheel', 'touchstart'];
    events.forEach((e) => win?.addEventListener(e, wake, { capture: true }));
    return () => { shown = false; events.forEach((e) => win?.removeEventListener(e, wake, { capture: true })); };
  }, []);
  const wakeOnButton = () => { if (Date.now() - opened.current > QUIET_MS) endFromPage(); };
  const calm = reducedMotion();
  return <Focusable ref={root} autoFocus noFocusRing onButtonDown={wakeOnButton} onCancelButton={wakeOnButton} onOKButton={wakeOnButton}
    onActivate={wakeOnButton} aria-label={tr('Console au repos', 'Console resting')}
    style={{ position: 'fixed', inset: 0, zIndex: 100000, background: cx.shade, cursor: 'none', outline: 'none',
      ...(calm ? {} : { animation: 'cx-rest-in .6s ease-out both' }) }}>
    <style>{'@keyframes cx-rest-in{from{opacity:0}to{opacity:1}}'}</style>
  </Focusable>;
}

const POWEROFF_HOURS = [0, 1, 2, 4, 8];

/** What systemd-logind answers to CanSuspend, in words: [tone, label]. */
export function suspendWords(p: any): ['ok' | 'warn' | 'info', string] {
  const answer = String(p?.can_suspend || '');
  if (p?.no_suspend) {
    if (answer === 'na' || answer === 'no') return ['ok', tr('Mise en veille bloquée : le système répond « non disponible ».', 'Sleep blocked: the system answers “not available”.')];
    if (answer === 'yes' || answer === 'challenge') return ['warn', tr('Le fichier est en place mais le système propose encore la veille : redémarrer la console.', 'The file is there but the system still offers sleep: restart the console.')];
    return ['info', tr('Le système n’a pas répondu sur la mise en veille.', 'The system gave no answer about sleep.')];
  }
  return answer === 'yes' ? ['warn', tr('La mise en veille est proposée par Steam : sur une BC250, elle ne revient pas.', 'Steam offers sleep: on a BC250, it does not come back.')]
    : ['info', tr('Les règles de veille du système s’appliquent.', 'The system’s own sleep rules apply.')];
}

function PowerRows({ set, change }: { set: any; change: (patch: any) => void }) {
  const visible = useShown();
  const [p, setP] = useState<any>(null);
  useEffect(() => {
    if (!visible) return;
    let over = false;
    void getPower().then((r) => { if (!over) setP(r); }).catch(() => undefined);
    return () => { over = true; };
  }, [visible, set.no_suspend, set.rest_poweroff_hours]);
  const [tone, words] = suspendWords(p ? { ...p, no_suspend: set.no_suspend !== false } : null);
  const hours = POWEROFF_HOURS.includes(set.rest_poweroff_hours) ? set.rest_poweroff_hours : 0;
  const wolOff = p?.wol && p.wol.available && p.wol.enabled === false;
  return <>
    <PanelSectionRow><DropdownItem label={tr('Éteindre après', 'Switch off after')}
      description={tr('Heures de repos. Jamais avec un jeu gelé, un téléchargement ou une mise à jour en cours.', 'Hours of rest. Never with a game frozen, a download or an update running.')}
      rgOptions={POWEROFF_HOURS.map((h) => ({ data: h, label: h ? `${h} h` : tr('Jamais', 'Never') }))}
      selectedOption={hours} onChange={(o) => change({ rest_poweroff_hours: o.data })} /></PanelSectionRow>
    {hours > 0 && <CxStatusRow tone={wolOff ? 'warn' : 'info'} label={tr('Rallumer : bouton de la console, ou Wake on LAN', 'To switch it back on: the console’s button, or Wake on LAN')}
      description={wolOff ? tr('Le réveil par le réseau est désactivé plus haut.', 'Wake on LAN is off, above.') : undefined} />}
    {p?.poweroff_wait && <CxDetail label={tr('Arrêt en attente', 'Power-off waiting')}>{`${tr('raison', 'reason')}${colon}${p.poweroff_wait}`}</CxDetail>}
    <CxMore title={tr('Avancé', 'Advanced')}>
      <PanelSectionRow><ToggleField label={tr('Empêcher la mise en veille (recommandé sur BC250)', 'Prevent sleep (recommended on BC250)')}
        description={tr('Cette console ne revient pas d’une mise en veille : il faudrait la débrancher. Le système refuse alors la veille.', 'This console does not come back from sleep: it would have to be unplugged. The system then refuses sleep.')}
        checked={set.no_suspend !== false} onChange={(v) => { if (v) change({ no_suspend: true }); else void askAllowSleep().then((yes) => { if (yes) change({ no_suspend: false }); }); }} /></PanelSectionRow>
      <PanelSectionRow><ToggleField label={tr('Masquer « Mettre en veille » dans le menu de Steam', 'Hide “Sleep” in Steam’s menu')}
        description={set.no_suspend !== false
          ? tr('Steam affiche cette entrée quoi que réponde le système. Désactiver pour la revoir.', 'Steam shows this entry whatever the system answers. Turn off to see it again.')
          : tr('Sans effet tant que la mise en veille est permise.', 'No effect while sleep is allowed.')}
        disabled={set.no_suspend === false} checked={set.hide_sleep_entry !== false} onChange={(v) => change({ hide_sleep_entry: v })} /></PanelSectionRow>
      {p && <CxStatusRow tone={tone} label={words}
        details={<><CxDetail label={tr('Fichier', 'File')}>{p.file ? p.path : tr('absent', 'not there')}</CxDetail>
          <CxDetail label={tr('Réponse du système (logind CanSuspend)', 'The system’s answer (logind CanSuspend)')}>{p.can_suspend || tr('pas de réponse', 'no answer')}</CxDetail>
          {p.error ? <CxDetail label={tr('Erreur', 'Error')}>{p.error}</CxDetail> : null}</>} />}
    </CxMore>
  </>;
}

/** Turning « Empêcher la mise en veille » off: asked first, the focus on « Garder » (the destructive question). */
export function askAllowSleep(): Promise<boolean> {
  return confirmDestructive({ title: tr('Permettre la mise en veille ?', 'Allow sleep?'),
    loss: [tr('Cette console ne revient pas d’une mise en veille : il faudrait la débrancher pour la rallumer.', 'This console does not come back from sleep: it would have to be unplugged to start again.')],
    body: tr('Steam proposera de nouveau « Mettre en veille » dans son menu.', 'Steam will offer “Sleep” in its menu again.'),
    confirm: tr('Permettre', 'Allow') });
}

/** BC-250 Performance's rest profile (« Repos »), when that plugin is loaded and has one: '' otherwise. */
function useRestProfileName(): string {
  const [name, setName] = useState('');
  useEffect(() => {
    let over = false;
    if (bc250Loaded()) void bc250Profiles().then((list) => { if (!over) setName(restProfileName(list)); }).catch(() => undefined);
    return () => { over = true; };
  }, []);
  return name;
}

export function RestSection({ set, change }: { set: any; change: (patch: any) => void }) {
  const restName = useRestProfileName();
  return <PanelSection title={tr('Repos', 'Rest')}>
    <PanelSectionRow><ButtonItem layout="below" description={set.rest_freeze !== false
      ? tr('Écran noir et son coupé, même en jeu : le jeu est gelé et repart au même endroit. La première touche réveille la console.', 'Black screen and sound off, even in a game: the game is frozen and goes on from the same spot. The first press wakes the console.')
      : tr('Écran noir et son coupé ; la console reste allumée et fait ses mises à jour. La première touche la réveille.', 'Black screen and sound off; the console stays on and does its updates. The first press wakes it.')}
      onClick={() => { void restStart().catch(() => undefined); }}>{tr('Mettre en repos', 'Put to rest')}</ButtonItem></PanelSectionRow>
    <PanelSectionRow><ToggleField autoFocus label={tr('Repos automatique', 'Rest by itself')} description={tr(`Après ${set.rest_minutes} min sans manette touchée, jamais pendant un jeu ni une vidéo.`, `After ${set.rest_minutes} min with no controller touched, never during a game or a video.`)}
      checked={!!set.rest_auto} onChange={(v) => change({ rest_auto: v })} /></PanelSectionRow>
    {set.rest_auto && <PanelSectionRow><DropdownItem label={tr('Après', 'After')} rgOptions={[10, 15, 30, 60, 120].map((m) => ({ data: m, label: `${m} min` }))}
      selectedOption={set.rest_minutes} onChange={(o) => change({ rest_minutes: o.data })} /></PanelSectionRow>}
    <PanelSectionRow><ToggleField label={tr('Éteindre l’image', 'Switch the picture off')}
      description={tr('La console coupe le signal : la télé se met en veille d’elle-même. Sinon, l’écran reste noir.', 'The console cuts the signal: the TV goes to standby by itself. Otherwise the screen stays black.')}
      checked={set.rest_screen_off !== false} onChange={(v) => change({ rest_screen_off: v })} /></PanelSectionRow>
    <PanelSectionRow><ToggleField label={tr('Couper le son', 'Mute the sound')} description={tr('Le son revient au réveil, sauf s’il était déjà coupé.', 'The sound comes back when the console wakes, unless it was already off.')}
      checked={set.rest_mute !== false} onChange={(v) => change({ rest_mute: v })} /></PanelSectionRow>
    <PanelSectionRow><ToggleField label={tr('Mettre en pause les téléchargements de Steam', 'Pause Steam’s downloads')} description={tr('Repris au réveil, s’ils tournaient avant.', 'They resume when the console wakes, if they were running before.')}
      checked={!!set.rest_pause_downloads} onChange={(v) => change({ rest_pause_downloads: v })} /></PanelSectionRow>
    <PanelSectionRow><ToggleField label={tr('Geler le jeu pendant le repos', 'Freeze the game during rest')}
      description={tr('Le jeu s’arrête net et repart au réveil. À éviter en ligne : le serveur peut couper la connexion.', 'The game stops, then resumes when the console wakes. Avoid it online: the server may drop you.')}
      checked={set.rest_freeze !== false} onChange={(v) => change({ rest_freeze: v })} /></PanelSectionRow>
    <PanelSectionRow><ToggleField label={tr('Consommation réduite', 'Draw less power')}
      description={lowPowerHint(restName, tr)}
      checked={set.rest_low_power !== false} onChange={(v) => change({ rest_low_power: v })} /></PanelSectionRow>
    <PowerRows set={set} change={change} />
  </PanelSection>;
}
