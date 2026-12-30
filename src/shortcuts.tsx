/* « Raccourcis »: one tab of the quick access menu that lists the Decky plugins the player pinned (ROMDeck, DeckLink,
 * SplitDeck…); A opens the plugin's own page in Decky's tab, as Decky's list does, one step instead of three.
 *
 * Why one tab and not one per plugin: Decky's tabs hook can add tabs, but a plugin's page is Decky's to draw — its title,
 * its back button, its error boundary, its single instance (a plugin that polls while its page is shown would do it
 * twice), and its new version after an update. Drawing it in a tab of ours would copy all that and break with the
 * first plugin that counts on it. Opening the page Decky draws keeps every plugin as its author made it. */
import { ButtonItem, PanelSection, PanelSectionRow } from '@decky/ui';
import { CxEmpty } from './ui/console';
import { tr } from './i18n';
import { openPluginPanel } from './appearance';
import { CxAccessStyle, accessClass, usePrefs } from './prefs';

export type DeckyPlugin = { name: string; icon: any };
/**A plugin's name in the player's words where its own says nothing (« Mixer »). */
const LABELS: Record<string, [string, string]> = {
  Mixer: ['Volume par application', 'Volume per application'],
  // the console's plugins and the known tools by their place or their nature, never their name
  NovaHome: ['Accueil', 'Home'], GameDeck: ['Catalogue', 'Catalog'], MediaDeck: ['Vidéos et directs', 'Videos & live'],
  ROMDeck: ['Consoles', 'Consoles'], DeckLink: ['Salons', 'Rooms'], SplitDeck: ['Jeu à plusieurs', 'Play together'],
  SkullKey: ['Boutiques', 'Stores'], 'KytyPS5-Native': ['Jeux natifs', 'Native games'], 'Free Loader': ['Jeux gratuits', 'Free games'],
  'Audio Loader': ['Sons de l’interface', 'Interface sounds'], 'CSS Loader': ['Thèmes', 'Themes'], 'Decky Sound Toasts': ['Sons des notifications', 'Notification sounds'],
  TabMaster: ['Onglets de la bibliothèque', 'Library tabs'], DeckyHub: ['Magasin de plugins', 'Plugin store'], 'Decky Toolkit': ['Outils', 'Tools'],
  'Audio Output Switcher': ['Sortie audio', 'Audio output'],
};
export const pluginLabel = (name: string) => (LABELS[name] ? tr(...LABELS[name]) : name);
/** The plugins Decky has loaded, by name and icon, ConsoleDeck aside (its own tab is there already). */
export function deckyPlugins(): DeckyPlugin[] {
  try {
    return ((window as any).DeckyPluginLoader?.plugins || [])
      .map((p: any) => ({ name: String(p?.name || ''), icon: p?.icon ?? null }))
      .filter((p: DeckyPlugin) => p.name && p.name !== 'ConsoleDeck');
  } catch { return []; }
}

export function ShortcutsPanel({ openSettings }: { openSettings: () => void }) {
  const set = usePrefs();
  const loaded = deckyPlugins();
  const pinned: string[] = Array.isArray(set.pinned_plugins) ? set.pinned_plugins : [];
  const shown = pinned.map((name) => loaded.find((p) => p.name === name) || { name, icon: null, missing: true } as DeckyPlugin & { missing?: boolean });
  return <div className={accessClass(set)}><CxAccessStyle />
    <PanelSection>
      {!shown.length && <CxEmpty title={tr('Aucun plugin épinglé', 'No plugin pinned')}
        hint={tr('Épingler ici les plugins ouverts souvent : un appui suffit ensuite.', 'Pin the plugins you open often here: one press then opens them.')}
        action={{ label: tr('Choisir les plugins', 'Choose the plugins'), onClick: openSettings }} />}
      {shown.map((p: any) => <PanelSectionRow key={p.name}>
        <ButtonItem layout="below" disabled={!!p.missing} description={p.missing ? tr('Ce plugin n’est pas chargé par Decky.', 'Decky has not loaded this plugin.') : undefined}
          onClick={() => openPluginPanel(p.name)}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '.6em' }}>{p.icon && <span aria-hidden="true" style={{ display: 'inline-flex' }}>{p.icon}</span>}{pluginLabel(p.name)}</span>
        </ButtonItem>
      </PanelSectionRow>)}
      {shown.length > 0 && <PanelSectionRow><ButtonItem layout="below" onClick={openSettings}>{tr('Changer les raccourcis', 'Change the shortcuts')}</ButtonItem></PanelSectionRow>}
    </PanelSection>
  </div>;
}
