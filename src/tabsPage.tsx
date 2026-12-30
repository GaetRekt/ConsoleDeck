// The page « Onglets et raccourcis », full screen, at the controller: the order of the quick access menu's tabs, the ones
// hidden, and the « Raccourcis » tab with its pinned plugins. Each choice is saved at once; the menu shows it the next
// time it opens (tabLayout.ts). Nothing runs while the page is closed.
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Focusable, Navigation } from '@decky/ui';
import { FaArrowDown, FaArrowUp, FaEye, FaEyeSlash } from 'react-icons/fa';
import { CX_SCROLL_TOP, CxButton, CxStatus, CxStyle, cx, cxLegend, cxPage, useCxTopBar, type CxTone } from './ui/console';
import { tr } from './i18n';
import { choiceNav, choiceRowNav } from './choiceNav';
import { CxAccessStyle, accessClass, pageZoom, usePrefs } from './prefs';
import { deckyPlugins, pluginLabel } from './shortcuts';
import { InHub, askHubRubric } from './shown';
import { useConsoleLook } from './look';
import {
  CONSOLEDECK_TAB, DECKYHUB_TAB, DECKY_TAB, GAMEDECK_TAB, MEDIADECK_TAB, SHORTCUTS_TAB, listedTabs, missingFromOrder, moved, toggledHidden, withMissingAtEnd, type SeenTab,
} from './tabLayout';

export const TABS_ROUTE = '/consoledeck/tabs';
export function openTabs() {
  askHubRubric(TABS_ROUTE);
  try { Navigation.CloseSideMenus?.(); Navigation.Navigate(TABS_ROUTE); } catch (e) { console.warn('[ConsoleDeck] tabs page', e); }
}

const NAMES: Record<number, [string, string]> = {
  0: ['Notifications', 'Notifications'], 1: ['Jouer ensemble à distance', 'Remote Play Together'], 2: ['Chat vocal', 'Voice chat'],
  3: ['Amis', 'Friends'], 4: ['Paramètres rapides', 'Quick settings'], 5: ['Performances', 'Performance'], 6: ['Aide', 'Help'],
  7: ['Musique', 'Music'], [DECKY_TAB]: ['Plugins', 'Plugins'], [GAMEDECK_TAB]: ['Catalogue', 'Catalog'], [CONSOLEDECK_TAB]: ['Paramètres de la console', 'Console settings'],
  [MEDIADECK_TAB]: ['Vidéos et directs', 'Videos & live'], [SHORTCUTS_TAB]: ['Raccourcis', 'Shortcuts'], [DECKYHUB_TAB]: ['Magasin de plugins', 'Plugin store'],
};
/** Decky's own settings (loader.json): read and written as Decky's settings page does, applied at once to its list. */
const deckyCall = (...args: any[]) => (globalThis as any).DeckyBackend?.call?.(...args);
async function deckyOrder(): Promise<string[] | null> {
  try { const r = await deckyCall('utilities/settings/get', 'pluginOrder', []); return Array.isArray(r) ? r.map(String) : null; } catch { return null; }
}
async function setDeckyOrder(order: string[]): Promise<boolean> {
  try {
    await deckyCall('utilities/settings/set', 'pluginOrder', order);
    (window as any).DeckyPluginLoader?.deckyState?.setPluginOrder?.(order);
    return true;
  } catch { return false; }
}

const SOMETIMES = [1, 2];   // Steam shows them only during a session of Remote Play Together or a voice chat
/** A tab's name: the one Steam gives (in its language), else ours, else « a plugin's tab ». */
export function tabName(key: number, seen: SeenTab[]): string {
  const title = seen.find((t) => t.key === key)?.title;
  if (title) return title;
  const known = NAMES[key];
  return known ? tr(...known) : tr(`Onglet d’un plugin (${key.toString(16)})`, `A plugin’s tab (${key.toString(16)})`);
}

