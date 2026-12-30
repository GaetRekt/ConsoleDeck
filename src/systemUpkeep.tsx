/*The upkeep of the system (py_modules/consoledeck/upkeep.py), as a console shows it:
 *  - Stockage ▸ Entretien: « Entretien du disque » — the room Btrfs has not allocated, the upkeep going on (its step, a
 *    game that starts stops it) or the last one (before → after). A asks first, then packs the disk now; A again stops it.
 *  - Mises à jour ▸ « Entretien du disque »: the upkeep by itself, in its own section;
 *  - Mises à jour ▸ « Démarrage et instantanés »: the snapshots kept by snapper (10 + 5 important,
 *    or the system's own), the delay of the boot menu (1 s, or the value of before), and how to reach a snapshot at boot.
 * Each setting gives back what was there before; nothing runs during a game. Read when shown, every 3 s while it runs. */
import { useEffect, useRef, useState, type ComponentType, type CSSProperties } from 'react';
import { Focusable } from '@decky/ui';
import { callable } from '@decky/api';
import { FaChevronRight } from 'react-icons/fa';
import { size, tr } from './i18n';
import { CxStatus, confirmDestructive, cx, cxFmt, cxLegend, cxPage, type CxTone } from './ui/console';
import { CxMore, CxStatusRow, DropdownItem, PanelSection, PanelSectionRow, ToggleField } from './ui/dual';

const getUpkeep = callable<[], any>('get_upkeep');
const upkeepNow = callable<[], any>('upkeep_now');
const upkeepStop = callable<[], any>('upkeep_stop');

/** Why an upkeep stopped or waits, in words. */
export function upkeepWhy(why: string): string {
  const words: Record<string, [string, string]> = {
    game: ['un jeu a démarré', 'a game started'], transfer: ['un téléchargement ou une installation', 'a download or an install'],
    'package-manager': ['le gestionnaire de paquets travaillait', 'the package manager was working'], update: ['une mise à jour', 'an update'],
    'steam-download': ['Steam téléchargeait', 'Steam was downloading'], asked: ['arrêté à la demande', 'stopped when asked'],
    unload: ['les paramètres de la console se sont arrêtés', 'the console settings stopped'], 'too-long': ['trop long', 'too long'],
  };
  const w = words[why];
  return w ? tr(w[0], w[1]) : why;
}

/** The disk's state and the last upkeep, as the tile says them. */
export function upkeepLine(u: any): { tone: CxTone; text: string } {
  const disk = u?.disk || {};
  const fs = (u?.btrfs || [])[0];
  // « non attribués » said as the page Stockage says it, « réserve du disque »
  const room = fs ? tr(`Réserve du disque : ${size(fs.unallocated)}`, `Disk reserve: ${size(fs.unallocated)}`) : '';
  if (disk.running) {
    return { tone: 'busy', text: [tr('En cours', 'Running'), room].filter(Boolean).join(' · ') };
  }
  const last = disk.last;
  if (!last?.ended) return { tone: fs?.low ? 'warn' : 'info', text: room || tr('Aucun disque Btrfs.', 'No Btrfs disk.') };
  const when = cxFmt.date(last.ended * 1000);
  const d = (last.disks || [])[0] || {};
  const moved = (d.steps || []).reduce((n: number, s: any) => n + (Number(s.relocated) || 0), 0);
  const gain = d.before && d.after ? tr(` · réserve : ${size(d.before.unallocated)} → ${size(d.after.unallocated)}`, ` · reserve: ${size(d.before.unallocated)} → ${size(d.after.unallocated)}`) : '';
  if (last.result === 'stopped') return { tone: 'warn', text: tr(`Arrêté le ${when} (${upkeepWhy(last.why)})${gain}`, `Stopped on ${when} (${upkeepWhy(last.why)})${gain}`) };
  if (last.result === 'failed') return { tone: 'error', text: tr(`Échec le ${when} : ${last.error || ''}`, `Failed on ${when}: ${last.error || ''}`) };
  return { tone: fs?.low ? 'warn' : 'ok', text: tr(`Entretenu le ${when}${moved ? '' : ' · rien à regrouper'}${gain}`,
    `Upkeep done on ${when}${moved ? '' : ' · nothing to pack'}${gain}`) };
}

function useUpkeep(): [any, () => void] {
  const [u, setU] = useState<any>(null);
  const alive = useRef(true);
  const read = () => { void getUpkeep().then((r: any) => { if (alive.current && r?.ok) setU(r); }).catch(() => undefined); };
  useEffect(() => { alive.current = true; read(); return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!u?.disk?.running) return;
    const t = setTimeout(read, 3000);
    return () => clearTimeout(t);
  }, [u]);
  return [u, read];
}

