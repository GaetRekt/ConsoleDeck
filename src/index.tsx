import { isValidElement, useEffect, type ComponentType } from 'react';
import { ButtonItem, PanelSection, PanelSectionRow, ToggleField } from '@decky/ui';
import { addEventListener, callable, definePlugin, removeEventListener, routerHook, tabsHook, useQuickAccessVisible } from '@decky/api';
import { focusPanelStart, watchQuickAccessBack, watchQuickAccessOpen } from './qamFocus';
import { onGameActivity, refresh as gameNow, startGameWatch } from './game';
import { FaThumbtack, FaTv } from 'react-icons/fa';
import { clock, colon, followSteamClock, items, lang, tr, twelveHours } from './i18n';
import { CxMore, CxQamPanel, CxStyle, cxPlayUiSound, cxSafeRoute } from './ui/console';
import { milestoneWords } from './milestoneWords';
import { CxQamTitle, cxQuickTab } from './ui/quickTab';
import { deckyTabsHook } from './ui/deckyTabs';
import { SHORTCUTS_TAB, arrangedCopy, installTabLayout, noteTitles, withTitles, type Layout, type TabLayoutHandle } from './tabLayout';
import { arrangeQuickAccessStrip, clientSettings, deckyTabs, focusNavNodePrototype, mainWindow as steamMain, remotePlayStore, screensaverService, steamUIStore, uiAudio } from './ui/steamInternals';
import { TABS_ROUTE, TabsPage, openTabs } from './tabsPage';
import { ShortcutsPanel } from './shortcuts';
import { declinedGame, isInvite, noteFromNova, outdatedNote, overGame, placeOf, soundOf, startNotices, foldSubtext, type Note } from './notices';
import { QUIET_KEY, quietNow, startTrialWatch } from './trial';
import { quietLeft } from './quietHours';
import { soundToastsFollow } from './soundToastsVolume';
import { cycleNotice, cycleStore } from './updateCycle';
import { NOTIFICATIONS_ROUTE, NotificationsPage, deckyFacts, forgetLoadErrorsOf, forgetNotices, forgetOutdatedOf, keepLineAction, lineActions, openNotifications, openRoute, rememberNotice, noteRoute } from './notificationHistory';
import { playTier, startAchievements, type Milestone } from './achievements';
import { installSleepHide } from './sleepEntry';
import { dropOrphanViews, mainWindow } from './overlayView';
import { CxAccessStyle, accessClass, applyConsoleScale, calmLogo, dropCalmToasts, dropConsoleScale, prefs, reducedMotion, setPrefs, toastIcon } from './prefs';
import { cxServeUpdatesPage, startUpdates } from './ui/updates';
import { LOG_ROUTE, LogPage, userSteps } from './log';
import { APPEARANCE_ROUTE, AppearancePage, openAppearance } from './appearance';
import { RemoteSection, onRemote, screenSaverShown, startRemoteNow, wakeScreen } from './remote';
import { MoonlightSection } from './moonlight';
import { idleLease, releaseSteamIdle, startSteamIdleLease } from './remoteIdle';
import { deckLinkPending, startCallHold } from './callHold';
import { REST_ROUTE, RestPage, RestSection, onRest, restingNow, wakeFromRest } from './rest';
import { busyFor, filmFullScreen, onFilmChange, rebootedWords, rebootSoonLevel, rebootSoonWords, powerRefusedWords, savesCopyWords, startQuiet, uncleanStopWords, whenHome } from './moments';
import { VPN_ROUTE, VpnPage, VpnSection, vpnNote } from './vpn';
import { HealthSection, NetSection, SpeakerSection, healthNote } from './cards';
import { CONTROLLERS_ROUTE, DISPLAY_ROUTE, HubRoute, SETTINGS_ROUTE, STORAGE_ROUTE, SYSTEM_ROUTE, StoragePage, hubAt, openConsoleSettings, openStorage, setHubBodies } from './settingsHub';
import { startHubDoor } from './mainMenuSettings';
import { startMenuPlaces } from './menuPlaces';
import { ControllersBody, DisplayBody, SystemBody, followReducedMotion } from './hubPages';
import { startLook, storedLook, useConsoleLook } from './look';
import { pageColours, screensaverColours } from './lookSync';
import { LEGACY_ACCENT, PALETTE, chosenOf, cssLoader, readNova, setOption, themePaletteOf, valueOf } from './nova';
import { CONNECTIONS_ROUTE, ConnectionsPage, POWER_ROUTE, PowerPage, UPDATES_ROUTE, UpdatesConsolePage, openUpdates } from './consolePages';
import { MaintenanceBody, StatusWaiting, SystemStatus, TechDetails, WakeSection, useConsoleStatus } from './maintenancePanel';
import { installedWords } from './updateWords';
import { OverlayHost, onCurtainEvent, startCurtain, syncCurtain } from './curtain';
import { CURTAIN_ROUTE, CurtainEditor, CurtainSection } from './curtainEditor';
import { consoleToast, stopToasts } from './compactToast';
import { LUDUSAVI, quietLudusavi } from './ludusaviQuiet';
import { novaServe } from './ui/novaNotify';
import { stopEach } from './stopEach';
import { SOUND_ROUTE, SoundPage } from './soundPage';
import { RESTORE_ROUTE, RestorePage } from './restorePage';
import { busyReply, heldNote, startSteamRefresh } from './steamRefresh';
import { probeSteam, startClientProbe } from './steamProbe';
import { openSavesVoice } from './savesVoice';
import { GameModeSection, gameName, modeFailureWords, onModeFailure, restChanged, startGameModes } from './gameMode';
import { GameVolumeSection, startGameVolumes } from './gameVolume';
import { PlanBSection, stopPlanB, syncPlanB } from './planB';
import { startToastWords } from './toastWords';
import { LOAD_GRACE_MS, maskDeckyUpdates, routeDeckyToasts, runningPlugins } from './deckyToasts';
/** The plugins Decky runs now, by name (deckyToasts.ts runningPlugins: the stand-in Decky puts for a failed load left out). */
const loadedPlugins = (): string[] => { try { return runningPlugins((window as any).DeckyPluginLoader?.plugins); } catch { return []; } };
import { followPack } from './consoleSounds';
import { gainOf, startUiGain } from './soundVolume';

