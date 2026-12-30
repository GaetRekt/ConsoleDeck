/*« Restaurer une sauvegarde », in the console's words. Restoring went through the English
 * panel of Decky Ludusavi; now this page lists each game Ludusavi keeps a copy of (the newest first) and its dated copies,
 * and puts one back in place after the charter's destructive question — what is lost first, the focus on « Garder », B
 * keeps. Ludusavi does the work (`ludusavi restore --force --api --backup <id> -- <game>`, savekeep.restore), never during
 * a game nor while the copy of the saves runs. Read once when the page opens. */
import { useEffect, useState, type CSSProperties } from 'react';
import { Focusable, Navigation } from '@decky/ui';
import { callable } from '@decky/api';
import { FaChevronRight, FaHistory } from 'react-icons/fa';
import { clock, tr } from './i18n';
import { CxStatus, cx, cxFmt, cxLegend, cxPage, confirmDestructive, type CxDestructive, type CxTone , cxPageWidth } from './ui/console';
import { SettingsPage } from './ui/settingsPage';
import { deName } from './space';

export const RESTORE_ROUTE = '/consoledeck/restore';
const savesCopies = callable<[], any>('saves_copies');
const savesRestore = callable<[string, string, boolean], any>('saves_restore');

export function openRestore() {
  try { Navigation.CloseSideMenus?.(); Navigation.Navigate(RESTORE_ROUTE); } catch { /* the current view stays */ }
}

/** `kept`: the saves that were in place before an earlier restore, kept by the console first (savekeep.keep_before_restore). */
export type Copy = { id: string; at: number; kept?: boolean };
export type GameCopies = { game: string; copies: Copy[] };
type Words = (fr: string, en: string) => string;

/** « le 13 décembre à 14:34 »: the charter's date, the console's clock. */
export const copyWhen = (at: number, date: (d: Date) => string, time: (d: Date) => string, t: Words) =>
  t(`le ${date(new Date(at * 1000))} à ${time(new Date(at * 1000))}`, `${date(new Date(at * 1000))} at ${time(new Date(at * 1000))}`);

/** The question before a copy goes back in place: what is replaced first, then that the saves in place are kept before. */
export function restoreQuestion(game: string, copy: Copy, newest: boolean, when: string, t: Words): CxDestructive {
  return {
    title: t(`Restaurer ${game} ?`, `Restore ${game}?`),
    loss: [copy?.kept ? t(`Les parties actuelles ${deName(game)} sont remplacées par celles gardées ${when}.`,
      `The current saves of ${game} are replaced by the ones kept on ${when}.`)
      : t(`Les parties actuelles ${deName(game)} sont remplacées par la copie du ${when.replace(/^le /, '')}.`,
        `The current saves of ${game} are replaced by the copy of ${when}.`)],
    body: (newest ? t('C’est la copie la plus récente.', 'This is the newest copy.')
      : t('Une copie plus récente existe : elle reste disponible ici.', 'A newer copy exists: it stays available here.'))
      + t(' Les parties actuelles sont d’abord gardées : elles resteront disponibles ici.', ' The current saves are kept first: they will stay available here.'),
    confirm: t('Restaurer', 'Restore'),
  };
}

/** A dated copy's line: « Copie du 13 décembre à 14:34 », or the saves kept before an earlier restore. */
export const copyLabel = (c: Copy, when: string, t: Words) => c?.kept
  ? t(`Gardée avant une restauration, ${when}`, `Kept before a restore, ${when}`)
  : t(`Copie du ${when.replace(/^le /, '')}`, `Copy of ${when}`);

/** What the page says after a restore (savekeep.restore's answer). */
export function restoreSaid(r: any, game: string, t: Words): { tone: CxTone; text: string } {
  if (r?.ok) return { tone: 'ok', text: r.kept ? t(`${game} : parties restaurées. Les précédentes restent disponibles ici.`, `${game}: saves restored. The previous ones stay available here.`)
    : t(`${game} : parties restaurées.`, `${game}: saves restored.`) };
  const e = String(r?.error || '');
  if (e === 'safety') return { tone: 'error', text: t(`${game} : les parties actuelles n’ont pas pu être gardées, rien n’a été restauré.`,
    `${game}: the current saves couldn’t be kept, so nothing was restored.`) };
  if (e === 'playing') return { tone: 'warn', text: t('Un jeu est en cours : quitter le jeu, puis restaurer.', 'A game is running: quit it, then restore.') };
  if (e === 'copying') return { tone: 'warn', text: t('La copie des sauvegardes est en cours : restaurer une fois finie.', 'The saves are being copied: restore once it is done.') };
  if (e === 'missing') return { tone: 'error', text: t('L’outil des copies de parties n’est pas installé.', 'The tool that copies the saves is not installed.') };
  if (e === 'unknown') return { tone: 'error', text: t('Cette copie n’existe plus : la liste est relue.', 'This copy no longer exists: the list is being refreshed.') };
  if (Number(r?.failed) > 0) return { tone: 'error', text: t(`${game} : ${r.failed} fichier${r.failed > 1 ? 's' : ''} n’${r.failed > 1 ? 'ont' : 'a'} pas pu être remis en place.`,
    `${game}: ${r.failed} file${r.failed > 1 ? 's' : ''} could not be put back.`) };
  return { tone: 'error', text: t(`${game} : la restauration a échoué.`, `${game}: the restore failed.`) };
}

