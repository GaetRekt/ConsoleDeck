// The Appearance page, full screen. Its first section is the kit's own (ui/console.tsx CxAppearanceSection, the same in
// every console plugin): the palette (Escales by default, one hue per place; Veillée, Craie, Ardoise, Menthe 2026,
// Personnalisée), the hues, the ink, the game's colours, the size of the text, reduced motion, the density — ConsoleDeck's
// sets the console's look (no « scope »), with or without a theme; the copy and the former settings: look.tsx, lookSync.ts.
// Then BC250 Nova's own options (button prompts, Wi-Fi icons), read from CSS Loader once when the page opens and written
// when a choice is made (nova.ts); nothing runs by itself, nothing while it is closed, nothing during a game.
// The notifications' own settings (place, size, style, duration, sounds) are on the page « Notifications »
// (notificationHistory.tsx), with the history: `NotificationLook` here draws them there, with a small screen that shows
// where and how a toast will appear (the choice under the focus, before A); Y sends a real one.
import { useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Focusable, Navigation, QuickAccessTab } from '@decky/ui';
import { FaTv } from 'react-icons/fa';
import { callable } from '@decky/api';
import { ConsoleStroke } from './ui/emblem';
import { CX_ON_MARK, CX_SCROLL_TOP, CxAppearanceSection, CxButton, CxChoiceRow, CxSection, CxStatus, CxStyle, CxSwitchRow, cx, cxLegend, cxMix, cxPage, cxPageWidth, cxPlayLevelSound, cxSpace, useCxTopBar, type CxTone } from './ui/console';
import { colon, tr } from './i18n';
import { CxAccessStyle, accessClass, applyConsoleScale, pageZoom, prefs, reducedMotion, setPrefs, toastIcon, usePrefs } from './prefs';
import { trialToast } from './compactToast';
import { InHub, askHubRubric } from './shown';
import { SteamScaleRows, consolePlugins } from './hubPages';
import { oneAtATime } from './placeWords';
import { useConsoleLook } from './look';
import { LOOK_ID } from './lookSync';
import { CHOICE_ROW, choiceNav, choiceRowNav, showChoiceRow } from './choiceNav';
import { focusOpenedPanel, notePanelFromPage } from './qamFocus';
import { TOAST_SECONDS, compactWanted, toastMs } from './toastPlace';
import {
  AUDIO_LOADER, CONSOLE_OPTIONS, CSS_LOADER, NOTIFICATION_OPTIONS, POSITION, SIZE, SOUND_TOASTS, STYLE, THEME_OPTIONS,
  choicesOf, cssLoader, patchOf, previewOf, readNova, setOption, valueOf, type Choice, type NovaOption, type NovaState,
} from './nova';

export const APPEARANCE_ROUTE = '/consoledeck/appearance';

export function openAppearance() {
  askHubRubric(APPEARANCE_ROUTE);
  try { Navigation.CloseSideMenus?.(); Navigation.Navigate(APPEARANCE_ROUTE); } catch (e) { console.warn('[ConsoleDeck] appearance page', e); }
}

const words = (c: { fr: string; en: string }) => tr(c.fr, c.en);

/**The trial of the place, size and style just chosen, without leaving anything in Steam's tray —
 * an action's sound, and: notifications above the buttons, ConsoleDeck's own compact view (a real one, at its real place);
 * notifications like Steam's, the small screen of the page shows it again (`tried`), as a toast of Steam would be kept in
 * its tray. Asked by the player: heard even over a game. */
let tries = 0;
const triers = new Set<(n: number) => void>();
export function tryNotification(): 'compact' | 'preview' {
  if (compactWanted(prefs())) {
    trialToast({ title: TRY_WORDS()[0], body: TRY_WORDS()[1], icon: toastIcon(FaTv), level: 'action' });
    return 'compact';
  }
  cxPlayLevelSound('action');
  tries += 1;
  for (const f of Array.from(triers)) { try { f(tries); } catch { /* one reader never stops the others */ } }
  return 'preview';
}
/** Whether a box lies outside what the page shows between Steam's top bar and its legend (seen: Y
 * « Essayer » sent the trial to a preview scrolled out of sight). */