const getSettings = callable<[], any>('get_settings');
const busyAnswer = callable<[number, string], any>('busy_answer');
const steamRefreshAsk = callable<[string, number, number], any>('steam_refresh_ask');
const steamRefreshState = callable<[string, number, number, string], any>('steam_refresh_state');
const rebootNoticeShown = callable<[number, boolean], any>('reboot_notice_shown');
const rebootPutOff = callable<[], any>('reboot_put_off');
const rebootedShown = callable<[], any>('rebooted_shown');
const uncleanStopShown = callable<[], any>('unclean_stop_shown');
const steamClient = callable<[], any>('steam_client');
const PROBE_KEY = Symbol.for('consoledeck.steamProbe');
const steamProbeDone = callable<[string, any], any>('steam_probe_done');
const screensaverSettings = callable<[string, boolean, any], any>('screensaver_settings');
const pageLookSet = callable<[Record<string, string>], any>('page_look');
const saveSettings = callable<[any], any>('save_settings');
const setLanguage = callable<[string], any>('set_language');
const ludusaviQuietPlan = callable<[any], any>('ludusavi_quiet_plan');
const ludusaviQuietDone = callable<[any, boolean], any>('ludusavi_quiet_done');
const steamHold = callable<[], any>('steam_hold');
const HOLD_RETRY_MS = [5_000, 20_000, 60_000];     // steam_hold read again when the first read failed
/**Decky Ludusavi's own toasts quiet while ConsoleDeck copies the saves (ludusaviQuiet.ts). */
const ludusaviCall = (method: string, ...args: any[]) => {
  const backend = (window as any).DeckyBackend;
  if (typeof backend?.call !== 'function') return Promise.reject(new Error('no Decky backend'));
  return backend.call('loader/call_plugin_method', LUDUSAVI, method, ...args);
};
const lookAtLudusavi = () => quietLudusavi({
  loaded: () => { try { return !!(window as any).DeckyPluginLoader?.hasPlugin?.(LUDUSAVI); } catch { return false; } },
  get: (key) => ludusaviCall('get_config', key), set: (key, value) => ludusaviCall('set_config', key, value),
  plan: (current) => ludusaviQuietPlan(current), done: (before, now) => ludusaviQuietDone(before, now),
}).then((r) => { if (r === 'set' || r === 'failed') console.info(`[ConsoleDeck] Decky Ludusavi's toasts: ${r}`); });

// ConsoleDeck's own tab in the quick access menu, as GameDeck has (setting `quick_access_tab`, on by default).
// ConsoleDeck's own updates (ui/updates.tsx, shared with MediaDeck and NovaHome), on a page of their own.
// that page is « Mises à jour » of the console (consolePages.tsx): the system's first, then ConsoleDeck's.
const UPDATES_TITLE = tr('Mises à jour de ce panneau', 'This panel’s updates');   // no product name

/** The place this panel is (charter's lexicon), its title in Decky's list and in its own tab. */
const PLACE = tr('Paramètres de la console', 'Console settings');
const tab = cxQuickTab(0x434444 /* CDD */, PLACE, <FaTv />, <Panel />);
const syncTab = (settings: any) => tab.sync(settings?.quick_access_tab !== false);
// a « Raccourcis » tab of pinned plugins (shortcuts.tsx), and the menu's tabs in the player's order (tabLayout.ts).
const shortcutsTab = cxQuickTab(SHORTCUTS_TAB, tr('Raccourcis', 'Shortcuts'), <FaThumbtack />, <ShortcutsPanel openSettings={openTabs} />);
const layoutOf = (s: any): Layout => ({ on: s?.tab_layout === true, order: Array.isArray(s?.tab_order) ? s.tab_order : [], hidden: Array.isArray(s?.tab_hidden) ? s.tab_hidden : [] });
let layout: TabLayoutHandle | null = null;
const tabTitles = new Map<number, string>();
/** Every setting that lives outside the panel, as just read or saved: the tabs (ConsoleDeck's, then « Raccourcis », then
 * the order, which goes around them), the accessibility. Off, each one puts back what it changed. */
let quietWas = '';
let quietChanged: (() => void) | null = null;     // the notices' queue, once ConsoleDeck runs
function applySettings(settings: any) {
  if (!settings || typeof settings !== 'object') return;
  setPrefs(settings);
  // « Heures calmes » or « Ne pas déranger pendant un jeu » turned off (or their hours moved): what they held comes out now
  const quietNow = JSON.stringify([settings.quiet_hours, settings.quiet_from, settings.quiet_to, settings.quiet_in_game]);
  if (quietWas && quietNow !== quietWas) { try { quietChanged?.(); } catch { /* the next end of a game lets them out */ } }
  quietWas = quietNow;
  applyConsoleScale(settings);                             // « Taille du texte » and « Animations réduites » of the console
  if (settings.remote_enabled !== true) releaseSteamIdle();   // the remote off: Steam's screen saver delay given back
  syncTab(settings);
  shortcutsTab.sync(settings.shortcuts_tab === true);
  const on = settings.tab_layout === true;
  // the component that draws the tabs is given an arranged copy, the same way under Decky 3.3.1 and 4
  // (steamInternals.arrangeQuickAccessStrip); the former wrapper of Decky's render only when that renderer cannot be found
  // the tabs' titles read here from Steam's own list (React elements under the new client: tabLayout.ts tabTitle)
  if (on && !layout) layout = arrangeQuickAccessStrip((tabs) => { noteTitles(tabs, tabTitles); return arrangedCopy(tabs, layoutOf(prefs())); }) ?? installTabLayout(deckyTabsHook(), () => layoutOf(prefs()));
  else if (!on && layout) { layout.stop(); layout = null; }
  if (!reducedMotion(settings)) dropCalmToasts();
  void syncCurtain(settings);                              // the curtain's page address, while it is on
  void syncPlanB(settings).catch(() => undefined);         // plan B of Steam's switch (off by default)
  soundToastsFollow(settings.console_volume ?? 100);         // Sound Toasts under the one volume slider
}
const saveFromPage = async (patch: any) => { const r = await saveSettings(patch); if (r?.settings) applySettings(r.settings); return r; };
const StorageRoute = () => <StoragePage save={saveFromPage} />;
const NotificationsRoute = () => <NotificationsPage save={saveFromPage} />;
const CurtainRoute = () => <CurtainEditor save={saveFromPage} />;
const PowerRoute = () => <PowerPage apply={applySettings} />;
const ConnectionsRoute = () => <ConnectionsPage apply={applySettings} />;
const UpdatesRoute = () => <UpdatesConsolePage apply={applySettings} />;
const TabsRoute = () => <TabsPage ownTab={() => tab.status().registered} seen={() => withTitles(layout?.seen() ?? [], tabTitles)}
  registry={() => { try { return deckyTabs(tabsHook)?.registered() ?? []; } catch { return []; } }}
  save={saveFromPage} />;

