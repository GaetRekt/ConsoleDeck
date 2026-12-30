// the log of the last update, full screen. Before, it was 10 px of monospace in a box of the panel that scrolled
// without ever taking the focus: the controller could not read it. Now: a sentence that says how it went, then the
// lines in blocks of eight that the focus goes through (15 px), the page following the focus; Y goes to the end, where
// an error is. Read once when the page opens; nothing runs after, nothing while it is closed.
import { useEffect, useRef, useState } from 'react';
import { Focusable, Navigation } from '@decky/ui';
import { callable } from '@decky/api';
import { CX_SCROLL_TOP, CxStatus, CxStyle, cx, cxFont, cxLegend, useCxTopBar , cxPageWidth } from './ui/console';
import { cap, items, tr, when } from './i18n';
import { CxAccessStyle, accessClass } from './prefs';
import { useConsoleLook } from './look';

const getLog = callable<[], any>('get_log');
export const LOG_ROUTE = '/consoledeck/log';
const BLOCK = 8;

export function openLog() {
  try { Navigation.CloseSideMenus?.(); Navigation.Navigate(LOG_ROUTE); } catch (e) { console.warn('[ConsoleDeck] log page', e); }
}

// What the parts of an update are, in the player's words (the technical names are in technical.ts).
export const userSteps = (names: string[] = []) => Array.from(new Set(names.map((n) => (n.startsWith('flatpak')
  ? tr('les applications', 'the applications') : tr('le système', 'the system'))))).join(tr(' et ', ' and '));

export function summary(run: any): { tone: 'ok' | 'error' | 'info'; label: string; detail: string } {
  if (run?.running) return { tone: 'info', label: tr('Une mise à jour est en cours', 'An update is running'), detail: '' };
  if (!run?.finished) return { tone: 'info', label: tr('Aucune mise à jour encore', 'No update yet'), detail: '' };
  if (run.result === 'success') return { tone: 'ok', label: tr('La dernière mise à jour a réussi', 'The last update went well'), detail: `${cap(items(run.count || 0))} · ${when(run.finished)}` };
  return { tone: 'error', label: run.failed?.length ? tr(`La dernière mise à jour n’a pas pu finir ${userSteps(run.failed)}`, `The last update could not finish updating ${userSteps(run.failed)}`)
    : tr('La dernière mise à jour a échoué', 'The last update failed'), detail: `${tr('Le reste a été fait. Le journal dit pourquoi', 'The rest was done. The log says why')} · ${when(run.finished)}` };
}

/** The last try the system would not start, when no pass came after it; null otherwise. */
export function refusalLine(run: any, refused: any): { label: string; detail: string } | null {
  const at = Number(refused?.at) || 0;
  if (!at || at < (Number(run?.finished) || 0)) return null;
  return { label: tr('La dernière mise à jour n’a pas pu démarrer', 'The last update couldn’t start'), detail: [String(refused.error || '').replace(/[.\s]+$/, ''), when(at)].filter(Boolean).join(' · ') };
}

