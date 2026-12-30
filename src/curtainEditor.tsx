/*Where the launch curtain puts the game's picture and logo, entirely with the controller. A large preview with
 * the game's own pictures; « Réglage pour » (every game, or one of the last games played: a placement of its own,
 * optional, and whether it gets a curtain at all); « Que modifier ? Fond | Logo »; Haut, Bas, Gauche, Droite, Plus petit,
 * Plus grand, Réinitialiser; the shade. Each change is saved a moment after the last press. Y shows the real curtain. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ButtonItem, DropdownItem, Focusable, Navigation, PanelSection, PanelSectionRow, ToggleField } from '@decky/ui';
import { CX_SCROLL_TOP, CxButton, CxStyle, CxSwitchRow, cx, cxFmt, cxFont, cxLegend, cxMix, cxPage, useCxTopBar , cxPageWidth } from './ui/console';
import { tr } from './i18n';
import { choiceNav, choiceRowNav } from './choiceNav';
import { CxAccessStyle, accessClass, usePrefs } from './prefs';
import {
  SHADES, cleanPlace, dropPatch, hasOwn, heroTransform, logoBox, nudge, placeFor, reset, resize, same,
  savePatch, skipPatch, skipped, withShade, type Direction, type Place, type Target,
} from './curtainPlace';
import { closeCurtain, lastClosed, pictures, previewCurtain, useCurtainShown } from './curtain';
import { useConsoleLook } from './look';

export const CURTAIN_ROUTE = '/consoledeck/curtain';
export function openCurtainEditor() {
  try { Navigation.CloseSideMenus?.(); Navigation.Navigate(CURTAIN_ROUTE); } catch (e) { console.warn('[ConsoleDeck] curtain page', e); }
}

const SAVE_MS = 350;
const SHORTCUT = 1073741824;
declare const collectionStore: any;
type Game = { appid: number; name: string };

/** The last games played (Steam's own « recent » list), for a placement of their own. */
function recentGames(limit = 6): Game[] {
  try {
    return [...(collectionStore?.recentAppsCollection?.visibleApps ?? [])]
      .filter((a: any) => [1, 2, SHORTCUT].includes(Number(a?.app_type)) && Number(a?.appid) > 0)
      .slice(0, limit).map((a: any) => ({ appid: Number(a.appid), name: String(a.display_name || a.appid) }));
  } catch { return []; }
}

// Our own classes only (the charter's rule), in its tokens.
const CU_CSS = `
.cx-cu-body{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(320px,1fr);gap:48px;align-items:start;max-width:1680px;}
.cx-cu-side{position:sticky;top:0;}
.cx-cu-screen{position:relative;aspect-ratio:16/9;border-radius:${cx.radius};overflow:hidden;background:${cx.shade};box-shadow:inset 0 0 0 1px ${cx.line};}
.cx-cu-screen[data-target="hero"]::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 2px ${cxMix(cx.accent, 70)};pointer-events:none;}
.cx-cu-hero{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;}
.cx-cu-shade{position:absolute;inset:0;background:${cx.shade};}
.cx-cu-logo{position:absolute;display:flex;align-items:center;justify-content:center;transform:translate(-50%,-50%);border-radius:${cx.radius};}
.cx-cu-logo[data-on="true"]{box-shadow:0 0 0 2px ${cxMix(cx.accent, 70)};}
.cx-cu-logo img{max-width:100%;max-height:100%;object-fit:contain;}
.cx-cu-title{font-weight:600;line-height:1.1;text-align:center;color:${cx.text};}
.cx-cu-status{position:absolute;left:5%;bottom:6.4%;display:flex;align-items:center;gap:10px;color:${cx.text};}
.cx-cu-track{position:relative;width:64px;height:2px;background:${cx.line};overflow:hidden;}
.cx-cu-track i{position:absolute;top:0;bottom:0;left:0;width:32%;background:${cx.place};}
.cx-cu-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:${cx.dim};}
.cx-cu-section{margin-bottom:28px;}
.cx-cu-label{color:${cx.dim};font-weight:500;margin:0 0 10px;}
.cx-cu-row{display:flex;flex-wrap:wrap;gap:8px;}
.cx-cu-chip{padding:10px 18px;border-radius:999px;background:${cx.surface};color:${cx.text};font-weight:500;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;}
.cx-cu-chip[data-on="true"]{background:${cx.surfaceFocus};color:${cx.place};box-shadow:inset 0 0 0 1.5px ${cxMix(cx.place, 55)};}
.cx-cu-chip i{display:inline-block;width:.45em;height:.45em;border-radius:50%;background:currentColor;margin-left:.5em;vertical-align:.15em;}
.cx-cu-meta{color:${cx.dim};font-variant-numeric:tabular-nums;margin-top:12px;}
`;