export function offScreen(r: { top: number; bottom: number } | null | undefined, top: number, height: number, legend = 120): boolean {
  if (!r) return false;
  return r.bottom <= top + 24 || r.top >= height - legend;
}

/** Y « Essayer » of the page Notifications: the preview brought into view first when it is out of sight, then the trial. */
function tryInView(root: HTMLElement | null, top: number) {
  try {
    const el = root?.querySelector('[data-cx-preview]') as HTMLElement | null;
    const h = el?.ownerDocument?.defaultView?.innerHeight || 0;
    if (el && h && !compactWanted(prefs()) && offScreen(el.getBoundingClientRect(), top, h))
      el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  } catch { /* the trial still plays */ }
  tryNotification();
}

/** How many trials were asked: the small screen draws its toast again on each. */
function useTried(): number {
  const [n, setN] = useState(tries);
  useEffect(() => { triers.add(setN); return () => { triers.delete(setN); }; }, []);
  return n;
}
/** The same words in the preview (the small screen shows the toast Y sends). */
const TRY_WORDS = (): [string, string] => [tr('Notification d’essai', 'Test notification'), tr('Elle apparaît ici, de cette taille et de ce style.', 'It appears here, at this size and in this style.')];

// where ConsoleDeck's own notifications show (setting `toast_place`, compactToast.tsx), beside the theme's places.
// those of MediaDeck, NovaHome and GameDeck too (ui/novaNotify.ts: the console's one queue), and how long.
const saveSettings = callable<[any], any>('save_settings');
export const TOAST_PLACE: NovaOption = { id: 'toast_place', patch: '', fr: 'Notifications des plugins', en: 'Plugins’ notifications', choices: [
  { value: 'theme', fr: 'Comme celles de Steam', en: 'Like Steam’s' },
  { value: 'legend', fr: 'En bas, au-dessus des boutons', en: 'At the bottom, above the buttons' },
] };
export const TOAST_TIME: NovaOption = { id: 'toast_seconds', patch: '', fr: 'Durée de chaque notification', en: 'How long each notification stays', choices:
  TOAST_SECONDS.map((n) => ({ value: String(n), fr: `${n} s`, en: `${n} s` })) };

/** The plugins Decky has loaded, by name (read once, when the page opens). */
function loadedPlugins(): string[] {
  try { return ((window as any).DeckyPluginLoader?.plugins || []).map((p: any) => String(p?.name || '')); } catch { return []; }
}
/** Opens another plugin's panel in Decky's tab of the quick access menu, as Decky's own list does. */
export function openPluginPanel(name: string): boolean {
  const state = (window as any).DeckyPluginLoader?.deckyState;
  if (typeof state?.setActivePlugin !== 'function') return false;
  try { state.setActivePlugin(name); Navigation.OpenQuickAccessMenu(QuickAccessTab.Decky); } catch { return false; }
  notePanelFromPage(name);                             // its first B brings the player back to this page
  focusOpenedPanel();                                  // on its first setting, not on a bare container
  return true;
}

/** The help under « Style » for each of the theme's values (its words in Apparence: nova.ts STYLE). */
export const STYLE_WORDS: Record<string, [string, string]> = {
  Encre: ['Le fond sombre de la console, un fin liseré clair.', 'The console’s dark background, with a thin light edge.'],
  'Verre sans flou': ['La page ou le jeu se devine un peu au travers, sous un liseré plus clair.',
    'The page or the game shows a little through it, under a lighter edge.'],
  Menthe: ['Un liseré de la couleur du focus, celle du lieu.', 'An edge in the color of the focus, the place’s.'],
  Accent: ['Un liseré de la couleur du focus, celle du lieu.', 'An edge in the color of the focus, the place’s.'],
  Sobre: ['Le texte seul, sans logo ni avatar.', 'Text only, no logo or avatar.'],
};