export function LogPage() {
  const root = useRef<HTMLDivElement>(null);
  const top = useCxTopBar(root);
  const look = useConsoleLook();   // the console's look on the page's root (look.tsx), with or without a theme
  const [got, setGot] = useState<{ log: string; run: any; refused?: any } | null>(null);
  // the lines of the package manager are technical details, shown on demand only
  const [details, setDetails] = useState(false);
  useEffect(() => {
    let dead = false;
    getLog().then((r) => { if (!dead) setGot({ log: r?.log || '', run: r?.run || {}, refused: r?.refused || null }); }).catch(() => { if (!dead) setGot({ log: '', run: {} }); });
    return () => { dead = true; };
  }, []);
  const lines = (got?.log || '').replace(/\s+$/, '').split('\n');
  const blocks: string[] = [];
  if (got?.log) for (let i = 0; i < lines.length; i += BLOCK) blocks.push(lines.slice(i, i + BLOCK).join('\n'));
  const toEnd = () => { const all = root.current?.querySelectorAll('.cx-log-block'); (all?.[all.length - 1] as HTMLElement | undefined)?.focus(); };
  const refusal = got ? refusalLine(got.run, got.refused) : null;
  const said = got ? summary(got.run) : { tone: 'busy' as const, label: tr('Lecture du journal…', 'Reading the log…'), detail: '' };
  const block = { className: 'cx-item cx-log-block', focusClassName: 'cx-focus-flat', noFocusRing: true, onActivate: () => {},
    onGamepadFocus: (e: any) => e.currentTarget?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }),
    style: { fontFamily: 'monospace', fontSize: cxFont('meta'), lineHeight: 1.5, whiteSpace: 'pre-wrap' as const, overflowWrap: 'anywhere' as const,
      padding: '8px 14px', borderRadius: cx.radius, background: cx.surface, color: cx.text } };
  return (
    <Focusable ref={root} className={['cx-scroll', accessClass(undefined, true)].filter(Boolean).join(' ')} onCancelButton={() => Navigation.NavigateBack()} onOptionsButton={details && blocks.length > 1 ? toEnd : undefined}
      {...cxLegend({ cancel: tr('Retour', 'Back'), ...(details && blocks.length > 1 ? { y: tr('Aller à la fin', 'Go to the end') } : {}) })}
      style={{ ...look, position: 'fixed', inset: 0, top, zIndex: 10, overflowY: 'auto', scrollPaddingTop: CX_SCROLL_TOP, scrollPaddingBottom: 96, boxSizing: 'border-box', padding: '28px 72px 128px', background: cx.ink, color: cx.text }}>
      <CxStyle /><CxAccessStyle />
      <div style={{}}>
      <div style={{ fontSize: cxFont('h1'), fontWeight: 800 }}>{tr('Journal de la dernière mise à jour', 'Log of the last update')}</div>
      <div style={{ fontSize: cxFont('body'), margin: '14px 0 26px', maxWidth: cxPageWidth('settings'), display: 'grid', gap: 10 }}>
        {refusal && <CxStatus tone="warn" label={refusal.label} detail={refusal.detail || undefined} />}
        {!(refusal && !got?.run?.finished && !got?.run?.running) && <CxStatus tone={said.tone} label={said.label} detail={said.detail || undefined} />}</div>
      <Focusable flow-children="column" style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 1400 }}>
        {blocks.length ? <Focusable className="cx-item" focusClassName="cx-focus-flat" noFocusRing autoFocus data-cx-details={details ? 'open' : 'closed'}
          onActivate={() => setDetails(!details)} {...cxLegend({ ok: details ? tr('Masquer', 'Hide') : tr('Afficher', 'Show') })}
          style={{ padding: '12px 14px', borderRadius: cx.radius, background: cx.surface, fontSize: cxFont('body'), fontWeight: 700, color: cx.text }}>
          {tr('Détails techniques', 'Technical details')}
          <div style={{ fontSize: cxFont('meta'), fontWeight: 400, color: cx.dim, marginTop: 2 }}>
            {tr(`Les ${lines.length} lignes du journal, telles que le système les a écrites.`, `The log’s ${lines.length} lines, as the system wrote them.`)}</div>
        </Focusable> : null}
        {blocks.length ? (details ? blocks.map((b, i) => <Focusable key={i} {...block} {...cxLegend({ ok: '' })}>{b}</Focusable>) : null)
          : <Focusable {...block} autoFocus {...cxLegend({ ok: '' })} style={{ ...block.style, fontFamily: 'inherit', color: cx.dim }}>
            {!got ? '…' : got.run?.running ? tr('Rien d’écrit pour l’instant.', 'Nothing written yet.') : got.run?.finished ? tr('Le journal de cette mise à jour n’est plus sur la console.', 'This update’s log is no longer on the console.')
              : tr('Le journal est vide : la console n’a encore fait aucune mise à jour.', 'The log is empty: the console has made no update yet.')}</Focusable>}
      </Focusable>
      </div>
    </Focusable>
  );
}
