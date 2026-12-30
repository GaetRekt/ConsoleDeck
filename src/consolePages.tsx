/* On these pages the sections draw the charter's rows (ui/dual.tsx), not
 * Decky's components — titles in sentence case at 22 px, descriptions at 16 px at least.
 * The console's own settings as full-screen pages of the grid « Paramètres de la console »
 * (settingsHub.tsx): « Alimentation et repos », « Connexions » and « Mises à jour ». Each page draws the panel's own sections (Decky's rows), read while the page is shown
 * (shown.ts), saved at once as in the panel. */
import { useContext, type ReactNode } from 'react';
import { Focusable, Navigation } from '@decky/ui';
import { PanelSection } from './ui/dual';
import { tr } from './i18n';
import { NetSection } from './cards';
import { RestSection } from './rest';
import { RemoteSection } from './remote';
import { VpnSection } from './vpn';
import { InHub, OnPage, askHubRubric } from './shown';
import { MaintenanceBody, StatusWaiting, TechDetails, WakeSection, useConsoleStatus, type ConsoleStatus } from './maintenancePanel';
import { UpdatesOfOthers, UpdatesSection } from './ui/updates';
import { cxPageWidth } from './ui/console';
import { SettingsPage } from './ui/settingsPage';
import { DiskUpkeepSection, SystemUpkeepSection } from './systemUpkeep';
import { MoonlightSection } from './moonlight';
import { NetworkRows, PowerSteamRows, SteamLinks, SteamUpdateRows } from './hubPages';

export const POWER_ROUTE = '/consoledeck/power';
export const CONNECTIONS_ROUTE = '/consoledeck/connections';
export const UPDATES_ROUTE = '/consoledeck/updates';

const go = (path: string) => () => { askHubRubric(path); try { Navigation.CloseSideMenus?.(); Navigation.Navigate(path); } catch { /* the current view stays */ } };
export const openUpdates = go(UPDATES_ROUTE);

function Page({ title, apply, children }: { title: string; apply: (settings: any) => void; children: (c: ConsoleStatus) => ReactNode }) {
  return <OnPage.Provider value={true}><PageBody title={title} apply={apply}>{children}</PageBody></OnPage.Provider>;
}

function PageBody({ title, apply, children }: { title: string; apply: (settings: any) => void; children: (c: ConsoleStatus) => ReactNode }) {
  const c = useConsoleStatus(apply);
  // inside the hub, the state read late (> 2.5 s) drew the box again and its autoFocus took the
  // focus from the rail under the player's B; there, A enters the first row (cxFocusInto) and nothing takes the focus alone
  const inHub = useContext(InHub);
  return <SettingsPage title={title}>
    {/* drawn again once the state is read, so that its first row takes the focus (the waiting line has none) — on its own page */}
    <Focusable key={c.s ? 'ready' : 'waiting'} flow-children="column" autoFocus={!inHub} style={{ maxWidth: cxPageWidth('settings') }}>
      {c.s ? children(c) : <PanelSection><StatusWaiting c={c} /></PanelSection>}
    </Focusable>
  </SettingsPage>;
}

/** « Alimentation » (« Alimentation et repos »): the rest (black screen, the game frozen, switching off after N hours) and « Empêcher la
 * mise en veille ». */
export function PowerPage({ apply }: { apply: (settings: any) => void }) {
  return <Page title={tr('Alimentation', 'Power')} apply={apply}>
    {(c) => <>
      <RestSection set={c.s.settings || {}} change={c.change} />
      {/* Steam's screen saver delay and system sleep, beside the rest */}
      <PowerSteamRows />
      <SteamLinks links={[{ route: '/settings/power', label: tr('Réglages de consommation de Steam', 'Steam’s power settings'), hint: tr('Délais d’inactivité de Steam.', 'Steam’s idle delays.') }]} />
    </>}
  </Page>;
}

/** « Connexions »: the connection test, the VPN, waking by the network, the phone's remote (with « Réseau local
 * seulement ») and Steam's own Internet page. */
export function ConnectionsPage({ apply }: { apply: (settings: any) => void }) {
  return <Page title={tr('Connexions', 'Connections')} apply={apply}>
    {(c) => <>
      <NetworkRows />
      <NetSection />
      <VpnSection />
      <WakeSection c={c} />
      <RemoteSection set={c.s.settings || {}} change={c.change} />
      <MoonlightSection set={c.s.settings || {}} change={c.change} />
      <SteamLinks links={[{ route: '/settings/internet', label: tr('Réglages Internet de Steam', 'Steam’s Internet settings'), hint: tr('Wi-Fi, réseaux connus, adresse, mode hors ligne.', 'Wi-Fi, known networks, address, offline mode.') }]} />
    </>}
  </Page>;
}

/** « Mises à jour »: the system's and the applications', its boot and snapshots (systemUpkeep.tsx), then
 * ConsoleDeck's own (ui/updates.tsx), then the details. */
export function UpdatesConsolePage({ apply }: { apply: (settings: any) => void }) {
  return <Page title={tr('Mises à jour', 'Updates')} apply={apply}>
    {(c) => <>
      <MaintenanceBody c={c} updatesTitle={tr('Paramètres de la console', 'Console settings')} />
      <DiskUpkeepSection set={c.s.settings || {}} change={c.change} />
      <SystemUpkeepSection set={c.s.settings || {}} change={c.change} />
      {/* Each block named by its place (ui/updates.tsx: the plugins' `label`), the product only in « À propos » */}
      <div style={{ marginTop: 24 }}><UpdatesSection title={tr('Paramètres de la console', 'Console settings')} /></div>
      <UpdatesOfOthers except="ConsoleDeck" />
      {/*Steam's own update (a check only: applying it restarts Steam, in Steam's page) */}
      <SteamUpdateRows />
      <PanelSection><TechDetails c={c} /></PanelSection>
      <SteamLinks links={[{ route: '/settings/system', label: tr('Réglages système de Steam', 'Steam’s system settings'), hint: tr('Appliquer une mise à jour de Steam, canal bêta.', 'Applying a Steam update, beta channel.') }]} />
    </>}
  </Page>;
}