const focusable = (extra: Record<string, any> = {}) => ({
  className: 'cx-item', focusClassName: 'cx-focus', noFocusRing: true,
  onGamepadFocus: (e: any) => e.currentTarget?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), ...extra,
});

/** A picture tried address after address; `fallback` when none loads. */
function ChainImg({ srcs, className, style, fallback = null }: { srcs: string[]; className?: string; style?: any; fallback?: ReactNode }) {
  const [i, setI] = useState(0);
  const key = srcs.join('|');
  useEffect(() => setI(0), [key]);
  if (i >= srcs.length) return <>{fallback}</>;
  return <img key={srcs[i]} src={srcs[i]} alt="" className={className} style={style} onError={() => setI((n) => n + 1)} />;
}

/** The curtain as it will show, smaller: the same formulas as its page (curtainPlace.ts). */
function Preview({ appid, place, target }: { appid: number; place: Place; target: Target }) {
  const pic = useMemo(() => (appid ? pictures(appid) : { title: '', hero: [], logo: [] }), [appid]);
  const title = <div className="cx-cu-title" style={{ fontSize: cxPage(30) }}>{pic.title || tr('Logo du jeu', 'Game logo')}</div>;
  return <div className="cx-cu-screen" data-target={target} data-cx-curtain-preview={`${place.hero.x},${place.hero.y},${place.hero.size}|${place.logo.x},${place.logo.y},${place.logo.size}|${place.shade}`} aria-hidden="true">
    {appid ? <ChainImg srcs={pic.hero} className="cx-cu-hero" style={{ transform: heroTransform(place.hero) }} />
      : <div className="cx-cu-empty" style={{ fontSize: cxFont('meta') }}>{tr('Aucun jeu récent : le fond reste noir.', 'No recent game: the background stays black.')}</div>}
    <div className="cx-cu-shade" style={{ opacity: place.shade / 100 }} />
    <div className="cx-cu-logo" data-on={target === 'logo'} style={logoBox(place.logo)}>
      <ChainImg srcs={pic.logo} fallback={title} />
    </div>
    <div className="cx-cu-status" style={{ fontSize: cxFont('meta') }}><span className="cx-cu-track"><i /></span>{tr('Lancement…', 'Launching…')}</div>
  </div>;
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return <div className="cx-cu-section"><div className="cx-cu-label" style={{ fontSize: cxFont('meta') }}>{label}</div>{children}</div>;
}

function Chip({ on, label, pick, autoFocus, dot }: { on: boolean; label: string; pick: () => void; autoFocus?: boolean; dot?: boolean }) {
  const nav = choiceNav(on, false, { choose: tr('Choisir', 'Choose'), chosen: tr('Choisi', 'Chosen') });
  return <Focusable {...focusable({ className: 'cx-item cx-cu-chip' })} data-on={on} autoFocus={autoFocus} preferredFocus={nav.preferredFocus}
    onActivate={() => { if (!on) pick(); }} {...cxLegend({ ok: nav.legendOk })} style={{ fontSize: cxFont('body') }}>{label}{dot && <i aria-label={tr('réglage propre', 'own setting')} />}</Focusable>;
}

function Button({ label, act, off, accent, ok }: { label: string; act: () => void; off?: boolean; accent?: boolean; ok?: string }) {
  const { onGamepadFocus } = focusable();
  return <CxButton kind={accent ? 'main' : 'plain'} disabled={off} onClick={act} legend={{ ok: ok ?? label }} onGamepadFocus={onGamepadFocus} style={{ minWidth: 120 }}>{label}</CxButton>;
}