/**The panel opens on its ways out — « Paramètres de la console », « Notifications », « Stockage » — drawn at
 * once, before the backend answers (the first button takes the focus, qamFocus.ts); then one line of the system's updates
 * and its buttons. Everything else is on the pages of the grid; the folds stay under « Options avancées ». */
/** The panel of the Quick Access menu in ConsoleDeck's place (the settings: craie in Escales), as its pages are: the look's
 * colours on its root, read there by the kit and by the theme (with and without it, the same). */
function QamRoot() {
  return <CxQamPanel style={useConsoleLook()}><CxStyle /><Panel /></CxQamPanel>;
}

function Panel() {
  const c = useConsoleStatus(applySettings);
  const { s } = c;
  const visible = useQuickAccessVisible();
  useEffect(() => {   // the first button takes the focus from Decky's back arrow (qamFocus.ts)
    if (!visible) return;
    const t = setTimeout(() => focusPanelStart(tr('Paramètres de la console', 'Console settings')), 120);
    return () => clearTimeout(t);
  }, [visible]);
  const set = s?.settings || prefs() || {};
  const change = c.change;
  return <div className={accessClass(set)}><CxAccessStyle />
    {s && <GameModeSection set={set} change={change} />}
    {s && <GameVolumeSection />}
    <PanelSection>
      <PanelSectionRow><ButtonItem layout="below" onClick={openConsoleSettings}>{tr('Paramètres de la console', 'Console settings')}</ButtonItem></PanelSectionRow>
      <PanelSectionRow><ButtonItem layout="below" onClick={openNotifications}>{tr('Notifications', 'Notifications')}</ButtonItem></PanelSectionRow>
      {set.storage_card !== false && <PanelSectionRow><ButtonItem layout="below" onClick={openStorage}>{tr('Stockage', 'Storage')}</ButtonItem></PanelSectionRow>}
    </PanelSection>
    <PanelSection title={tr('Mises à jour', 'Updates')}>
      {s ? <SystemStatus c={c} /> : <StatusWaiting c={c} />}
    </PanelSection>
    {s && <PanelSection>
      <CxMore title={tr('Options avancées', 'Advanced options')}>
        <CxMore title={tr('Entretien du système', 'System maintenance')}>
          <MaintenanceBody c={c} updatesTitle={UPDATES_TITLE} onUpdates={openUpdates} />
        </CxMore>
        <CxMore title={tr('Alimentation', 'Power')}>
          <WakeSection c={c} />
          <RestSection set={set} change={change} />
        </CxMore>
        <CxMore title={tr('Connexions et diagnostics', 'Connections and diagnostics')}>
          <RemoteSection set={set} change={change} />
          <MoonlightSection set={set} change={change} />
          <VpnSection />
          {set.health_card !== false && <HealthSection set={set} change={change} />}
          {set.net_test !== false && <NetSection />}
          {set.speaker_test !== false && <SpeakerSection set={set} change={change} />}
        </CxMore>
        <CxMore title={tr('Interface', 'Interface')}>
          <CurtainSection set={set} change={change} />
          <PlanBSection set={set} change={change} />
          <PanelSection title={tr('Apparence', 'Appearance')}>
            <PanelSectionRow><ButtonItem layout="below" description={tr('Couleur, pictogrammes et lisibilité, en plein écran.', 'Colors, button prompts and readability, full screen.')} onClick={openAppearance}>{tr('Apparence de la console', 'Console appearance')}</ButtonItem></PanelSectionRow>
            <PanelSectionRow><ButtonItem layout="below" description={tr('Place, durée, sons, ne pas déranger pendant un jeu, succès.', 'Place, duration, sounds, do not disturb during a game, achievements.')} onClick={openNotifications}>{tr('Notifications', 'Notifications')}</ButtonItem></PanelSectionRow>
            <PanelSectionRow><ButtonItem layout="below" description={tr('L’ordre des onglets de ce menu, ceux à masquer, un onglet de raccourcis vers les plugins.', 'The order of this menu’s tabs, the ones to hide, a tab of shortcuts to your plugins.')} onClick={openTabs}>{tr('Onglets et raccourcis', 'Tabs and shortcuts')}</ButtonItem></PanelSectionRow>
          </PanelSection>
        </CxMore>
        <PanelSection title={tr('Plus', 'More')}>
          <PanelSectionRow><ToggleField label={tr('Onglet dans l’accès rapide', 'Tab in Quick Access')} description={tr('Les paramètres de la console ont leur propre onglet dans ce menu, à côté de celui des plugins.', 'The console settings get their own tab in this menu, beside the plugins’ tab.')} checked={set.quick_access_tab !== false} onChange={(v) => change({ quick_access_tab: v })} /></PanelSectionRow>
          <CxMore title={tr('Cartes du panneau', 'Panel cards')}>
            <PanelSectionRow><ToggleField label={tr('Santé', 'Health')} description={tr('Températures, charge, place sur les disques de jeux.', 'Temperatures, load, free space on the game disks.')} checked={set.health_card !== false} onChange={(v) => change({ health_card: v })} /></PanelSectionRow>
            <PanelSectionRow><ToggleField label={tr('Raccourci Stockage', 'Storage shortcut')} description={tr('Accès au stockage depuis ce panneau.', 'Open storage from this panel.')} checked={set.storage_card !== false} onChange={(v) => change({ storage_card: v })} /></PanelSectionRow>
            <PanelSectionRow><ToggleField label={tr('Test de connexion', 'Connection test')} checked={set.net_test !== false} onChange={(v) => change({ net_test: v })} /></PanelSectionRow>
            <PanelSectionRow><ToggleField label={tr('Test des haut-parleurs', 'Speaker test')} checked={set.speaker_test !== false} onChange={(v) => change({ speaker_test: v })} /></PanelSectionRow>
          </CxMore>
          <TechDetails c={c} />
        </PanelSection>
      </CxMore>
    </PanelSection>}
  </div>;
}