const TB_CSS = `
.cx-tb-body{max-width:1100px;}
.cx-tb-section{margin-bottom:40px;}
.cx-tb-title{font-weight:800;margin-bottom:10px;}
.cx-tb-hint{color:${cx.dim};margin-bottom:16px;max-width:980px;}
.cx-tb-row{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid ${cx.line};}
.cx-tb-name{flex:1 1 auto;min-width:0;}
.cx-tb-meta{color:${cx.dim};}
.cx-tb-chips{display:flex;flex-wrap:wrap;gap:10px;}
.cx-tb-button{display:inline-flex;align-items:center;gap:8px;padding:9px 18px;border-radius:999px;background:${cx.surface};color:${cx.text};font-weight:700;white-space:nowrap;}
.cx-tb-button[data-on="true"]{background:${cx.surfaceFocus};color:${cx.place};box-shadow:inset 0 0 0 1.5px ${cx.place};}
.cx-tb-button[data-idle="true"]{opacity:.45;}
`;

const scrollNear = (e: any) => e.currentTarget?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
const focusable = (extra: Record<string, any> = {}) => ({
  className: 'cx-item cx-tb-button', focusClassName: 'cx-focus', noFocusRing: true,
  onGamepadFocus: (e: any) => e.currentTarget?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), ...extra,
});

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return <div className="cx-tb-section">
    <div className="cx-tb-title" style={{ fontSize: cxPage(22) }}>{title}</div>
    {hint && <div className="cx-tb-hint" style={{ fontSize: cxPage(16) }}>{hint}</div>}
    {children}
  </div>;
}

export type TabsPageProps = {
  /** ConsoleDeck's own tab is in the menu: it is the one never hidden (else Decky's). */
  ownTab: () => boolean;
  seen: () => SeenTab[];
  registry: () => number[];
  save: (patch: Record<string, any>) => Promise<any>;
};