export function CurtainEditor({ save }: { save: (patch: any) => Promise<any> }) {
  const root = useRef<HTMLDivElement>(null);
  const top = useCxTopBar(root);
  const look = useConsoleLook();   // the console's look on the page's root (look.tsx), with or without a theme
  const set = usePrefs();
  const [games] = useState(recentGames);
  const [appid, setAppid] = useState(0);                       // 0: every game
  const [target, setTarget] = useState<Target>('logo');
  const [place, setPlace] = useState<Place>(() => placeFor(set));
  const [own, setOwn] = useState(false);
  const pending = useRef<{ timer: any; patch: () => any } | null>(null);
  const showing = useCurtainShown();
  const enabled = set.curtain_enabled === true;

  const flush = () => {
    const p = pending.current; pending.current = null;
    if (p) { clearTimeout(p.timer); void save(p.patch()).catch(() => undefined); }
  };
  useEffect(() => flush, []);
  const later = (patch: () => any) => {
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { patch, timer: setTimeout(flush, SAVE_MS) };
  };

  const choose = (id: number) => {
    if (id === appid) return;
    flush();
    setAppid(id); setPlace(placeFor(set, id || undefined)); setOwn(hasOwn(set, id || undefined));
  };
  const edit = (next: Place) => {
    if (same(next, place)) return;
    setPlace(next);
    if (appid) setOwn(true);
    const id = appid || undefined;
    later(() => savePatch(set, next, id));
  };
  const back = () => {
    if (showing) { closeCurtain(); return; }
    if (Date.now() - lastClosed() < 700) return;        // the B that closed a preview is not also « back »
    Navigation.NavigateBack();
  };
  const shownId = appid || games[0]?.appid || 0;
  const tryIt = () => { if (shownId) { flush(); previewCurtain(shownId, place); } };
  const common = () => { flush(); void save(dropPatch(set, appid)).catch(() => undefined); setPlace(cleanPlace(set.curtain_place)); setOwn(false); };
  const off = (n: Place) => same(n, place);
  const move = (d: Direction) => nudge(place, target, d);
  const game = games.find((g) => g.appid === appid);
  const words: Record<Direction, string> = { up: tr('Haut', 'Up'), down: tr('Bas', 'Down'), left: tr('Gauche', 'Left'), right: tr('Droite', 'Right') };

  return (
    <Focusable ref={root} className={['cx-scroll', accessClass(undefined, true)].filter(Boolean).join(' ')} onCancelButton={back} onOptionsButton={tryIt}
      {...cxLegend({ cancel: showing ? tr('Fermer l’aperçu', 'Close the preview') : tr('Retour', 'Back'), y: tr('Essayer', 'Try') })}
      style={{ ...look, position: 'fixed', inset: 0, top, zIndex: 10, overflowY: 'auto', scrollPaddingTop: CX_SCROLL_TOP, scrollPaddingBottom: 96, boxSizing: 'border-box', padding: '28px 72px 128px', background: cx.ink, color: cx.text }}>
      <CxStyle /><CxAccessStyle /><style>{CU_CSS}</style>
      <div style={{}}>
        <div style={{ fontSize: cxFont('h1'), fontWeight: 600 }}>{tr('Rideau de lancement', 'Launch curtain')}</div>
        <div style={{ fontSize: cxFont('body'), color: cx.dim, margin: '8px 0 24px', maxWidth: cxPageWidth('settings') }}>
          {tr('L’illustration et le logo du jeu, en plein écran, le temps que le jeu s’ouvre.', 'The game’s picture and logo, full screen, while the game opens.')}</div>
        {/* the curtain turned on or off here, first: a curtain that is off is set up on the same page that turns it on */}
        <div style={{ marginBottom: 24, maxWidth: cxPageWidth('settings') }}>
          <CxSwitchRow label={tr('Rideau au lancement des jeux', 'Curtain when a game starts')} on={enabled} autoFocus={!enabled}
            description={enabled ? undefined : tr('Désactivé : les réglages ci-dessous servent dès qu’il est activé.', 'Off: the settings below are used once it is on.')}
            onChange={(v) => { void save({ curtain_enabled: v }).catch(() => undefined); }} /></div>
        <div className="cx-cu-body">
          <div className="cx-cu-side">
            <Preview appid={shownId} place={place} target={target} />
            <div className="cx-cu-meta" style={{ fontSize: cxFont('meta') }}>
              {`${tr('Fond', 'Background')} ${cxFmt.percent(place.hero.size)} · ${tr('Logo', 'Logo')} ${place.logo.x} × ${place.logo.y}, ${cxFmt.percent(place.logo.size)} · ${tr('Ombre', 'Shade')} ${cxFmt.percent(place.shade)}`}</div>
            <div className="cx-cu-meta" style={{ fontSize: cxFont('meta'), marginTop: 4 }}>
              {appid ? (own ? tr(`${game?.name || ''} : réglage propre à ce jeu.`, `${game?.name || ''}: a setting of its own.`) : tr(`${game?.name || ''} suit le réglage commun ; la première modification lui en donne un à lui.`, `${game?.name || ''} follows the common setting; the first change gives it its own.`))
                : tr('Réglage commun à tous les jeux.', 'Setting common to every game.')}</div>
          </div>
          <Focusable flow-children="column">
            <Section label={tr('Réglage pour', 'Setting for')}>
              <Focusable flow-children="row" {...choiceRowNav} className="cx-cu-row">
                <Chip on={!appid} label={tr('Tous les jeux', 'Every game')} pick={() => choose(0)} autoFocus={enabled} />
                {games.map((g) => <Chip key={g.appid} on={appid === g.appid} label={g.name} dot={hasOwn(set, g.appid) || (appid === g.appid && own)} pick={() => choose(g.appid)} />)}
              </Focusable>
            </Section>
            {appid > 0 && <Section label={tr('Rideau pour ce jeu', 'Curtain for this game')}>
              <Focusable flow-children="row" {...choiceRowNav} className="cx-cu-row">
                <Chip on={!skipped(set, appid)} label={tr('Oui', 'Yes')} pick={() => { void save(skipPatch(set, appid, false)).catch(() => undefined); }} />
                <Chip on={skipped(set, appid)} label={tr('Non', 'No')} pick={() => { void save(skipPatch(set, appid, true)).catch(() => undefined); }} />
                {own && <Button label={tr('Revenir au réglage commun', 'Back to the common setting')} act={common} />}
              </Focusable>
            </Section>}
            <Section label={tr('Que modifier ?', 'What to change?')}>
              <Focusable flow-children="row" {...choiceRowNav} className="cx-cu-row">
                <Chip on={target === 'hero'} label={tr('Fond', 'Background')} pick={() => setTarget('hero')} />
                <Chip on={target === 'logo'} label={tr('Logo', 'Logo')} pick={() => setTarget('logo')} />
              </Focusable>
            </Section>
            <Section label={target === 'hero' ? tr('Placer le fond', 'Place the background') : tr('Placer le logo', 'Place the logo')}>
              <Focusable flow-children="row" className="cx-cu-row">
                {(['up', 'down', 'left', 'right'] as Direction[]).map((d) => <Button key={d} label={words[d]} off={off(move(d))} act={() => edit(move(d))} />)}
              </Focusable>
              <Focusable flow-children="row" className="cx-cu-row" style={{ marginTop: 8 }}>
                <Button label={tr('Plus petit', 'Smaller')} off={off(resize(place, target, -1))} act={() => edit(resize(place, target, -1))} />
                <Button label={tr('Plus grand', 'Larger')} off={off(resize(place, target, 1))} act={() => edit(resize(place, target, 1))} />
                <Button label={tr('Réinitialiser', 'Reset')} off={off(reset(place, target))} act={() => edit(reset(place, target))} />
              </Focusable>
            </Section>
            <Section label={tr('Ombre sur le fond', 'Shade over the background')}>
              <Focusable flow-children="row" {...choiceRowNav} className="cx-cu-row">
                {SHADES.map((v) => <Chip key={v} on={place.shade === v} label={cxFmt.percent(v)} pick={() => edit(withShade(place, v))} />)}
              </Focusable>
            </Section>
            <div>
              <Button label={tr('Essayer', 'Try')} accent act={tryIt} off={!shownId} ok={tr('Montrer', 'Show')} />
              <div style={{ fontSize: cxFont('meta'), color: cx.dim, marginTop: 10, maxWidth: 560 }}>
                {shownId ? tr('Montre le vrai rideau 6 s, avec ce réglage ; B le ferme (Y fait de même partout sur la page).', 'Shows the real curtain for 6 s with this setting; B closes it (Y does the same anywhere on the page).')
                  : tr('Aucun jeu récent à montrer.', 'No recent game to show.')}</div>
            </div>
          </Focusable>
        </div>
      </div>
    </Focusable>
  );
}