/** The steps of a cycle of the system's updates (their notes share the key system-update:<step>). */
const SYSTEM_STEPS = ['pending', 'installing', 'installed', 'failed'];
/** What the current cycle told already (a reload keeps it). */
const updateCycle = cycleStore(() => { try { return localStorage; } catch { return null; } });
const messages: Record<string, (d: any) => [string, string] | null> = {
  // what follows depends on « Installer au repos » (and, when it is on, it is kept in the history only:
  // the player hears of it once installed —)
  // nothing « disponible » when the install is automatic — nothing waits for the player
  pending: (d) => prefs().auto_install
    ? [tr(`${d.count} mise${d.count > 1 ? 's' : ''} à jour prévue${d.count > 1 ? 's' : ''}`, `${d.count} update${d.count === 1 ? '' : 's'} planned`),
      tr('Installation au prochain repos de la console.', 'Installed the next time the console rests.')]
    : [tr(`${d.count} mise${d.count > 1 ? 's' : ''} à jour disponible${d.count > 1 ? 's' : ''}`, `${d.count} update${d.count === 1 ? '' : 's'} available`),
      tr('À installer dans Paramètres de la console › Mises à jour.', 'Install them from Console settings › Updates.')],
  installing: (d) => [tr('Mise à jour du système', 'System update'), tr(`${items(d.count)} en cours d’installation.`, `Installing ${items(d.count)}.`)],
  installed: (d) => [prefs().auto_install ? tr('Mises à jour installées', 'Updates installed') : tr('Mise à jour terminée', 'Update finished'), installedWords(d)],
  'test-woke': (d) => d.early ? [tr('Réveil réussi', 'Woke up'), tr(`Réveillée avant l’horloge, ${d.seconds} s après la mise en veille.`, `Woke before the alarm, ${d.seconds} s after going to sleep.`)]
    : [tr('Réveillée par l’horloge', 'Woken by the alarm'), tr('Le réveil par le réseau n’a pas eu lieu pendant l’essai.', 'The network wake did not happen during the test.')],
  failed: (d) => [tr('La mise à jour a échoué', 'The update failed'), (d.failed?.length ? tr(`Pas fini${colon}${userSteps(d.failed)}. `, `Not finished${colon}${userSteps(d.failed)}. `) : '')
    + tr('Le reste a été fait ; le journal est dans Paramètres de la console › Mises à jour.', 'The rest was done; the log is in Console settings › Updates.')],
};

/** A notification's screen, opened from its toast (Steam's) or from the history. */
const goTo = (route: string) => openRoute(route);

/** At the end of a game (a film, the rest, the start), the held notifications not shown one by one (notices.ts): how
 * many, and from where. */
const heldSummary = (count: number, sources: string[], why?: string) => ({
  title: why === 'rest' ? tr(`Et ${count} de plus pendant le repos`, `And ${count} more during rest`)
    : why === 'start' ? tr(`Et ${count} de plus au démarrage`, `And ${count} more at the start`)
      : why === 'night' ? tr(`Et ${count} de plus pendant les heures calmes`, `And ${count} more during the quiet hours`)
        : tr(`Et ${count} de plus pendant le jeu`, `And ${count} more during the game`),
  // places, never a plugin's name (the sources come through placeOf)
  body: tr(`${sources.join(' · ')} — dans Notifications`, `${sources.join(' · ')} — in Notifications`) });

// The milestones of a game's achievements, in a sentence; A opens the game's achievements.
const milestoneNote = (m: Milestone): Note => ({ ...milestoneWords(m), route: m.appid > 0 ? `/library/app/${m.appid}/achievements` : undefined });