// Our own classes only (the charter's rule): the page's layout, the choices, the small screen.
const AP_CSS = `
.cx-ap-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,40%);gap:56px;align-items:start;max-width:1560px;}
.cx-ap-side{position:sticky;top:0;}
.cx-ap-section{margin-bottom:36px;}
.cx-ap-title{font-weight:800;margin-bottom:14px;}
.cx-ap-label{color:${cx.dim};font-weight:700;margin:18px 0 10px;}
.cx-ap-row{display:flex;flex-wrap:wrap;gap:10px;}
.cx-ap-choice{padding:10px 20px;border-radius:999px;background:${cx.surface};color:${cx.text};font-weight:700;white-space:nowrap;}
.cx-ap-choice[data-on="true"]{background:${cx.surfaceFocus};color:${cx.place};${CX_ON_MARK}:inset 0 0 0 1.5px ${cxMix(cx.place, 55)};box-shadow:var(${CX_ON_MARK});}
.cx-ap-pad{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;max-width:660px;}
.cx-ap-pad + .cx-ap-pad{margin-top:12px;}
.cx-ap-tile{border-radius:${cx.radius};background:${cx.surface};padding:10px;color:${cx.text};}
.cx-ap-tile[data-on="true"]{background:${cx.surfaceFocus};}
.cx-ap-mini{position:relative;aspect-ratio:16/9;border-radius:8px;background:${cxMix(cx.shade, 40)};box-shadow:inset 0 0 0 1px ${cx.line};}
.cx-ap-mini i{position:absolute;width:34%;height:16%;border-radius:999px;background:${cx.dim};}
.cx-ap-tile[data-on="true"] .cx-ap-mini i{background:${cx.place};}
.cx-ap-screen{position:relative;aspect-ratio:16/9;border-radius:${cx.radius};overflow:hidden;box-shadow:inset 0 0 0 1px ${cx.line};background:color-mix(in srgb, ${cx.text} 22%, ${cx.ink});}
.cx-ap-hill{position:absolute;border-radius:50%;background:${cxMix(cx.text, 9)};}
.cx-ap-toast{position:absolute;display:flex;align-items:center;gap:8px;border-radius:20px;white-space:nowrap;}
`;

const focusable = (extra: Record<string, any> = {}) => ({
  className: 'cx-item', focusClassName: 'cx-focus', noFocusRing: true,
  onGamepadFocus: (e: any) => showChoiceRow(e.currentTarget), ...extra,
});

const CHOICE_WORDS = () => ({ choose: tr('Choisir', 'Choose'), chosen: tr('Choisi', 'Chosen') });

/** One choice of a row: A picks it; under the focus, the small screen shows it. The row is entered on the choice in place. */
function ChoiceButton({ option, choice, on, pick, peek, autoFocus }: { option: NovaOption; choice: Choice; on: boolean; pick: () => void; peek: (v: string | null) => void; autoFocus?: boolean }) {
  const nav = choiceNav(on, false, CHOICE_WORDS());
  return <Focusable {...focusable({ className: 'cx-item cx-ap-choice' })} data-on={on} data-cx-choice={`${option.id}:${choice.value}`} autoFocus={autoFocus}
    preferredFocus={nav.preferredFocus} onActivate={() => { if (!on) pick(); }}
    onGamepadFocus={(e: any) => { peek(choice.value); showChoiceRow(e.currentTarget); }}
    onGamepadBlur={() => peek(null)} {...cxLegend({ ok: nav.legendOk })}
    style={{ fontSize: cxPage(19) }}>{words(choice)}</Focusable>;
}

function ChoiceRow({ option, choices, value, pick, peek, autoFocus }: { option: NovaOption; choices: Choice[]; value: string; pick: (v: string) => void; peek: (v: string | null) => void; autoFocus?: boolean }) {
  return <div {...CHOICE_ROW}>
    <div className="cx-ap-label" style={{ fontSize: cxPage(16) }}>{words(option)}</div>
    <Focusable flow-children="row" {...choiceRowNav} className="cx-ap-row">
      {choices.map((c) => <ChoiceButton key={c.value} option={option} choice={c} on={c.value === value} pick={() => pick(c.value)} peek={peek} autoFocus={autoFocus && c.value === value} />)}
    </Focusable>
  </div>;
}