const MAX_CHOICES = [10, 15, 20, 30, 45, 60];

/** The panel's section: on or off, how long at most, the page of the placement. */
export function CurtainSection({ set, change }: { set: any; change: (patch: any) => void }) {
  const skip = Array.isArray(set.curtain_skip) ? set.curtain_skip.length : 0;
  return <PanelSection title={tr('Rideau de lancement', 'Launch curtain')}>
    <PanelSectionRow><ToggleField label={tr('Rideau de lancement', 'Launch curtain')}
      description={tr('Au lancement d’un jeu, son illustration et son logo en plein écran, par-dessus les fenêtres des lanceurs et de Proton, jusqu’à ce que le jeu s’affiche. B le ferme.',
        'When a game starts, its picture and logo full screen, over the launchers’ and Proton’s windows, until the game shows. B closes it.')}
      checked={set.curtain_enabled === true} onChange={(v) => change({ curtain_enabled: v })} /></PanelSectionRow>
    {set.curtain_enabled === true && <PanelSectionRow><DropdownItem label={tr('Au plus', 'At most')}
      rgOptions={MAX_CHOICES.map((n) => ({ data: n, label: `${n} s` }))} selectedOption={set.curtain_max_seconds}
      onChange={(o) => change({ curtain_max_seconds: o.data })} /></PanelSectionRow>}
    <PanelSectionRow><ButtonItem layout="below" onClick={openCurtainEditor}
      description={skip ? tr(`Place du fond et du logo, ombre, réglages par jeu. ${skip} jeu${skip > 1 ? 'x' : ''} sans rideau.`, `Background and logo position, shade, settings per game. ${skip} game${skip > 1 ? 's' : ''} without a curtain.`)
        : tr('Place du fond et du logo, ombre, réglages par jeu : en plein écran, avec un aperçu.', 'Background and logo position, shade, settings per game: full screen, with a preview.')}>
      {tr('Placement du rideau', 'Curtain placement')}</ButtonItem></PanelSectionRow>
  </PanelSection>;
}