export default definePlugin(() => {
  // the views a former load left over Steam (a toast, the rest page) closed first
  try { const n = dropOrphanViews(); if (n) console.info(`[ConsoleDeck] ${n} view(s) left by a former load closed`); } catch { /* none */ }
  void setLanguage(lang).catch(() => undefined);
  // the console's look (Apparence): the registry joined at once, the rest once the settings are read (look.tsx)
  const look = startLook({
    settings: prefs, applyNow: applyConsoleScale, steamMotion: followReducedMotion,
    save: async (patch) => { const r = await saveSettings(patch); if (r?.settings) applySettings(r.settings); return r; },
    // the theme's former choice of colour, read once (the first start only), never waited for long
    themeChoice: () => Promise.race([
      readNova(cssLoader()).then((st) => (st.kind === 'ready' ? { accent: chosenOf(st.theme, LEGACY_ACCENT), palette: chosenOf(st.theme, PALETTE) } : {})),
      new Promise<{}>((done) => setTimeout(() => done({}), 4000)),
    ]),
    // the theme's « Palette » on the console's preset, so that Steam without the plugins looks the same (Nova 3 and later)
    themePalette: async (palette) => {
      const call = cssLoader();
      const st = await readNova(call);
      if (st.kind !== 'ready') return;
      const value = themePaletteOf(st.theme, palette);
      if (value && valueOf(st.theme, PALETTE) !== value) await setOption(call, st.themes, PALETTE, value);
    },
    screensaver: () => screensaverWords(),
  });
  // the console's one lease of Steam's screen saver delay (steamIdleLease.ts), for the remote and MediaDeck;
  // the former keys merged, and the remote's holding of a previous load ended (a delay left at « Désactivé » comes back)
  startSteamIdleLease();
  const stopRemoteNow = startRemoteNow();                 // GameDeck's transfers for the phone's page, Steam's word on its screen saver
  releaseSteamIdle();
  const stopBack = watchQuickAccessBack();   // the focus comes back to the plugin just left
  const stopOpen = watchQuickAccessOpen();   // when the menu opened (the panel's first button takes the focus)
  const stopClock = followSteamClock();      // the time follows Steam's 12/24-hour setting
  // whether a game runs, from Steam's events (game.ts). A note that comes during a game waits for its end while « Ne
  // pas déranger pendant un jeu » is on (the default: nothing is drawn over the game), and shows at once when it is off
  // (notices.ts). Each one goes to the panel's history, with ConsoleDeck's icon.
  // Steam's store of its apps through steamInternals (its global on both clients, DFL's Router on Decky 3 else)
  const stopGame = startGameWatch({ store: () => steamUIStore() });
  // « Mettre en veille » out of Steam's power menu while « Empêcher la mise en veille » and its own switch are on
  const stopSleepEntry = installSleepHide(() => { const w = mainWindow(); return (w?.BrowserWindow || w?.m_BrowserWindow)?.document || null; },
    () => prefs().no_suspend !== false && prefs().hide_sleep_entry !== false);
  // at the place chosen in Apparence — Steam's toast where the theme puts it, or ConsoleDeck's compact one above
  // the legend (compactToast.tsx).
  // another plugin's notification keeps its own logo, picture and action (ui/novaNotify.ts).
  // a person's message or a room ready to join shows over a game like Steam's own (notices.ts overGame): « urgent » for the drawing only
  // a message at the `call` level drawn silent, with the message sound beside it (notices.ts soundOf)
  const show = (n: Note): boolean => consoleToast({ title: n.title, body: n.body, icon: isValidElement(n.logo) ? calmLogo(n.logo) : toastIcon(FaTv), urgent: n.urgent || overGame(n), ...soundOf(n),
    source: n.source, place: n.source && n.source !== 'ConsoleDeck' ? placeOf(n, tr) : undefined, image: n.image, key: n.key ? JSON.stringify([n.source || 'ConsoleDeck', n.key]) : undefined,
    defer: () => notices.defer(n), tray: n.tray, replace: n.replace,
    onClick: n.onClick, fallbackClick: n.route ? () => goTo(n.route!) : openNotifications });
  // MediaDeck full screen counts as a game; the rest and the first two minutes after Steam
  // started hold every non-urgent note (moments.ts); each of them ending lets the held ones out.
  const free = startQuiet({ onGame: onGameActivity, onFilm: onFilmChange });
  // the other plugins' trials (GameDeckTrial, MediaDeckTrial): their notes are neither shown nor kept (trial.ts)
  const trials = startTrialWatch();
  let steamHeld = true;     // Steam's update held, until the backend says otherwise (below)
  // the screen saver held off while a call rings or an invitation waits (callHold.ts), through the console's one lease
  const callHold = startCallHold({ lease: () => { try { return idleLease(); } catch { return null; } }, pending: () => deckLinkPending() });
  const notices = startNotices({ show, quiet: () => prefs().quiet_in_game !== false, playing: () => gameNow() || filmFullScreen(),
    resting: () => (restingNow() ? 'rest' : free.starting() ? 'start' : ''), onGame: free.on, summary: heldSummary, record: rememberNotice,
    // the quiet hours (quietHours.ts), their end lets the held ones out; the summary names places
    night: () => quietLeft(prefs()), later: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); }, place: (n) => placeOf(n, tr),
    // an offer of a version already installed, a disabled plugin's failed load: neither shown nor kept
    tr, outdated: (n) => outdatedNote(n, deckyFacts(steamHeld))
      // the update of a game the user turned down is not said
      || declinedGame(n, prefs().declined_updates),
    trial: (n) => trials.trialNote(n),
    // a mark set to 'wake' (DeckLinkTrial = 'wake'): the real wake, nothing kept (trial.ts)
    keepNothing: (n) => trials.keepNothing(n),
    // a call or an invitation to play wakes the screen as a person would: the rest ends, Steam's screen saver closes, and
    // it does not come back while the call rings or the invitation waits (callHold.ts)
    wake: (n) => { wakeFromRest(isInvite(n) ? 'invite' : 'call'); wakeScreen(); callHold.start(n); },
    // such a note is never drawn under Steam's screen saver: held until it is gone, as during the rest
    saver: () => screenSaverShown() });
  quietChanged = () => notices.rearm();
  // the console's one queue. MediaDeck, NovaHome and GameDeck find this host and hand their notifications to
  // it; ConsoleDeck draws them all, one at a time, under one « Ne pas déranger pendant un jeu ».
  const stopHost = novaServe({ owner: 'ConsoleDeck', quietInGame: () => prefs().quiet_in_game !== false,
    // the sender's action stays on its line of the history (A on an invitation opens it); the same key replaces (notices.ts)
    send: (n) => { const note = noteFromNova(n); if (!trials.keepNothing(note)) keepLineAction(note); notices.say({ ...note, route: noteRoute(note) }); return true; } });
  // a sender's `subtext` (DeckLink: what to press to open the invitation) is folded into the body before the shared file
  // cleans the note (ui/novaNotify.ts keeps the fields of its first form): the second line of the toast and of the history
  foldSubtext();
  // the volume of the console's sounds on Steam's playback while Audio Loader is not loaded (soundVolume.ts)
  const stopUiGain = startUiGain({ manager: () => uiAudio()?.m_AudioPlaybackManager, volume: () => gainOf(prefs().console_volume ?? 100),
    audioLoader: () => { try { return !!(window as any).DeckyPluginLoader?.hasPlugin?.('Audio Loader'); } catch { return false; } } });
  // the console's pack followed when it has just taken its present name (consoleSounds.ts)
  void followPack(callable<[], any>('console_sounds_status')).catch(() => undefined);
  // Decky's own toasts and the other plugins' through the same queue; while Steam's
  // update is held, Decky's pending updates out of sight (no « v4.0.0 » to press, no orange badge) — deckyToasts.ts. Held
  // until the backend says otherwise: never a press on Decky 4 meanwhile (steamHeld, declared above with the queue).
  const deckyLoader = () => { try { return (window as any).DeckyPluginLoader ?? null; } catch { return null; } };
  // « Manette connectée », « Manette déconnectée » in Steam's own notifications, in French (toastWords.ts)
  const stopToastWords = startToastWords(() => (window as any).LocalizationManager);
  const deckyMask = maskDeckyUpdates(deckyLoader()?.deckyState, () => steamHeld);
  const stopDeckyToasts = routeDeckyToasts({ loader: deckyLoader, say: (n) => notices.say(n), held: () => steamHeld, tr,
    warn: (what, e) => console.warn(`[ConsoleDeck] Decky's toasts (${what})`, e),
    // Steam's store of notifications (a global on both clients), where a toast shown by the queue goes without a tray
    store: () => { try { return (window as any).NotificationStore ?? null; } catch { return null; } },
    newAction: () => { const n = Number((window as any).DFL?.ESteamNotificationAction?.New); return Number.isInteger(n) ? n : 0; },
    // a failed load followed by a good one is no alert (deckyToasts.ts LOAD_GRACE_MS)
    loaded: (name) => loadedPlugins().includes(name), later: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
    recovered: (name) => forgetLoadErrorsOf([name]),
    plugins: () => { try { return ((window as any).DeckyPluginLoader?.plugins || []).map((p: any) => String(p?.name || '')).filter(Boolean); } catch { return []; } } });
  // and the lines of such loads already in the history go once the plugins run (half a minute after the start); so do
  // the lines that no longer say something true (outdatedNote), two minutes after the start (Decky has looked for updates
  // then) and every ten minutes (a plugin updated since)
  const forgetTimer = setTimeout(() => forgetLoadErrorsOf(loadedPlugins()), LOAD_GRACE_MS);
  const outdatedFirst = setTimeout(() => forgetOutdatedOf(deckyFacts(steamHeld)), 4 * LOAD_GRACE_MS);
  const outdatedEvery = setInterval(() => forgetOutdatedOf(deckyFacts(steamHeld)), 10 * 60_000);
  // read again: a backend still starting (or that failed once) never leaves Decky's updates masked for the whole session
  let holdTimers: any[] = [];
  const readHold = (): Promise<boolean> => steamHold()
    .then((r) => { const was = steamHeld; steamHeld = r?.held !== false; if (was !== steamHeld) deckyMask.refresh(); return true; })
    .catch(() => false);
  void readHold().then((ok) => {
    if (!ok) holdTimers = HOLD_RETRY_MS.map((ms) => setTimeout(() => void readHold(), ms));
    deckyMask.refresh();
  });
  const holdEvery = setInterval(() => void readHold(), 30 * 60_000);
  let stopUnclean = () => undefined as void;
  const homePath = () => { try { return String(steamMain()?.m_history?.location?.pathname || ''); } catch { return ''; } };
  const listener = addEventListener<[any]>('consoledeck', (event) => {
    // the web remote, the rest mode, the health alerts
    if (event?.kind === 'remote') { onRemote(event); return; }
    if (event?.kind === 'rest') { onRest(event); if (event.on === false) free.changed(); if (typeof event.on === 'boolean') restChanged(event.on); return; }
    // the backend asks what keeps the console busy (MediaDeck, even paused); the reboot of an update
    // counts down (a press puts it off); the console says it restarted for an update, two minutes after the start
    // for a reboot, Steam's tray too: a restart would empty it (read only, steamRefresh.trayHolds)
    if (event?.kind === 'busy') { void busyAnswer(Number(event.id) || 0, busyReply(String(event.purpose || ''), busyFor())).catch(() => undefined); return; }
    // the backend reboots only once told the countdown is on screen; a press on it puts the reboot off
    if (event?.kind === 'reboot-soon') {
      const w = rebootSoonWords(event, tr);
      // a short sound at the start of the countdown (a minute before), silence for its last ten seconds
      const shown = !!w && notices.say({ title: w[0], body: w[1], kind: 'update', urgent: true, level: rebootSoonLevel(event), key: 'reboot-soon',
        onClick: event.postponed ? undefined : () => { void rebootPutOff().catch(() => undefined); goTo(UPDATES_ROUTE); } });
      if (event.id) void rebootNoticeShown(Number(event.id) || 0, shown).catch(() => undefined);
      return;
    }
    // the restart that finished an update closes its cycle in the history: the key of the cycle's last step
    if (event?.kind === 'rebooted') { const w = rebootedWords(event, clock, tr); notices.say({ title: w[0], body: w[1], kind: 'update', level: 'info', route: UPDATES_ROUTE, key: 'system-update:rebooted' }); void rebootedShown().catch(() => undefined); return; }
    // a start after the console went off without a clean shutdown (a power cut, a freeze): said once, on screen, when the
    // player reaches the home (not under the rest nor in a game); after six hours without it, in the history only
    if (event?.kind === 'unclean-stop') {
      stopUnclean();
      let said = false;
      const say = (historyOnly: boolean) => {
        if (said) return;
        said = true;
        const w = uncleanStopWords(event, clock, tr);
        notices.say({ title: w[0], body: w[1], kind: 'other', level: 'info', key: 'power:unclean-stop', route: POWER_ROUTE, ...(historyOnly ? { historyOnly: true } : {}) });
        void uncleanStopShown().catch(() => undefined);
      };
      const stopWait = whenHome(() => say(false), { path: homePath, open: () => notices.open(), later: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); } });
      const giveUp = setTimeout(() => { stopWait(); say(true); }, 6 * 3600_000 + 5000);
      stopUnclean = () => { stopWait(); clearTimeout(giveUp); };
      return;
    }
    // a switch-off after the rest, or the return to sleep after the upkeep, refused by the system: the console stayed on
    if (event?.kind === 'power-refused') { const w = powerRefusedWords(event, tr); notices.say({ title: w[0], body: w[1], kind: 'other', level: 'info', key: 'power:refused', route: POWER_ROUTE }); return; }
    // the copy of the saves made at rest says itself here, in French, by the queue
    if (event?.kind === 'saves') { void lookAtLudusavi(); const w = savesCopyWords(event, tr); if (w) notices.say({ title: w.title, body: w.body, kind: w.level === 'error' ? 'disk' : 'other', level: w.level, key: 'saves', route: STORAGE_ROUTE }); return; }
    if (event?.kind === 'curtain') { onCurtainEvent(event); return; }   // B on a controller
    if (event?.kind === 'settings') { applySettings(event.settings); return; }   // a save made elsewhere than the panel
    if (event?.kind === 'vpn') { const m = vpnNote(event); if (m) notices.say({ title: m[0], body: m[1], kind: 'other', route: VPN_ROUTE }); return; }
    if (event?.kind === 'health') {
      // one key per disk (the queue keeps the newest of a key), A opens Stockage
      for (const a of Array.isArray(event.alerts) ? event.alerts : []) {
        const [title, body] = healthNote(a);
        notices.say(a?.kind === 'disk' ? { title, body, kind: 'disk', key: `health:disk:${a.path}`, route: STORAGE_ROUTE, ...(a.restate ? { historyOnly: true, restate: true } : {}) }
          : a?.kind === 'btrfs' ? { title, body, kind: 'disk', key: `health:btrfs:${a.path}`, route: STORAGE_ROUTE }
            // the plugins' memory is backstage for a player: a line of the history only, never a toast
            : a?.kind === 'loader-memory' ? { title, body, kind: 'other', level: 'info', key: 'health:loader-memory', historyOnly: true }
            : { title, body, kind: 'other', level: 'action', route: POWER_ROUTE });
      }
      return;
    }
    const m = messages[event?.kind]?.(event);
    // one line per cycle of the system's updates — planned, installing, installed (or failed) carry
    // the key system-update:<step>, and the history keeps the newest of a cycle only (notices.py one_per_cycle). While the
    // console installs by itself at rest, only the end is shown: « prévues » and « en cours » go to the history alone.
    const cycle = SYSTEM_STEPS.includes(event?.kind) ? `system-update:${event.kind}` : undefined;
    // ONE toast per cycle, « Installer au repos » on or off (updateCycle.ts); the other steps go to the history alone
    if (m && cycle && cycleNotice(event.kind, !!prefs().auto_install, updateCycle) === 'history') { rememberNotice({ title: m[0], body: m[1], kind: 'update', route: UPDATES_ROUTE, key: cycle }, false); return; }
    if (m) notices.say({ title: m[0], body: m[1], kind: 'update', level: event?.kind === 'failed' ? 'error' : event?.kind === 'test-woke' ? 'action' : 'info',
      route: event?.kind === 'test-woke' ? CONNECTIONS_ROUTE : UPDATES_ROUTE, key: cycle });
  });
  // richer achievements (achievements.ts): a sound by rarity with Steam's own notification, « 100 % », « Plus que 2 ».
  const stopAchievements = startAchievements({
    // through Steam's playback of its sounds (the console's pack, the volume of the console's sounds); none when GameDeck plays it
    // never a sound without its toast — only while a note would show now (no game held under
    // « Ne pas déranger », no rest, no start, no quiet hours); GameDeck's own toast of the unlock is shown then too
    unlock: (u) => { if (prefs().achievement_sounds !== false && !quietNow(() => notices.open())) playTier(u, cxPlayUiSound); },
    milestone: (m) => { if (prefs()[m.kind === 'complete' ? 'achievement_complete' : 'achievement_almost'] !== false) notices.say(milestoneNote(m)); },
  });
  // whether a sound may play now (trial.ts quietNow): read by GameDeck before its own achievement sound
  try { (globalThis as any)[Symbol.for(QUIET_KEY)] = () => quietNow(() => notices.open()); } catch { /* not published */ }
  // Steam's interface restarted at rest when its memory stays too high (steamRefresh.ts)
  // a restart due that waits is said on the Updates page (the backend keeps it), and once as a notification when the memory
  // stays too high behind a lasting hold
  const stopRefresh = startSteamRefresh({ ask: (why, heap, updates) => steamRefreshAsk(why, heap, updates), enabled: () => prefs().steam_refresh !== false, busy: () => (restingNow() ? 'rest' : ''),
    restart: () => { try { (globalThis as any).SteamClient?.User?.StartRestart?.(false); } catch (e) { console.warn('[ConsoleDeck] Steam restart', e); } },
    report: (why, heap, updates, held) => { void steamRefreshState(why, heap, updates, held).catch(() => undefined); },
    say: (heap, held) => { const w = heldNote(heap, held, tr); notices.say({ title: w[0], body: w[1], kind: 'other', level: 'action', key: 'steam-refresh:held', route: UPDATES_ROUTE }); } });
  // after a change of Steam's client: what the plugins reach inside Steam and the theme's hold, said in the history
  // (steamProbe.ts); read only
  const probeNow = () => probeSteam({
    interface: () => steamUIStore(), mainWindow: () => steamMain(), sounds: () => uiAudio(), clientSettings: () => clientSettings(),
    remotePlay: () => remotePlayStore(), navigation: () => focusNavNodePrototype(), screensavers: () => screensaverService(),
    notifications: () => (window as any).NotificationStore ?? null,
  }, (() => { try { const w = steamMain(); return (w?.BrowserWindow || w?.m_BrowserWindow)?.document || null; } catch { return null; } })());
  // something missing after a change of the client: said as a notification that opens the Updates page
  const stopProbe = startClientProbe({ client: () => steamClient(), done: (v, r) => steamProbeDone(v, r), probe: probeNow,
    alert: (e) => { notices.say({ title: String(e?.title || ''), body: String(e?.body || ''), kind: 'other', level: 'action', key: 'steam-client:probe', route: UPDATES_ROUTE }); },
    later: (fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); } });
  // the same check on demand, read only, for a diagnosis from outside (nothing is written, nothing is said)
  (globalThis as any)[PROBE_KEY] = probeNow;
  // The console's screensaver on Steam's language and clock, and in the console's colours (its settings.json, written only when
  // it changes)
  // the pages outside Steam (the web remote, the rest's time) in the console's look: told at once, then at each change
  let pageLookSent = '';
  const pageLook = () => {
    const colours = pageColours(storedLook()), key = JSON.stringify(colours);
    if (key === pageLookSent) return;
    pageLookSent = key;
    void pageLookSet(colours).catch(() => { pageLookSent = ''; });
  };
  pageLook();
  const screensaverWords = () => { pageLook(); void screensaverSettings(lang, !twelveHours(), screensaverColours(storedLook())).catch(() => undefined); };
  const screensaverFirst = setTimeout(screensaverWords, 30_000);
  const screensaverEvery = setInterval(screensaverWords, 30 * 60_000);
  // one voice on the saves — GameDeck hands ConsoleDeck what its saves_health found
  const closeSavesVoice = openSavesVoice({ tr, storage: () => { try { return localStorage; } catch { return null; } }, quiet: () => trials.recent(),
    // nothing wrong any more: the line said before leaves the history (it would still say « dossier non couvert »)
    healed: () => forgetNotices(['saves-health']),
    // `again`: the same problems, already said — only the words of their line are brought up to date, nothing is shown
    say: (n, again) => notices.say({ title: n.title, body: n.body, kind: 'other', level: n.level, key: 'saves-health', route: STORAGE_ROUTE,
      ...(again ? { historyOnly: true, restate: true } : {}) }) });
  // the log, full screen; the tab, once the settings are read (nothing else is asked at load).
  // each page inside an error boundary (a page that breaks after a change of Steam says so, B goes back).
  const safe = <P extends object>(Page: ComponentType<P>) => cxSafeRoute('ConsoleDeck', Page);
  routerHook.addRoute(LOG_ROUTE, safe(LogPage), { exact: true });
  // « Paramètres » is one application with rubrics (settingsHub.tsx); the pages are its rubrics, and their
  // former routes (a notification opens /consoledeck/updates) show the hub open on them
  setHubBodies({ display: DisplayBody, sound: SoundPage, controllers: ControllersBody, connections: ConnectionsRoute, power: PowerRoute, storage: StorageRoute,
    updates: UpdatesRoute, system: SystemBody, notifications: NotificationsRoute, appearance: AppearancePage, tabs: TabsRoute });
  routerHook.addRoute(APPEARANCE_ROUTE, safe(hubAt('appearance')), { exact: true });
  routerHook.addRoute(UPDATES_ROUTE, safe(hubAt('updates')), { exact: true });
  routerHook.addRoute(TABS_ROUTE, safe(hubAt('tabs')), { exact: true });
  routerHook.addRoute(REST_ROUTE, safe(RestPage), { exact: true });
  routerHook.addRoute(VPN_ROUTE, safe(VpnPage), { exact: true });                  // the VPN page
  routerHook.addRoute(CURTAIN_ROUTE, safe(CurtainRoute), { exact: true });         // the curtain's placement
  // one door — the main menu's « Paramètres » opens the hub; Steam's page if the hub breaks
  routerHook.addRoute(SETTINGS_ROUTE, HubRoute, { exact: true });
  const stopDoor = startHubDoor(SETTINGS_ROUTE, { playing: gameNow, onGame: onGameActivity });
  const stopPlaces = startMenuPlaces({ playing: gameNow, onGame: onGameActivity });
  routerHook.addRoute(STORAGE_ROUTE, safe(hubAt('storage')), { exact: true });
  routerHook.addRoute(NOTIFICATIONS_ROUTE, safe(hubAt('notifications')), { exact: true });
  routerHook.addRoute(POWER_ROUTE, safe(hubAt('power')), { exact: true });             // the grid's own pages
  routerHook.addRoute(CONNECTIONS_ROUTE, safe(hubAt('connections')), { exact: true });
  routerHook.addRoute(SOUND_ROUTE, safe(hubAt('sound')), { exact: true });              // the page « Son »
  routerHook.addRoute(DISPLAY_ROUTE, safe(hubAt('display')), { exact: true });          // the hub's new rubrics
  routerHook.addRoute(CONTROLLERS_ROUTE, safe(hubAt('controllers')), { exact: true });
  routerHook.addRoute(SYSTEM_ROUTE, safe(hubAt('system')), { exact: true });
  routerHook.addRoute(RESTORE_ROUTE, safe(RestorePage), { exact: true });          // « Restaurer une sauvegarde »
  routerHook.addGlobalComponent('ConsoleDeckOverlay', OverlayHost);          // the curtain, the compact toast
  const stopCurtain = startCurtain();
  const stopGameModes = startGameModes(prefs, undefined, restingNow);
  const stopGameVolumes = startGameVolumes(prefs);                                                 // « Volume de ce jeu » // « Mode de ce jeu » (gameMode.tsx)
  // a profile refused by BC-250 Performance is said, not only logged
  const stopModeFailure = onModeFailure((f) => { const w = modeFailureWords(f, f.profile, gameName(f.appid)); notices.say({ title: w[0], body: w[1], kind: 'other', level: 'error', key: `game-mode:${f.appid}:${f.step}` }); });
  // its updates said under its place (the toast's title, the console's page), never its name
  const stopUpdates = startUpdates({ name: 'ConsoleDeck', label: () => PLACE, icon: FaTv, settings: openUpdates });
  const stopUpdatesPage = cxServeUpdatesPage('ConsoleDeck', openUpdates);   // one page for every plugin's updates
  // Decky Ludusavi may load after ConsoleDeck: looked at a little after the start, then after each copy of the saves
  const ludusaviTimer = setTimeout(() => { void lookAtLudusavi(); }, 20000);
  let gone = false;
  void getSettings().then((r) => { if (!gone) { applySettings(r?.settings || {}); void look.begin(r?.settings || {}); } }).catch(() => { if (!gone) syncTab({}); });
  return {
    name: 'ConsoleDeck',
    // the panel's title is its place, never the product (the console's lexicon) — the name
    // the tabs page gives its tab too; Steam's class through steamInternals on both clients (ui/quickTab.tsx)
    titleView: <CxQamTitle>{PLACE}</CxQamTitle>,
    content: <QamRoot />,   // the charter's rules with the panel they style; the console's focus without a theme
    icon: <FaTv />,
    onDismount() {
      gone = true;
      stopEach([
        () => look.stop(), stopDoor, stopPlaces, () => clearTimeout(ludusaviTimer), () => layout?.stop(), () => { layout = null; }, () => shortcutsTab.stop(),
        () => tab.stop(), stopUpdates, stopUpdatesPage, dropCalmToasts, dropConsoleScale, () => routerHook.removeRoute(LOG_ROUTE),
        () => routerHook.removeRoute(APPEARANCE_ROUTE), () => routerHook.removeRoute(UPDATES_ROUTE), () => routerHook.removeRoute(TABS_ROUTE),
        () => routerHook.removeRoute(REST_ROUTE), () => routerHook.removeRoute(VPN_ROUTE), stopCurtain, stopToasts, stopGameModes, stopGameVolumes, stopPlanB,
        stopModeFailure, () => routerHook.removeRoute(CURTAIN_ROUTE), () => routerHook.removeGlobalComponent('ConsoleDeckOverlay'),
        () => routerHook.removeRoute(SETTINGS_ROUTE), () => routerHook.removeRoute(STORAGE_ROUTE), () => routerHook.removeRoute(NOTIFICATIONS_ROUTE),
        () => routerHook.removeRoute(POWER_ROUTE), () => routerHook.removeRoute(CONNECTIONS_ROUTE), () => routerHook.removeRoute(SOUND_ROUTE),
        () => routerHook.removeRoute(RESTORE_ROUTE), () => routerHook.removeRoute(DISPLAY_ROUTE), () => routerHook.removeRoute(CONTROLLERS_ROUTE),
        () => routerHook.removeRoute(SYSTEM_ROUTE), () => setHubBodies({}), stopDeckyToasts, stopToastWords, () => clearTimeout(forgetTimer),
        () => clearTimeout(outdatedFirst), () => clearInterval(outdatedEvery), () => deckyMask.stop(), () => holdTimers.forEach(clearTimeout),
        () => clearInterval(holdEvery), stopUiGain, () => removeEventListener('consoledeck', listener), () => trials.stop(), releaseSteamIdle, stopAchievements, stopHost,
        () => { quietChanged = null; }, () => notices.stop(), () => callHold.stop(), () => lineActions.clear(), () => free.stop(), stopBack, stopOpen, stopClock,
        stopGame, stopSleepEntry, stopRefresh, closeSavesVoice, stopProbe, stopUnclean, () => { delete (globalThis as any)[PROBE_KEY]; },
        () => { delete (globalThis as any)[Symbol.for(QUIET_KEY)]; }, () => clearTimeout(screensaverFirst), () => clearInterval(screensaverEvery), stopRemoteNow,
      ]);
    },
  };
});