/** The six places, as two rows of three little screens (the controller moves as on the real screen). */
function PositionPad({ choices, value, pick, peek, autoFocus }: { choices: Choice[]; value: string; pick: (v: string) => void; peek: (v: string | null) => void; autoFocus: boolean }) {
  const rows = [choices.filter((c) => c.value.startsWith('Haut')), choices.filter((c) => c.value.startsWith('Bas'))].filter((r) => r.length);
  return <>
    <div className="cx-ap-label" style={{ fontSize: cxPage(16) }}>{words(POSITION)}</div>
    {rows.map((row, i) => <Focusable key={i} flow-children="row" {...choiceRowNav} className="cx-ap-pad">
      {row.map((c) => {
        const p = previewOf(c.value, 'Normale', 'Encre');
        const dot: CSSProperties = { [p.y]: '12%', ...(p.x === 'left' ? { left: '6%' } : p.x === 'right' ? { right: '6%' } : { left: '33%' }) };
        const on = c.value === value;
        const nav = choiceNav(on, false, CHOICE_WORDS());
        return <Focusable key={c.value} {...focusable({ className: 'cx-item cx-ap-tile' })} data-on={on} data-cx-choice={`position:${c.value}`}
          autoFocus={autoFocus && on} preferredFocus={nav.preferredFocus} onActivate={() => { if (!on) pick(c.value); }}
          onGamepadFocus={(e: any) => { peek(c.value); e.currentTarget?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); }}
          onGamepadBlur={() => peek(null)} {...cxLegend({ ok: nav.legendOk })}>
          <div className="cx-ap-mini"><i style={dot} /></div>
          <div style={{ fontSize: cxPage(16), fontWeight: 700, marginTop: 8, textAlign: 'center' }}>{words(c)}</div>
        </Focusable>;
      })}
    </Focusable>)}
  </>;
}