export function TabsPage({ ownTab, seen: seenNow, registry: registryNow, save }: TabsPageProps) {
  const root = useRef<HTMLDivElement>(null);
  const top = useCxTopBar(root);
  const look = useConsoleLook();   // the console's look on the page's root (look.tsx), with or without a theme
  const set = usePrefs();
  const [seen] = useState(seenNow), [registry] = useState(registryNow), [plugins] = useState(deckyPlugins);
  const [said, setSaid] = useState<{ tone: CxTone; text: string } | null>(null);
  const [deckyList, setDeckyList] = useState<string[] | null>(null);
  useEffect(() => { let over = false; void deckyOrder().then((o) => { if (!over) setDeckyList(o); }); return () => { over = true; }; }, []);
  const loadedNames = [...plugins.map((p) => p.name), 'ConsoleDeck'];
  const missing = deckyList ? missingFromOrder(deckyList, loadedNames) : [];
  const tidy = async () => {
    setSaid(null);
    const next = withMissingAtEnd(deckyList, loadedNames);
    if (await setDeckyOrder(next)) { setDeckyList(next); setSaid({ tone: 'ok', text: tr('Les plugins sont rangés à la fin de la liste de Decky.', 'The plugins were moved to the end of Decky’s list.') }); }
    else setSaid({ tone: 'error', text: tr('Decky n’a pas enregistré l’ordre.', 'Decky didn’t save the order.') });
  };
  const order: number[] = Array.isArray(set.tab_order) ? set.tab_order : [], hidden: number[] = Array.isArray(set.tab_hidden) ? set.tab_hidden : [];
  const pinned: string[] = Array.isArray(set.pinned_plugins) ? set.pinned_plugins : [];
  const guarded = ownTab() ? CONSOLEDECK_TAB : DECKY_TAB;
  const listed = listedTabs(order, seen, registry).filter((k) => k !== SHORTCUTS_TAB || set.shortcuts_tab === true);
  const put = async (patch: Record<string, any>) => {
    setSaid(null);
    try { const r = await save(patch); if (!r?.settings) throw new Error('not saved'); }
    catch { setSaid({ tone: 'error', text: tr('Ce choix n’a pas été enregistré.', 'This choice wasn’t saved.') }); }
  };
  const on = set.tab_layout === true;
  const choice = (active: boolean, label: string, pick: () => void, autoFocus = false) =>
    <Focusable {...focusable()} data-on={active} autoFocus={autoFocus} onActivate={active ? () => {} : pick}
      preferredFocus={active} {...cxLegend({ ok: choiceNav(active, false, { choose: tr('Choisir', 'Choose'), chosen: tr('Choisi', 'Chosen') }).legendOk })}
      style={{ fontSize: cxPage(19) }}>{label}</Focusable>;
  const status = !on ? { tone: 'info' as CxTone, label: tr('Steam garde son ordre : rien n’est changé dans le menu. Les choix ci-dessous sont gardés pour son activation.', 'Steam keeps its own order, so nothing changes in the menu. The choices below are kept for when you turn this on.') }
    : { tone: 'ok' as CxTone, label: tr('Le menu suivra cet ordre la prochaine fois qu’il s’ouvre.', 'The menu will follow this order the next time it opens.') };

  const inHub = useContext(InHub);
  const page = (content: ReactNode) => inHub ? <><style>{TB_CSS}</style><div className="cx-tb-body">{content}</div></> : (
    <Focusable ref={root} className={['cx-scroll', accessClass(set, true)].filter(Boolean).join(' ')} onCancelButton={() => Navigation.NavigateBack()}
      {...cxLegend({ cancel: tr('Retour', 'Back') })}
      style={{ ...look, position: 'fixed', inset: 0, top, zIndex: 10, overflowY: 'auto', scrollPaddingTop: CX_SCROLL_TOP, scrollPaddingBottom: 96, boxSizing: 'border-box', padding: '28px 72px 128px', background: cx.ink, color: cx.text }}>
      <CxStyle /><CxAccessStyle /><style>{TB_CSS}</style>
      <div className="cx-tb-body" style={pageZoom(set)}>
        <div style={{ fontSize: cxPage(30), fontWeight: 800 }}>{tr('Onglets et raccourcis', 'Tabs and shortcuts')}</div>
        {content}
      </div>
    </Focusable>);
  return page(<>
        <div style={{ fontSize: cxPage(19), color: cx.dim, margin: '8px 0 22px' }}>
          {tr('L’ordre des onglets du menu d’accès rapide, ceux qu’on ne voit pas, et un onglet de raccourcis vers les plugins.', 'The order of the Quick Access menu’s tabs, which ones are hidden, and a tab of shortcuts to your plugins.')}</div>
        {said && <div style={{ fontSize: cxPage(19), marginBottom: 22 }}><CxStatus tone={said.tone} label={said.text} /></div>}
        <Focusable flow-children="column">
          <Section title={tr('Onglets du menu', 'Menu tabs')}
            hint={tr('Un onglet masqué n’est jamais supprimé : revenir à l’ordre de Steam le remet à sa place. L’onglet qui ouvre ces réglages (celui des paramètres de la console, ou celui des plugins sans lui) reste toujours visible.', 'A hidden tab is never deleted: going back to Steam’s order puts it back. The tab that opens these settings (the console settings tab, or the plugins tab without it) always stays visible.')}>
            <Focusable flow-children="row" {...choiceRowNav} className="cx-tb-chips" style={{ marginBottom: 18 }}>
              {choice(!on, tr('Ordre de Steam', 'Steam’s order'), () => put({ tab_layout: false }), true)}
              {choice(on, tr('Mon ordre', 'My order'), () => put({ tab_layout: true }))}
            </Focusable>
            <div style={{ fontSize: cxPage(16), marginBottom: 12 }}><CxStatus tone={status.tone} label={status.label} /></div>
            {listed.map((key, i) => {
              const locked = key === guarded || key === CONSOLEDECK_TAB, off = hidden.includes(key) && !locked;
              const meta = locked ? tr('Toujours visible : il ouvre ces réglages.', 'Always visible: it opens these settings.')
                : off ? tr('Masqué', 'Hidden') : SOMETIMES.includes(key) ? tr('Visible quand Steam le montre (pendant une session).', 'Visible when Steam shows it (during a session).') : tr('Visible', 'Visible');
              return <Focusable key={key} flow-children="row" className="cx-tb-row" data-cx-tab={key}>
                <div className="cx-tb-name">
                  <div style={{ fontSize: cxPage(19), fontWeight: 700, opacity: off ? 0.6 : 1 }}>{tabName(key, seen)}</div>
                  <div className="cx-tb-meta" style={{ fontSize: cxPage(16) }}>{meta}</div>
                </div>
                <CxButton size="meta" icon={<FaArrowUp />} disabled={i === 0} onClick={() => put({ tab_order: moved(listed, key, -1) })} legend={{ ok: tr('Monter', 'Move up') }}
                  onGamepadFocus={scrollNear}>{tr('Monter', 'Up')}</CxButton>
                <CxButton size="meta" icon={<FaArrowDown />} disabled={i === listed.length - 1} onClick={() => put({ tab_order: moved(listed, key, 1) })} legend={{ ok: tr('Descendre', 'Move down') }}
                  onGamepadFocus={scrollNear}>{tr('Descendre', 'Down')}</CxButton>
                <CxButton size="meta" icon={off ? <FaEye /> : <FaEyeSlash />} disabled={locked} onClick={() => put({ tab_hidden: toggledHidden(hidden, key, guarded) })}
                  legend={{ ok: off ? tr('Afficher', 'Show') : tr('Masquer', 'Hide') }} onGamepadFocus={scrollNear}>{off ? tr('Afficher', 'Show') : tr('Masquer', 'Hide')}</CxButton>
              </Focusable>;
            })}
            <Focusable flow-children="row" className="cx-tb-chips" style={{ marginTop: 18 }}>
              <CxButton onClick={() => put({ tab_order: [], tab_hidden: [] })} legend={{ ok: tr('Rétablir', 'Reset') }} onGamepadFocus={scrollNear}>
                {tr('Rétablir l’ordre de Steam et tout afficher', 'Back to Steam’s order, everything shown')}</CxButton>
            </Focusable>
          </Section>
          {missing.length > 0 && <Section title={tr('Liste des plugins de Decky', 'Decky’s list of plugins')}
            hint={tr(`${missing.length} plugin${missing.length > 1 ? 's' : ''} n’${missing.length > 1 ? 'ont' : 'a'} pas de place dans l’ordre de Decky : ${missing.length > 1 ? 'ils passent' : 'il passe'} en tête de sa liste. ${missing.join(', ')}.`,
              `${missing.length} plugin${missing.length > 1 ? 's have' : ' has'} no place in Decky’s order: ${missing.length > 1 ? 'they go' : 'it goes'} to the top of its list. ${missing.join(', ')}.`)}>
            <Focusable flow-children="row" className="cx-tb-chips">
              <CxButton onClick={() => void tidy()} legend={{ ok: tr('Ranger', 'Tidy') }} onGamepadFocus={scrollNear}>
                {tr('Les ranger à la fin de la liste', 'Put them at the end of the list')}</CxButton>
            </Focusable>
          </Section>}
          <Section title={tr('Raccourcis vers des plugins', 'Shortcuts to plugins')}
            hint={tr('Un onglet « Raccourcis » liste les plugins épinglés ; un appui ouvre la page du plugin dans Decky, sans passer par sa liste. Un seul onglet pour tous : la page d’un plugin reste celle que Decky dessine (son titre, son retour, ses mises à jour), ce que ne garantirait pas une copie dans un onglet à part.', 'A “Shortcuts” tab lists your pinned plugins; one press opens a plugin’s page in Decky without going through its list. It’s one tab for all of them, so each plugin keeps the page Decky draws (its title, back button and updates).')}>
            <Focusable flow-children="row" {...choiceRowNav} className="cx-tb-chips" style={{ marginBottom: 18 }}>
              {choice(set.shortcuts_tab !== true, tr('Pas d’onglet', 'No tab'), () => put({ shortcuts_tab: false }))}
              {choice(set.shortcuts_tab === true, tr('Onglet « Raccourcis »', '“Shortcuts” tab'), () => put({ shortcuts_tab: true }))}
            </Focusable>
            <div className="cx-tb-hint" style={{ fontSize: cxPage(16) }}>{tr('Plugins épinglés (A épingle ou retire) :', 'Pinned plugins (A pins or unpins):')}</div>
            {plugins.length ? <Focusable flow-children="row" className="cx-tb-chips">
              {plugins.map((p) => { const is = pinned.includes(p.name); return <CxButton key={p.name} on={is} icon={p.icon || undefined}
                onClick={() => put({ pinned_plugins: is ? pinned.filter((n) => n !== p.name) : [...pinned, p.name] })}
                legend={{ ok: is ? tr('Retirer', 'Unpin') : tr('Épingler', 'Pin') }} onGamepadFocus={scrollNear}>{pluginLabel(p.name)}</CxButton>; })}
            </Focusable> : <div style={{ fontSize: cxPage(16) }}><CxStatus tone="info" label={tr('Decky n’a chargé aucun autre plugin.', 'Decky hasn’t loaded any other plugin.')} /></div>}
          </Section>
        </Focusable>
  </>);
}