const card: CSSProperties = { border: `1px solid ${cx.line}`, borderRadius: cx.radius, background: cx.surface, boxSizing: 'border-box' };
const scroll = (e: any) => (e.currentTarget as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' });

/** Stockage ▸ Entretien: « Entretien du disque ». */
export function DiskUpkeepTile({ icon: Icon }: { icon: ComponentType<{ style?: CSSProperties }> }) {
  const [u, read] = useUpkeep();
  const [said, setSaid] = useState<{ tone: CxTone; text: string } | null>(null);
  const running = !!u?.disk?.running;
  if (u && !(u.btrfs || []).length) return null;            // no Btrfs disk: nothing to look after
  const run = async () => {
    setSaid(null);
    if (running) { await upkeepStop().catch(() => undefined); setSaid({ tone: 'info', text: tr('Arrêt demandé : le bloc en cours se termine.', 'Stopping: the chunk being moved finishes first.') }); read(); return; }
    const yes = await confirmDestructive({ title: tr('Entretenir le disque maintenant ?', 'Run disk upkeep now?'),
      loss: [tr('Le disque travaille de quelques minutes à une heure.', 'The disk is busy for a few minutes, up to an hour.')],
      body: tr('Aucun fichier n’est supprimé ni déplacé hors du disque. Un jeu qui démarre arrête l’entretien ; ce qui est fait reste fait.',
        'No file is deleted or moved off the disk. A game that starts stops the upkeep; what is done stays done.'),
      keep: tr('Plus tard', 'Later'), confirm: tr('Entretenir', 'Look after') });
    if (!yes) return;
    const r = await upkeepNow().catch((e: any) => ({ ok: false, error: String(e?.message || e) }));
    if (!r?.ok) setSaid({ tone: 'error', text: `${r?.error || tr('Refusé.', 'Refused.')}${r?.busy ? ` (${upkeepWhy(r.busy)})` : ''}` });
    read();
  };
  const line = u ? upkeepLine(u) : { tone: 'busy' as CxTone, text: tr('Chargement…', 'Loading…') };
  return <Focusable className="cx-item" focusClassName="cx-focus" noFocusRing data-cx-upkeep={running ? 'running' : 'idle'} onActivate={() => void run()} onGamepadFocus={scroll}
    {...cxLegend({ ok: running ? tr('Arrêter', 'Stop') : tr('Entretenir maintenant', 'Look after now') })}
    style={{ ...card, display: 'flex', alignItems: 'center', gap: 16, padding: '14px 18px', minHeight: 84 }}>
    <Icon aria-hidden="true" style={{ fontSize: cxPage(24), color: cx.accent, flex: '0 0 auto' }} />
    <span style={{ minWidth: 0, flex: 1 }}>
      <div style={{ fontSize: cxPage(19), fontWeight: 700 }}>{tr('Entretien du disque', 'Disk upkeep')}</div>
      <div style={{ fontSize: cxPage(16), color: cx.dim, marginTop: 2 }}>{u?.auto === false
        ? tr('Rend de la place à la réserve du disque, sans rien supprimer. Automatique : désactivé.', 'Gives room back to the disk’s reserve, deleting nothing. Automatic: off.')
        : tr('Rend de la place à la réserve du disque, sans rien supprimer. Tout seul au repos quand la réserve passe sous 5 Go.', 'Gives room back to the disk’s reserve, deleting nothing. Automatic at rest when the reserve falls under 5 GB.')}</div>
      <div style={{ fontSize: cxPage(16), marginTop: 6 }}><CxStatus tone={line.tone} label={line.text} /></div>
      {said && <div style={{ fontSize: cxPage(16), marginTop: 6 }}><CxStatus tone={said.tone} label={said.text} /></div>}
    </span>
    <FaChevronRight aria-hidden="true" style={{ fontSize: cxPage(16), color: cx.dim, flex: '0 0 auto' }} />
  </Focusable>;
}

/** The snapshots kept, in words: « 10 instantanés gardés, dont 5 importants ». */
export function snapshotsLine(sn: any): string {
  const n = Number(sn?.count), imp = Number(sn?.important) || 0;
  if (!Number.isFinite(n)) return tr('Nombre d’instantanés inconnu', 'Number of snapshots unknown');
  return tr(`${n} instantané${n > 1 ? 's' : ''} gardé${n > 1 ? 's' : ''}${imp ? `, dont ${imp} important${imp > 1 ? 's' : ''}` : ''}`,
    `${n} snapshot${n === 1 ? '' : 's'} kept${imp ? `, ${imp} of them important` : ''}`);
}

/** Mises à jour ▸ « Entretien du disque » (its own section — it was under « Démarrage et instantanés »,
 * which it has nothing to do with). */
export function DiskUpkeepSection({ set, change }: { set: any; change: (patch: any) => void }) {
  return <PanelSection title={tr('Entretien du disque', 'Disk upkeep')}>
    <PanelSectionRow><ToggleField label={tr('Entretien du disque tout seul', 'Automatic disk upkeep')}
      description={tr('Au repos, quand la réserve du disque passe sous 5 Go. Jamais pendant un jeu ni un téléchargement.',
        'At rest, when the disk’s reserve falls under 5 GB. Never during a game or a download.')}
      checked={set.disk_upkeep !== false} onChange={(v) => change({ disk_upkeep: v })} /></PanelSectionRow>
  </PanelSection>;
}

/** Mises à jour ▸ « Démarrage et instantanés »: the snapshots kept and the boot menu (nothing shown without either). */
export function SystemUpkeepSection({ set, change }: { set: any; change: (patch: any) => void }) {
  const [u, read] = useUpkeep();
  const sn = u?.snapper || {}, li = u?.limine || {}, applied = u?.applied || {};
  const before = u?.kept?.limine_before?.timeout;
  const origin = before === undefined ? (li.timeout ?? '5') : (before ?? '5');
  const save = (patch: any) => { void Promise.resolve(change(patch)).then(() => setTimeout(read, 600)); };
  if (!sn.available && !li.available) return null;
  // the rows speak of snapshots and of the boot menu; the tools' names (Snapper, Limine) and the menu's own entry
  // (« CachyOS ▸ Snapshots », the distribution's words) are only written in the technical details
  const entry = li.entry || 'CachyOS ▸ Snapshots';
  return <PanelSection title={tr('Démarrage et instantanés', 'Boot and snapshots')}>
    {sn.available && <>
      <PanelSectionRow><DropdownItem label={tr('Instantanés du système gardés', 'System snapshots kept')}
        description={tr('Un instantané est pris à chaque mise à jour ; les plus anciens partent au repos.', 'A snapshot is taken at each update; the oldest are removed at rest.')}
        rgOptions={[{ data: 0, label: tr('Réglage du système', 'System default') }, { data: 10, label: tr('10 (+ 5 importants)', '10 (+ 5 important)') },
          { data: 20, label: tr('20 (+ 10 importants)', '20 (+ 10 important)') }]}
        selectedOption={set.snapshot_limit || 0} onChange={(o) => save({ snapshot_limit: o.data })} /></PanelSectionRow>
      <CxStatusRow tone="info" label={snapshotsLine(sn)} />
      {applied.snapper?.ok === false && <CxStatusRow tone="error" label={tr('Le réglage des instantanés a été refusé.', 'The snapshot setting was refused.')} description={applied.snapper.error} />}
    </>}
    {li.available && <>
      <PanelSectionRow><DropdownItem label={tr('Menu de démarrage', 'Boot menu')}
        description={tr('Le temps pendant lequel le menu de démarrage attend une touche.', 'How long the boot menu waits for a key.')}
        rgOptions={[{ data: 0, label: tr(`Réglage d’origine (${origin === 'no' ? 'sans délai' : `${origin} s`})`, `Original (${origin === 'no' ? 'no delay' : `${origin} s`})`) },
          ...[1, 3, 5].map((n) => ({ data: n, label: `${n} s` }))]}
        selectedOption={set.boot_menu_seconds || 0} onChange={(o) => save({ boot_menu_seconds: o.data })} /></PanelSectionRow>
      <CxStatusRow tone={li.missing ? 'warn' : 'info'} label={tr('Revenir à un instantané', 'Go back to a snapshot')}
        description={tr(`Avec un clavier branché, appuyez sur la flèche ↓ dès l’allumage, puis ouvrez l’entrée des instantanés. ${li.snapshots || 0} instantané${li.snapshots > 1 ? 's' : ''} au menu${li.missing ? `, ${li.missing} fichier${li.missing > 1 ? 's' : ''} de démarrage introuvable${li.missing > 1 ? 's' : ''}` : ', tous joignables'}.`,
          `With a keyboard plugged in, press the ↓ arrow as soon as the console powers on, then open the snapshots entry. ${li.snapshots || 0} snapshot${li.snapshots === 1 ? '' : 's'} in the menu${li.missing ? `, ${li.missing} boot file${li.missing === 1 ? '' : 's'} missing` : ', all reachable'}.`)} />
      {applied.limine?.ok === false && <CxStatusRow tone="error" label={tr('Le délai du menu n’a pas pu être changé.', 'The menu’s delay could not be changed.')} description={applied.limine.error} />}
    </>}
    <CxMore title={tr('Détails techniques', 'Technical details')}>
      {sn.available && <CxStatusRow tone="info" label={tr('Instantanés : Snapper', 'Snapshots: Snapper')}
        description={sn.limit ? tr(`Limite : ${sn.limit} + ${sn.limit_important} importants.`, `Limit: ${sn.limit} + ${sn.limit_important} important.`) : undefined} />}
      {li.available && <CxStatusRow tone="info" label={tr('Menu de démarrage : Limine', 'Boot menu: Limine')}
        description={tr(`Entrée des instantanés : ${entry}.`, `Snapshots entry: ${entry}.`)} />}
    </CxMore>
  </PanelSection>;
}