/** The small screen: a game behind, Steam's bar at the top and the legend at the bottom, the toast where it will show. */
function PreviewScreen({ position, size, style, compact }: { position: string; size: string; style: string; compact: boolean }) {
  const p = previewOf(position, size, style);
  const tried = useTried();
  const toast = useRef<HTMLDivElement>(null);
  useEffect(() => {   // a trial: the toast comes in again, its ring in the accent (nothing moves with « Animations réduites »)
    if (!tried || reducedMotion()) return;
    try { toast.current?.animate?.([{ opacity: 0 }, { opacity: 1, outline: `3px solid ${cx.accent}` }, { opacity: 1 }], { duration: 900, easing: 'ease-out' }); } catch { /* shown as it is */ }
  }, [tried]);
  const place: CSSProperties = {
    ...(p.y === 'top' ? { top: p.inset.top } : { bottom: p.inset.bottom }),
    ...(p.x === 'left' ? { left: p.inset.side } : p.x === 'right' ? { right: p.inset.side } : { left: '50%' }),
    transform: `${p.x === 'center' ? 'translateX(-50%) ' : ''}scale(${p.scale})`,
    transformOrigin: `${p.y} ${p.x}`,
  };
  // the theme's bubble: the raised surface; « Translucide », the ink at 82 %, the landscape through it
  const look: CSSProperties = p.look === 'glass' ? { background: cxMix(cx.ink, 82), boxShadow: `inset 0 0 0 1px ${cxMix(cx.text, 22)}` }
    : p.look === 'accent' ? { background: cx.raised, boxShadow: `inset 0 0 0 2px ${cx.accent}` }
      : { background: cx.raised, boxShadow: `inset 0 0 0 1px ${cx.line}` };
  // ConsoleDeck's compact toast, centred just above the legend (its own look: a square icon, two lines)
  if (compact) {
    look.background = cxMix(cx.ink, 97); look.boxShadow = `inset 0 0 0 1px ${cx.line}`;
    Object.assign(place, { top: undefined, left: '50%', right: undefined, bottom: 'calc(5% + 6px)', transform: 'translateX(-50%)', transformOrigin: 'bottom center' });
  }
  return <div className="cx-ap-screen" data-cx-preview={compact ? 'compact-legend' : `${p.x}-${p.y}-${p.scale}-${p.look}`} aria-hidden="true">
    <div className="cx-ap-hill" style={{ left: '-10%', bottom: '-38%', width: '70%', height: '80%' }} />
    <div className="cx-ap-hill" style={{ right: '-14%', bottom: '-46%', width: '80%', height: '90%' }} />
    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '4%', background: cxMix(cx.shade, 35) }} />
    <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: '5%', background: cxMix(cx.shade, 45) }} />
    <div ref={toast} className="cx-ap-toast" data-cx-tried={tried || undefined} style={{ ...place, ...look, padding: p.icon || compact ? '6px 14px 6px 6px' : '7px 14px', ...(compact ? { borderRadius: 8 } : {}) }}>
      {(p.icon || compact) && <div style={{ width: 32, height: 32, borderRadius: 8, background: compact ? cx.ink : 'transparent', color: cx.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto' }}><FaTv /></div>}
      <div style={{ lineHeight: 1.2, maxWidth: 260, whiteSpace: 'normal' }}>
        {/* 16 px at least, as every text of a page; the preview only grows it (scale 1 to 1.5) */}
        <div style={{ fontSize: cxPage(16), fontWeight: 700, color: cx.text }}>{TRY_WORDS()[0]}</div>
        <div style={{ fontSize: cxPage(16), color: cx.dim }}>{TRY_WORDS()[1]}</div>
      </div>
    </div>
  </div>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <div className="cx-ap-section"><div className="cx-ap-title" style={{ fontSize: cxPage(22) }}>{title}</div>{children}</div>;
}

/** A switch of a full-screen page: the setting and what it does; A turns it on or off — the kit's one switch line. */
export function PageToggle({ label, hint, on, flip, autoFocus }: { label: string; hint?: string; on: boolean; flip: (v: boolean) => void; autoFocus?: boolean }) {
  return <CxSwitchRow label={label} description={hint} on={on} onChange={flip} autoFocus={autoFocus} />;
}

/** A page of this file's look: under Steam's top bar, B back; Y sends a test notification on the page that shows its
 * preview (`trial`: « Notifications »), not on « Apparence », where it would only play a sound. */
export function ApShell({ title, hint, children, trial }: { title: string; hint?: string; children: ReactNode; trial?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const top = useCxTopBar(root);
  const set = usePrefs();
  const look = useConsoleLook();
  // inside the hub « Paramètres », its content only (Y still tries a notification on « Notifications »)
  if (useContext(InHub)) return <Focusable ref={root} flow-children="column" onOptionsButton={trial ? () => tryInView(root.current, 0) : undefined}
    {...(trial ? cxLegend({ y: tr('Essayer', 'Try') }) : {})}><style>{AP_CSS}</style>{children}</Focusable>;
  return (
    <Focusable ref={root} className={['cx-scroll', accessClass(set, true)].filter(Boolean).join(' ')} onCancelButton={() => Navigation.NavigateBack()} onOptionsButton={trial ? () => tryInView(root.current, top) : undefined}
      {...cxLegend({ cancel: tr('Retour', 'Back'), ...(trial ? { y: tr('Essayer', 'Try') } : {}) })}
      style={{ ...look, position: 'fixed', inset: 0, top, zIndex: 10, overflowY: 'auto', scrollPaddingTop: CX_SCROLL_TOP, scrollPaddingBottom: 140, boxSizing: 'border-box', padding: '28px 72px 160px', background: cx.ink, color: cx.text }}>
      <CxStyle /><CxAccessStyle /><style>{AP_CSS}</style>
      <div style={pageZoom(set)}>
        <div style={{ fontSize: cxPage(30), fontWeight: 800 }}>{title}</div>
        {/* The console's brand motif under the page's title, as on the pages of SettingsPage */}
        <div style={{ display: 'flex', margin: hint ? '10px 0 0' : '10px 0 20px' }}><ConsoleStroke /></div>
        {hint && <div style={{ fontSize: cxPage(19), color: cx.dim, margin: '8px 0 22px', maxWidth: cxPageWidth('settings') }}>{hint}</div>}
        {children}
      </div>
    </Focusable>
  );
}

/** BC250 Nova's options, read once from CSS Loader; one write at a time, in the order chosen. */
function useNova(still: string) {
  const call = useMemo(() => cssLoader(), []);
  const [nova, setNova] = useState<NovaState | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [peek, setPeek] = useState<{ id: string; value: string } | null>(null);
  const [said, setSaid] = useState<{ tone: CxTone; text: string } | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    void readNova(call).then((s) => {
      if (!alive.current) return;
      setNova(s);
      if (s.kind === 'ready') setValues(Object.fromEntries(THEME_OPTIONS.map((o) => [o.id, valueOf(s.theme, o)])));
    });
    return () => { alive.current = false; };
  }, []);
  const theme = nova?.kind === 'ready' ? nova.theme : undefined;
  const has = (o: NovaOption) => !!patchOf(theme, o);
  const value = (o: NovaOption) => values[o.id] ?? valueOf(theme, o);
  const shown = (o: NovaOption) => (peek?.id === o.id ? peek.value : value(o));
  const peekOf = (o: NovaOption) => (v: string | null) => setPeek((cur) => (v !== null ? { id: o.id, value: v } : cur?.id === o.id ? null : cur));
  // A refused write puts the former value back and says so.
  const pick = (o: NovaOption) => (v: string) => {
    if (nova?.kind !== 'ready' || value(o) === v) return;
    const before = value(o), themes = nova.themes;
    setValues((cur) => ({ ...cur, [o.id]: v })); setSaid(null);
    queue.current = queue.current.then(async () => {
      const error = await setOption(call, themes, o, v);
      if (!alive.current || !error) return;
      setValues((cur) => ({ ...cur, [o.id]: before }));
      setSaid({ tone: 'error', text: `${tr('Le chargeur de thèmes n’a pas enregistré ce choix.', 'The theme loader didn’t save this choice.')} (${error})` });
    });
  };
  // CSS Loader not installed at all (not in Decky's list) is no failure: said as a fact, in the info tone; installed but not
  // answering is one
  const loaderThere = useMemo(() => loadedPlugins().includes(CSS_LOADER), []);
  const state: { tone: CxTone; label: string; detail?: string } | null = !nova ? { tone: 'busy', label: tr('Lecture des réglages du thème…', 'Reading the theme’s settings…') }
    : nova.kind === 'no-loader' ? (loaderThere
      ? { tone: 'warn', label: tr('Le chargeur de thèmes ne répond pas : les réglages du thème ne sont pas disponibles.', 'The theme loader isn’t responding, so the theme’s settings aren’t available.'), detail: still }
      : { tone: 'info', label: tr('Les réglages propres au thème Nova apparaissent ici quand le thème est installé.', 'The Nova theme’s own settings appear here once the theme is installed.'), detail: still })
      : nova.kind === 'no-theme' ? { tone: 'info', label: tr('Le thème BC250 Nova n’est pas installé : ses réglages n’apparaissent pas ici.', 'The BC250 Nova theme isn’t installed, so its settings aren’t shown here.'), detail: still }
        : !nova.theme.enabled ? { tone: 'warn', label: tr('Le thème Nova est éteint dans le chargeur de thèmes.', 'The Nova theme is off in the theme loader.'), detail: tr('Les choix sont gardés et s’appliqueront quand il sera rallumé.', 'Your choices are kept and will apply once it’s turned back on.') }
          : null;
  return { nova, theme, has, value, shown, peek, peekOf, pick, said, setSaid, state };
}

function States({ state, said, extra }: { state: { tone: CxTone; label: string; detail?: string } | null; said: { tone: CxTone; text: string } | null; extra?: { tone: CxTone; label: string } | null }) {
  if (!state && !said && !extra) return null;
  return <div style={{ fontSize: cxPage(19), marginBottom: 22, maxWidth: cxPageWidth('settings'), display: 'grid', gap: 10 }}>
    {state && <CxStatus tone={state.tone} label={state.label} detail={state.detail} />}
    {extra && <CxStatus tone={extra.tone} label={extra.label} />}
    {said && <CxStatus tone={said.tone} label={said.text} />}
  </div>;
}

const saveSettings_ = (patch: any, setSaid: (s: { tone: CxTone; text: string } | null) => void, undo: () => void) =>
  void saveSettings(patch).then((r) => { if (r?.settings) { setPrefs(r.settings); applyConsoleScale(r.settings); } })
    .catch((e) => { undo(); setSaid({ tone: 'error', text: `${tr('Ce choix n’a pas été enregistré.', 'This choice wasn’t saved.')} (${String((e as any)?.message || e)})` }); });

/** The notifications' look and sounds, with the small screen beside them: drawn in the page « Notifications ». */
export function NotificationLook({ autoFocus }: { autoFocus?: boolean }) {
  const n = useNova(tr('La notification d’essai et les sons restent.', 'The test notification and the sounds are still available.'));
  const [plugins] = useState(loadedPlugins);
  const set = usePrefs();
  const [toastLocal, setToastLocal] = useState<string | null>(null);
  const toastPlace = toastLocal ?? (set.toast_place === 'legend' ? 'legend' : 'theme');
  const toastShown = n.peek?.id === TOAST_PLACE.id ? n.peek.value : toastPlace;
  const pickToast = (v: string) => { if (v === toastPlace) return; setToastLocal(v); n.setSaid(null); saveSettings_({ toast_place: v }, n.setSaid, () => setToastLocal(null)); };
  const [timeLocal, setTimeLocal] = useState<string | null>(null);
  const toastTime = timeLocal ?? String(toastMs(set) / 1000);
  const pickTime = (v: string) => { if (v === toastTime) return; setTimeLocal(v); n.setSaid(null); saveSettings_({ toast_seconds: Number(v) }, n.setSaid, () => setTimeLocal(null)); };
  const notifications = NOTIFICATION_OPTIONS.filter(n.has);
  const older = n.nova?.kind === 'ready' && n.nova.theme.enabled && !notifications.length
    ? { tone: 'info' as CxTone, label: tr(`Cette version de BC250 Nova (${n.nova.theme.version || '?'}) n’a pas encore les réglages des notifications : la 2.3 les apporte.`, `This version of BC250 Nova (${n.nova.theme.version || '?'}) doesn’t have the notification settings yet; they arrive in 2.3.`) } : null;
  const sounds = [SOUND_TOASTS, AUDIO_LOADER].filter((n) => plugins.includes(n));
  const styleWords = STYLE_WORDS[n.shown(STYLE)];
  return <>
    <States state={n.state} said={n.said} extra={older} />
    <div className="cx-ap-body">
      <Focusable flow-children="column">
        <Section title={tr('Place et style', 'Place and style')}>
          {notifications.includes(POSITION) && <PositionPad choices={choicesOf(n.theme, POSITION)} value={n.value(POSITION)} pick={n.pick(POSITION)} peek={n.peekOf(POSITION)} autoFocus={!!autoFocus} />}
          {notifications.includes(SIZE) && <ChoiceRow option={SIZE} choices={choicesOf(n.theme, SIZE)} value={n.value(SIZE)} pick={n.pick(SIZE)} peek={n.peekOf(SIZE)} />}
          {notifications.includes(STYLE) && <>
            <ChoiceRow option={STYLE} choices={choicesOf(n.theme, STYLE)} value={n.value(STYLE)} pick={n.pick(STYLE)} peek={n.peekOf(STYLE)} />
            {styleWords && <div style={{ fontSize: cxPage(16), color: cx.dim, marginTop: 10 }}>{tr(...styleWords)}</div>}
          </>}
          <ChoiceRow option={TOAST_PLACE} choices={TOAST_PLACE.choices} value={toastPlace} pick={pickToast} peek={n.peekOf(TOAST_PLACE)} />
          <div style={{ fontSize: cxPage(16), color: cx.dim, marginTop: 10, maxWidth: 760 }}>{toastShown === 'legend'
            ? tr('Les messages simples s’affichent en bas, au-dessus des boutons. Ceux qui proposent une action s’ouvrent comme ceux de Steam.', 'Simple messages appear at the bottom, above the button prompts. Those with an action open like Steam’s.')
            : tr('À la place, à la taille et dans le style choisis ci-dessus, comme celles de Steam.', 'In the position, size and style chosen above, like Steam’s.')}</div>
          <ChoiceRow option={TOAST_TIME} choices={TOAST_TIME.choices} value={toastTime} pick={pickTime} peek={() => undefined} />
          <div style={{ fontSize: cxPage(16), color: cx.dim, marginTop: 10, maxWidth: 760 }}>
            {oneAtATime(consolePlugins().map((p) => p.name), tr)}</div>
          <div style={{ marginTop: 24 }}>
            <CxButton kind="main" autoFocus={!!autoFocus && !notifications.includes(POSITION)} onClick={tryNotification} legend={{ ok: tr('Envoyer', 'Send') }}
              onGamepadFocus={(e: any) => showChoiceRow(e.currentTarget)}>{tr('Essayer', 'Try')}</CxButton>
            <div style={{ fontSize: cxPage(16), color: cx.dim, marginTop: 10 }}>
              {toastShown === 'legend'
                ? tr('Montre une notification en bas, au-dessus des boutons, avec son son. Rien n’est gardé dans les notifications de Steam.',
                  'Shows a notification at the bottom, above the button prompts, with its sound. Nothing is added to Steam’s notifications.')
                : tr('Fait entendre son son et la remontre dans l’aperçu, à la place et dans le style choisis. Rien n’est envoyé aux notifications de Steam.',
                  'Plays its sound and shows it in the preview, in the chosen position and style. Nothing is sent to Steam’s notifications.')}</div>
          </div>
        </Section>
        <Section title={tr('Sons des notifications', 'Notification sounds')}>
          <div style={{ fontSize: cxPage(16), color: cx.dim, marginBottom: 14, maxWidth: 760 }}>
            {tr('Silence pour une information, un son court pour une action ou une erreur, une sonnerie pour un appel. Les sons eux-mêmes se choisissent dans la page Son.',
              'No sound for information, a short sound when something needs you or fails, a ringtone for a call. The sounds themselves are chosen on the Audio page.')}</div>
          <Focusable flow-children="row" className="cx-ap-row">
            <CxButton onClick={() => { try { Navigation.Navigate('/consoledeck/sound'); } catch { /* stays */ } }} legend={{ ok: tr('Ouvrir', 'Open') }}
              onGamepadFocus={(e: any) => showChoiceRow(e.currentTarget)}>{tr('Page Son', 'Audio page')}</CxButton>
            {sounds.map((n) => <CxButton key={n} onClick={() => openPluginPanel(n)} legend={{ ok: tr('Ouvrir', 'Open') }} onGamepadFocus={(e: any) => showChoiceRow(e.currentTarget)}>
              {n === SOUND_TOASTS ? tr('Sons par notification', 'Sounds per notification') : tr('Sons de l’interface', 'Interface sounds')}</CxButton>)}
          </Focusable>
        </Section>
      </Focusable>
      <div className="cx-ap-side">
        {(notifications.length > 0 || toastShown === 'legend') && <>
          <PreviewScreen position={n.shown(POSITION)} size={n.shown(SIZE)} style={n.shown(STYLE)} compact={toastShown === 'legend'} />
          <div style={{ fontSize: cxPage(16), color: cx.dim, marginTop: 12 }}>
            {toastShown === 'legend' ? `${words(TOAST_PLACE)}${colon}${words(TOAST_PLACE.choices[1]).toLowerCase()}`
              : [POSITION, SIZE, STYLE].map((o) => words(o.choices.find((c) => c.value === n.shown(o)) || o.choices[0])).join(' · ')}</div>
          <div style={{ fontSize: cxPage(16), color: cx.dim, marginTop: 6 }}>
            {tr('L’aperçu suit le choix sous le focus.', 'The preview shows the highlighted choice.')}</div>
        </>}
      </div>
    </div>
  </>;
}

/** « Apparence » of the console: the kit's section (the palette and the readability, ConsoleDeck's sets the console's
 * look; with or without BC250 Nova, with or without CSS Loader), then the theme's own options when it is there, then
 * Steam's own scale. */
export function AppearancePage() {
  const n = useNova(tr('Les couleurs, la taille du texte et les animations restent réglables ci-dessus.', 'Colors, text size and motion can still be set above.'));
  const consoleOptions = CONSOLE_OPTIONS.filter(n.has);
  return <ApShell title={tr('Apparence', 'Appearance')} hint={tr('Couleurs, lisibilité et pictogrammes.', 'Colors, readability and button prompts.')}>
    <Focusable flow-children="column" style={{ maxWidth: cxPageWidth('settings') }}>
      <CxAppearanceSection plugin={LOOK_ID} place="system" console title={tr('Couleurs et lisibilité', 'Colors and readability')} />
      <CxSection title={tr('Thème de la console', 'Console theme')} style={{ marginTop: cxSpace('l') }}>
        <States state={n.state} said={n.said} />
        {consoleOptions.map((o) => <CxChoiceRow key={o.id} label={words(o)} value={n.value(o)} onChange={n.pick(o)}
          options={choicesOf(n.theme, o).map((c) => [c.value, words(c)] as const)} />)}
      </CxSection>
      <SteamScaleRows />
    </Focusable>
  </ApShell>;
}