const card: CSSProperties = { border: `1px solid ${cx.line}`, borderRadius: cx.radius, background: cx.surface, boxSizing: 'border-box' };
const scroll = (e: any) => (e.currentTarget as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' });
const date = (d: Date) => cxFmt.date(d);

export function RestorePage() {
  const [list, setList] = useState<{ installed: boolean; games: GameCopies[] } | null>(null);
  const [open, setOpen] = useState('');
  const [said, setSaid] = useState<{ tone: CxTone; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let over = false;
    void savesCopies().then((r: any) => { if (!over) setList(r?.ok ? { installed: !!r.installed, games: Array.isArray(r.games) ? r.games : [] } : { installed: true, games: [] }); })
      .catch(() => { if (!over) setList({ installed: true, games: [] }); });
    return () => { over = true; };
  }, [round]);
  const ask = async (g: GameCopies, c: Copy) => {
    if (busy) return;
    const when = copyWhen(c.at, date, clock, tr);
    const top = g.copies[0];
    if (!(await confirmDestructive(restoreQuestion(g.game, c, c.id === top?.id && !!c.kept === !!top?.kept, when, tr)))) return;
    setBusy(true); setSaid({ tone: 'busy' as CxTone, text: tr(`Restauration ${deName(g.game)}…`, `Restoring ${g.game}…`) });
    const r = await savesRestore(g.game, c.id, !!c.kept).catch(() => ({ ok: false }));
    setBusy(false); setSaid(restoreSaid(r, g.game, tr));
    if (r?.error === 'unknown' || r?.kept) setRound((n) => n + 1);     // the saves kept before it join the list
  };
  const games = list?.games || [];
  return <SettingsPage title={tr('Restaurer une sauvegarde', 'Restore a save')} sub={tr('Copies des parties faites au repos', 'Copies of the saves made at rest')}>
    <Focusable flow-children="column" style={{ maxWidth: cxPageWidth('settings'), display: 'grid', gap: 8 }}>
      {said && <div data-cx-said={said.tone} style={{ fontSize: cxPage(19), marginBottom: 6 }}><CxStatus tone={said.tone} label={said.text} /></div>}
      {!list ? <div style={{ fontSize: cxPage(19) }}><CxStatus tone="busy" label={tr('Lecture des copies…', 'Reading the copies…')} /></div>
        : !list.installed ? <div style={{ fontSize: cxPage(19) }}><CxStatus tone="warn" label={tr('L’outil des copies de parties n’est pas installé : aucune copie à restaurer.', 'The save backup tool isn’t installed, so there’s nothing to restore.')} /></div>
          : !games.length ? <div style={{ fontSize: cxPage(19) }}><CxStatus label={tr('Aucune copie pour l’instant : la première se fait au prochain repos.', 'No copy yet: the first one is made the next time the console rests.')} /></div>
            : games.map((g, i) => {
              const on = open === g.game;
              const n = g.copies.length;
              return <div key={g.game} style={{ display: 'grid', gap: 6 }}>
                <Focusable className="cx-item" focusClassName="cx-focus-flat" noFocusRing autoFocus={i === 0} data-cx-restore-game={g.game} aria-expanded={on}
                  onActivate={() => setOpen(on ? '' : g.game)} onGamepadFocus={scroll} {...cxLegend({ ok: on ? tr('Fermer', 'Close') : tr('Voir les copies', 'See the copies') })}
                  style={{ ...card, display: 'flex', alignItems: 'center', gap: 14, padding: '12px 18px' }}>
                  <FaHistory aria-hidden="true" style={{ fontSize: cxPage(22), color: cx.accent, flex: '0 0 auto' }} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: cxPage(19), fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.game}</span>
                    <span style={{ display: 'block', fontSize: cxPage(16), color: cx.dim, marginTop: 2 }}>
                      {tr(`Dernière copie : ${copyWhen(g.copies[0].at, date, clock, tr)} · ${n} copie${n > 1 ? 's' : ''}`, `Last copy: ${copyWhen(g.copies[0].at, date, clock, tr)} · ${n} cop${n > 1 ? 'ies' : 'y'}`)}</span>
                  </span>
                  <FaChevronRight aria-hidden="true" style={{ fontSize: cxPage(16), color: cx.dim, transform: on ? 'rotate(90deg)' : undefined }} />
                </Focusable>
                {on && <Focusable flow-children="column" style={{ display: 'grid', gap: 6, paddingLeft: 36 }}>
                  {g.copies.map((c, k) => <Focusable key={`${c.kept ? 'kept' : 'copy'}:${c.id}`} className="cx-item" focusClassName="cx-focus-flat" noFocusRing autoFocus={k === 0} data-cx-restore-copy={c.id}
                    onActivate={() => void ask(g, c)} onGamepadFocus={scroll} {...cxLegend({ ok: tr('Restaurer', 'Restore') })}
                    style={{ ...card, padding: '10px 18px', fontSize: cxPage(19) }}>
                    {copyLabel(c, copyWhen(c.at, date, clock, tr), tr)}
                    {k === 0 && <span style={{ fontSize: cxPage(16), color: cx.dim }}>{tr(' · la plus récente', ' · the newest')}</span>}
                  </Focusable>)}
                </Focusable>}
              </div>;
            })}
    </Focusable>
  </SettingsPage>;
}
