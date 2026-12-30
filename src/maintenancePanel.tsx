/*The console's maintenance (system updates, waking by the network, technical details), drawn by the
 * quick access panel (index.tsx, under « Options avancées ») and by the full-screen pages « Mises à jour » and
 * « Connexions » (consolePages.tsx). One hook reads the backend's state while it is shown (shown.ts), every 15 s (3 s
 * during an update); nothing is read while the menu is closed and no page is open.
 * the panel speaks of the system, the applications and waking by the network; the technical words (pacman,
 * rpm-ostree, Flatpak, RTC, ethtool, MAC address, kernel) are folded under « Détails techniques » (technical.ts). */
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { callable } from '@decky/api';
import { ButtonItem, MainButton, CxBusy, CxDetail, CxMore, CxStatusRow, DropdownItem, Field, PanelSection, PanelSectionRow, ToggleField } from './ui/dual';
import { cap, clockHour, colon, tr, when } from './i18n';
import { confirmDestructive, type CxTone } from './ui/console';
import { UpdatesPanelSection } from './ui/updates';
import { openLog, summary } from './log';
import { useShown } from './shown';
import { checkErrorTech, engineTech, lastRunTech, packageLockTech, pendingTech, sleepTech, stopTech, systemTech, wolTech } from './technical';
import { clientKind, deckyDfl, status } from './ui/steamInternals';
import { trayCount } from './steamRefresh';
import { busyLabel, driverLines, updateState, waitingParts, type UpdateAct } from './updateWords';

const getStatus = callable<[], any>('get_status');
const checkNow = callable<[], any>('check_now');
const installNow = callable<[boolean], any>('install_now');
const rebootNow = callable<[boolean], any>('reboot_now');
const saveSettings = callable<[any], any>('save_settings');
const setWakeOnLan = callable<[boolean], any>('set_wake_on_lan');
const steamRestartAsked = callable<[number], any>('steam_restart_asked');
const repairLock = callable<[boolean], any>('repair_package_lock');
const mirrorSurvey = callable<[], any>('mirror_survey');
const mirrorSet = callable<[string, string], any>('mirror_set');

// A check that failed, in a sentence and what follows (the backend stores a code; the technical cause is in the details).
const checkErrorText: Record<string, string> = {
  repos_unreachable: tr('Les serveurs de mises à jour n’ont pas donné de réponse utilisable.', 'The update servers didn’t give a usable answer.'),
  mirror_stale: tr('Le premier serveur de mises à jour n’est pas à jour : un autre peut être choisi plus bas.', 'The first update server isn’t up to date: another one can be chosen below.'),
  checkupdates_missing: tr('Un outil de vérification manque sur ce système : voir les détails techniques.', 'A tool needed for the check is missing; see the technical details.'),
  check_failed: tr('La vérification du système n’a pas abouti.', 'The system check failed.'),
};
// Why waking by the network is not offered, in the player's words.
const wolReason = (w: any) => ({
  no_wired: tr('La console n’est pas branchée au réseau par un câble.', 'The console isn’t connected to the network by cable.'),
  no_magic: tr('La carte réseau de cette console ne sait pas se réveiller ainsi.', 'This console’s network card can’t wake it this way.'),
  no_tool: tr('Le réseau de cette console est réglé d’une façon que la console ne sait pas changer d’ici.', 'This console’s network is managed in a way that can’t be changed from here.'),
} as Record<string, string>)[w.reason] || tr('Indisponible sur cette console.', 'Unavailable on this console.');
// What the system part of this console is, in a sentence.
const engineText = (sys: any) => {
  switch (sys?.engine) {
    case 'pacman': return tr('Le système et les applications se mettent à jour d’ici.', 'The system and apps are updated from here.');
    case 'rpm-ostree': return sys?.uupd
      ? tr('Bazzite se met à jour tout seul (système et applications) ; la console redémarre au repos quand une nouvelle image attend.', 'Bazzite updates itself (system and apps); the console restarts at rest when a new image is ready.')
      : tr('Le système et les applications se mettent à jour d’ici ; le système finit par un redémarrage.', 'The system and apps are updated from here; system updates finish with a restart.');
    case 'steamos': return tr('SteamOS met le système à jour lui-même (Paramètres › Système) ; la console s’occupe des applications.', 'SteamOS updates the system itself (Settings › System); the console takes care of the apps.');
    default: return tr('Ici, la console ne met à jour que les applications.', 'On this system, the console only updates apps.');
  }
};

export type Said = { tone: CxTone; text: string } | null;
export type ConsoleStatus = { s: any; failed: string; said: Said; refresh: () => Promise<void>;
  change: (patch: any) => Promise<void>; act: (fn: () => Promise<any>, ok: string) => Promise<void> };

/** The backend's state, read while shown. `apply`: what a saved setting changes outside (index.tsx's applySettings). */
export function useConsoleStatus(apply: (settings: any) => void): ConsoleStatus {
  const [s, setS] = useState<any>(null);
  const [said, setSaid] = useState<Said>(null);
  const [failed, setFailed] = useState('');
  const alive = useRef(true);
  const visible = useShown();
  const refresh = async () => {
    try { const r = await getStatus(); if (alive.current) { setS(r); setFailed(''); } }
    catch (e) { if (alive.current) setFailed(String((e as any)?.message || e)); }
  };
  useEffect(() => {
    if (!visible) return;
    alive.current = true; void refresh();
    let timer: any, over = false;
    const loop = () => { timer = setTimeout(async () => { await refresh(); if (!over) loop(); }, s?.unit?.active === 'active' || s?.checking ? 3000 : 15000); };
    loop();
    return () => { over = true; alive.current = false; clearTimeout(timer); };
  }, [visible, s?.unit?.active, s?.checking]);
  // a backend that throws is said, and the state read again: a switch never stays silently where it was
  const noAnswer = () => tr('La console n’a pas répondu.', 'The console didn’t answer.');
  const change = async (patch: any) => {
    try {
      const r = await saveSettings(patch);
      if (r?.settings && alive.current) setS((cur: any) => ({ ...cur, settings: r.settings, hook: r.hook ?? cur?.hook, alarm: r.alarm ?? cur?.alarm }));
      if (r?.settings) apply(r.settings);
    } catch {
      if (alive.current) setSaid({ tone: 'error', text: noAnswer() });
      void refresh();
    }
  };
  const act = async (fn: () => Promise<any>, ok: string) => {
    setSaid(null);
    let r: any;
    try { r = await fn(); } catch { r = { ok: false, error: noAnswer() }; }
    finally { void refresh(); }
    if (alive.current) setSaid(r?.ok === false ? { tone: 'error', text: String(r.error || tr('Échec.', 'Failed.')) } : { tone: 'ok', text: ok });
  };
  return { s, failed, said, refresh, change, act };
}

/**One press of A on « Redémarrer pour finir la mise à jour » rebooted the console at once — the
 * button is the first of the Updates page, where the focus lands. The charter's question first now (what stops, the focus on
 * « Garder »), and while Steam's own update is held, its risk said: a restart may apply it. */
export function rebootQuestion(held: boolean, pending = false) {
  return {
    title: tr('Redémarrer la console ?', 'Restart the console?'),
    loss: [tr('Un jeu, une vidéo ou un transfert en cours s’arrête.', 'Any game, video or transfer in progress will stop.'),
      ...(held ? [tr('Une mise à jour de Steam est en attente : elle pourrait s’appliquer au redémarrage.', 'A Steam update is on hold and may install during the restart.')]
        : pending ? [tr('La mise à jour de Steam qui attend s’appliquera à ce redémarrage.', 'The Steam update that is waiting will install during this restart.')] : [])],
    confirm: tr('Redémarrer', 'Restart'),
  };
}
const askReboot = (held: boolean, pending = false) => confirmDestructive(rebootQuestion(held, pending));

/** The question before « Redémarrer Steam maintenant »: what the restart does, and what Steam's tray holds — read just
 * before (steamRefresh.trayCount), never touched: a restart empties it. `tray` null: it could not be read. */
export function steamRestartQuestion(pending: boolean, tray: number | null) {
  const kept = tray === null
    ? tr('Les notifications gardées dans Steam n’ont pas pu être lues : s’il y en a, elles seront effacées.', 'Notifications kept in Steam couldn’t be read: if there are any, they will be cleared.')
    : tray > 0 ? tr(`${tray === 1 ? 'Une notification gardée' : `${tray} notifications gardées`} dans Steam ${tray === 1 ? 'sera effacée' : 'seront effacées'} : lisez-les d’abord (bouton Steam › Notifications).`,
      `${tray === 1 ? 'One notification' : `${tray} notifications`} kept in Steam will be cleared: read ${tray === 1 ? 'it' : 'them'} first (Steam button › Notifications).`) : '';
  return {
    title: tr('Redémarrer Steam maintenant ?', 'Restart Steam now?'),
    loss: [pending ? tr('La mise à jour de Steam s’applique : l’écran reste noir une à deux minutes.', 'The Steam update installs: the screen stays black for a minute or two.')
      : tr('L’écran reste noir une minute environ.', 'The screen stays black for about a minute.'),
    ...(kept ? [kept] : []),
    tr('Un jeu, une vidéo ou un transfert en cours s’arrête.', 'Any game, video or transfer in progress will stop.')],
    confirm: tr('Redémarrer Steam', 'Restart Steam'),
  };
}

type RestartDeps = { tray?: () => number | null; ask?: (q: ReturnType<typeof steamRestartQuestion>) => Promise<boolean>;
  told?: (tray: number) => Promise<any>; restart?: () => void };
/** « Redémarrer Steam maintenant »: the tray read first and said in the question, then — only once the player answered
 * — the backend told (log, state) and Steam restarted. False when the player kept Steam running or the backend refused. */
export async function restartSteamNow(pending: boolean, d: RestartDeps = {}): Promise<boolean> {
  let tray: number | null = null;
  try { tray = (d.tray || (() => trayCount()))(); } catch { tray = null; }
  const yes = await (d.ask || ((q) => confirmDestructive(q)))(steamRestartQuestion(pending, tray)).catch(() => false);
  if (!yes) return false;
  const r = await (d.told || ((n: number) => steamRestartAsked(n)))(tray === null ? -1 : tray).catch(() => null);
  if (!r?.ok) return false;
  try { (d.restart || (() => (globalThis as any).SteamClient?.User?.StartRestart?.(false)))(); } catch { return false; }
  return true;
}

/** What waits on Steam's side, said on the Updates page: a downloaded update of Steam (applied by its next start, the
 * player choosing when), a restart of Steam due that waits, what the check after the last update found missing. */
export function SteamRows({ s }: { s: any }) {
  const pending = String(s?.steam_client?.pending || ''), st = s?.state || {};
  const due = st.steam_refresh_due && typeof st.steam_refresh_due === 'object' ? st.steam_refresh_due : null;
  const alert = st.steam_alert && typeof st.steam_alert === 'object' ? st.steam_alert : null;
  const held = !!s?.steam_held;
  const dueWords = due ? (due.why === 'heap' ? tr(`Steam devrait redémarrer : la mémoire de son interface est à ${due.heap_mb} Mo.`, `Steam should restart: its interface uses ${due.heap_mb} MB.`)
    : tr(`Steam devrait redémarrer après ${due.updates} mises à jour de plugins.`, `Steam should restart after ${due.updates} plugin updates.`)) : '';
  const dueWhy = due ? (due.held === 'tray' ? tr('Il attend : des notifications sont gardées dans Steam.', 'It waits: notifications are kept in Steam.')
    : due.held === 'client-update' ? tr('Il attend : une mise à jour de Steam attend d’être appliquée.', 'It waits: a Steam update is waiting to install.')
      : due.held === 'held' ? tr('Il attend : les mises à jour de Steam sont suspendues.', 'It waits: Steam updates are on hold.')
        : tr('Il le fera au repos.', 'It will restart at rest.')) : '';
  return <>
    {pending && <CxStatusRow tone="info" label={tr('Une mise à jour de Steam attend', 'A Steam update is waiting')}
      description={held ? heldWords() : tr('Elle s’appliquera au prochain redémarrage de Steam : choisissez le moment. En attendant, ni Steam ni la console ne redémarrent d’eux-mêmes.',
        'It will install the next time Steam restarts: choose the moment. Until then, neither Steam nor the console restarts on its own.')} />}
    {due && <CxStatusRow tone={['tray', 'client-update', 'held'].includes(due.held) ? 'warn' : 'info'} label={dueWords} description={dueWhy} />}
    {(pending || due) && !held && <PanelSectionRow><ButtonItem layout="below" onClick={() => { void restartSteamNow(!!pending); }}>{tr('Redémarrer Steam maintenant', 'Restart Steam now')}</ButtonItem></PanelSectionRow>}
    {alert && <CxStatusRow tone="warn" label={String(alert.title || tr('Steam mis à jour : à vérifier', 'Steam updated: needs a look'))} description={String(alert.body || '')} />}
  </>;
}

const askInstallRestart = () => confirmDestructive({
  title: tr('Installer et redémarrer ?', 'Install and restart?'),
  loss: [tr('La console redémarre à la fin de l’installation, après un compte à rebours d’une minute (une touche le repousse).', 'The console restarts once the install is over, after a one-minute countdown (any button puts it off).'),
    tr('Un jeu, une vidéo ou un transfert en cours s’arrête, et les notifications gardées dans Steam sont effacées.', 'Any game, video or transfer in progress will stop, and notifications kept in Steam will be cleared.')],
  confirm: tr('Installer et redémarrer', 'Install and restart'),
});

/** « Réparer »: what it does and what it leaves, asked first — never in silence. */
export const repairQuestion = () => ({
  title: tr('Réparer la dernière installation ?', 'Repair the last install?'),
  loss: [tr('Le verrou laissé par l’installation coupée est retiré, puis la console vérifie ses paquets. Rien ne s’installe à cette étape.', 'The lock left by the cut install is removed, then the console checks its packages. Nothing installs at this step.'),
    tr('Ce qui s’installait a pu rester à moitié en place : la mise à jour vous est proposée juste après.', 'What was being installed may be half in place: the update is offered right after.')],
  confirm: tr('Réparer', 'Repair'),
});

/** The button of one thing to do (updateWords.ts UpdateAct); the two that restart the console ask first, and « Réparer ». */
function ActButton({ what, c, alone, main }: { what: UpdateAct; c: ConsoleStatus; alone?: boolean; main?: boolean }) {
  const { s, act } = c;
  const does: Record<UpdateAct, [string, () => void]> = {
    restart: [tr('Redémarrer pour finir la mise à jour', 'Restart to finish the update'),
      () => { void askReboot(false, !!s.steam_client?.pending).then((yes) => { if (yes) void act(() => rebootNow(true), tr('Redémarrage…', 'Restarting…')); }); }],
    installRestart: [tr('Installer et redémarrer', 'Install and restart'),
      () => { void askInstallRestart().then((yes) => { if (yes) void act(() => installNow(true), tr('Installation lancée : la console redémarrera à la fin.', 'Install started: the console will restart when it’s done.')); }); }],
    // beside « Installer et redémarrer », what this one leaves out is in its words
    install: [alone ? tr('Installer maintenant', 'Install now') : tr('Installer sans redémarrer', 'Install without restarting'), () => { void act(() => installNow(false), tr('Mise à jour lancée.', 'Update started.')); }],
    check: [tr('Vérifier maintenant', 'Check now'), () => { void act(checkNow, tr('Vérification faite.', 'Checked.')); }],
    repair: [tr('Réparer', 'Repair'),
      () => { void confirmDestructive(repairQuestion()).then((yes) => { if (yes) void act(() => repairLock(true), tr('Verrou retiré, paquets vérifiés : la mise à jour peut reprendre.', 'Lock removed, packages checked: the update can go on.')); }); }],
  };
  const [label, run] = does[what];
  // the one thing worth doing is a button of its own on the page, not one more line; looking again is only a line
  const Shown = main && what !== 'check' ? MainButton : ButtonItem;
  return <PanelSectionRow><Shown layout="below" onClick={run}>{label}</Shown></PanelSectionRow>;
}

/** The system's updates in one sentence and one button (updateWords.ts): what the quick access panel keeps in view and
 * what the page begins with. The rest — the last check, the last install, what else can be done — is under « Détails ». */
export function SystemStatus({ c, children }: { c: ConsoleStatus; children?: ReactNode }) {
  const { s, said } = c;
  const { st, checkError, kernels, installing, pkgs, flats } = waitingParts(s);
  const u = updateState(s);
  const run = st.last_run || {}, last = summary(run);
  const alone = !kernels.length || !!s.drivers_hold;
  const resting = s.at_rest ? '' : cap(busyLabel(s.busy || ''));     // said in the sentence already: not again under it
  const idle = !pkgs.length && !flats.length && !s.reboot_due;     // nothing waits: a controller in hand explains nothing
  return <>
    <CxStatusRow tone={u.tone} label={u.label} description={u.description}
      details={u.kind === 'locked' ? <CxDetail label={tr('Pour débloquer', 'To unblock')}>{packageLockTech()}</CxDetail> : undefined} />
    {u.primary && <ActButton what={u.primary} c={c} alone={alone} main />}
    {said && <CxStatusRow tone={said.tone} label={said.text} />}
    {children}
    <CxMore title={tr('Détails', 'Details')}>
      {!installing && u.others.map((what) => <ActButton key={what} what={what} c={c} alone={alone} />)}
      <CxDetail label={tr('Dernière vérification', 'Last check')}>{[when(st.last_check), checkError ? checkErrorText[checkError] || tr('La vérification n’a pas abouti.', 'The check failed.') : ''].filter(Boolean).join(' · ')}</CxDetail>
      {run.finished && <CxDetail label={last.label}>{last.detail}</CxDetail>}
      {kernels.length > 0 && !installing && <CxDetail label={tr('Mise à jour du système', 'System update')}>{tr('Elle s’installe au repos seulement si la console peut redémarrer aussitôt ; les autres mises à jour continuent sans elle.', 'It installs at rest only when the console can restart right after; the other updates go on without it.')}</CxDetail>}
      {!(resting && (u.description.startsWith(resting) || (idle && String(s.busy || '').startsWith('input:')))) && <CxDetail label={s.at_rest ? tr('Console au repos', 'Console at rest') : cap(busyLabel(s.busy || ''))}>{s.at_rest ? tr('Une mise à jour peut se faire.', 'An update can run.') : tr('La mise à jour attend le repos.', 'The update waits until the console is at rest.')}</CxDetail>}
      <DriverRows s={s} unused />
      {st.lock_repair && !st.lock_repair.db_ok && <CxDetail label={tr('Paquets vérifiés après la réparation', 'Packages checked after the repair')}>{String(st.lock_repair.detail || '').slice(-600)}</CxDetail>}
      <CxDetail label={tr('Ce qui se met à jour ici', 'What is updated here')}>{engineText(s.system)}</CxDetail>
      {s.system?.engine === 'pacman' && <MirrorRows c={c} />}
    </CxMore>
  </>;
}

/** A server of the system's updates, in words: « À jour · 0,3 s », « Pas à jour », « Ne répond pas ». */
export function mirrorWords(r: { why: string; took?: number }): string {
  if (r.why === 'mismatch') return tr('Pas à jour (base et signature différentes)', 'Not up to date (database and signature differ)');
  if (r.why === 'behind') return tr('Pas à jour (en retard)', 'Not up to date (behind)');
  if (r.why === 'unreachable') return tr('Ne répond pas', 'Not answering');
  const s = Number(r.took) || 0;
  return `${tr('À jour', 'Up to date')} · ${s < 1 ? s.toFixed(1).replace('.', tr(',', '.')) : Math.round(s)} s`;
}

/** The button that looks at the servers, in every state: it is always there (pressed, it would otherwise go away under the
 * focus, which then rests nowhere). */
export const lookLabel = (busy: boolean, looked: boolean) => busy ? tr('Recherche des serveurs…', 'Checking the servers…')
  : looked ? tr('Examiner de nouveau les serveurs', 'Check the servers again') : tr('Choisir le serveur…', 'Choose the server…');

/** « Serveur de mises à jour »: the one each list puts first, the choice of another (the servers looked at when asked, the
 * healthiest first), and the automatic choice when the first one is not up to date. */
export function MirrorRows({ c }: { c: ConsoleStatus }) {
  const { s, act, change } = c;
  const [looked, setLooked] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const lists: any[] = Array.isArray(s?.mirrors) ? s.mirrors : [];
  const look = async () => { setBusy(true); try { setLooked(await mirrorSurvey()); } catch { setLooked({ ok: false }); } finally { setBusy(false); } };
  const pick = (list: string, template: string, name: string) => act(async () => { const r = await mirrorSet(list, template); if (r?.ok) setLooked(null); return r; },
    template === 'auto' ? tr('Les serveurs les plus sains sont en tête. Vérification faite.', 'The healthiest servers are first. Checked.') : tr(`${name} est en tête. Vérification faite.`, `${name} is first. Checked.`));
  return <>
    {lists.map((l) => <CxDetail key={l.list} label={`${tr('Serveur de mises à jour', 'Update server')} (${l.repos.join(', ')})`}>{l.first}</CxDetail>)}
    <PanelSectionRow><ToggleField label={tr('Changer de serveur s’il n’est pas à jour', 'Switch servers when one is out of date')}
      description={tr('Quand le premier serveur n’est pas à jour, la console met le plus sain en tête (la liste d’avant est gardée) et vérifie de nouveau.', 'When the first server isn’t up to date, the console puts the healthiest one first (the previous list is kept) and checks again.')}
      checked={!!s?.settings?.mirror_auto} onChange={(v) => change({ mirror_auto: v })} /></PanelSectionRow>
    {/* the button stays where it is once the servers are listed: the focus is never left on a row that went away */}
    <PanelSectionRow><ButtonItem layout="below" disabled={busy} onClick={() => { void look(); }}>{lookLabel(busy, !!looked)}</ButtonItem></PanelSectionRow>
    {looked && !looked.ok && <CxStatusRow tone="warn" label={tr('Les serveurs n’ont pas pu être examinés.', 'The servers couldn’t be checked.')} />}
    {looked?.ok && <>
      <PanelSectionRow><ButtonItem layout="below" onClick={() => { void pick('', 'auto', ''); }}>{tr('Mettre les plus sains en tête', 'Put the healthiest first')}</ButtonItem></PanelSectionRow>
      {(looked.lists || []).map((l: any) => (l.rows || []).map((r: any) => <PanelSectionRow key={`${l.list} ${r.template}`}>
        <ButtonItem layout="below" disabled={r.template === l.first_template} description={`${l.repos.join(', ')} · ${mirrorWords(r)}`}
          onClick={() => { void pick(l.list, r.template, r.host); }}>{r.template === l.first_template ? tr(`${r.host} (en tête)`, `${r.host} (first)`) : r.host}</ButtonItem>
      </PanelSectionRow>))}
    </>}
  </>;
}

/** The controllers' drivers missing from the system in use, or from the one a restart brings: said once — in view when the
 * console uses the driver, under « Détails » (`unused`) when there is nothing to do. */
export function DriverRows({ s, unused }: { s: any; unused?: boolean }) {
  const st = s?.state || {};
  const rows = driverLines(st).rows.filter((r) => (r.tone !== 'warn') === !!unused);
  if (unused) return <>{rows.map((r) => <CxDetail key={r.key} label={r.label}>{r.description}</CxDetail>)}</>;
  return <>
    {rows.map((r) => <CxStatusRow key={r.key} tone={r.tone} label={r.label} description={r.description} />)}
    {st.dkms_missing?.error && <CxStatusRow tone="warn" label={tr('L’état des pilotes n’a pas pu être lu', 'The drivers’ state couldn’t be read')}
      description={tr('La console ne redémarrera pas d’elle-même.', 'The console won’t restart on its own.')} />}
  </>;
}

/**Why the two restarts are off while Steam's own update is held (the backend's `steam_held`). */
export const heldWords = () => tr('Suspendu : mise à jour de Steam en attente. Ni Steam ni la console ne redémarrent d’eux-mêmes.',
  'Paused: a Steam update is on hold. Neither Steam nor the console will restart on its own.');

/** A restart decided by the console waits while Steam's tray holds notifications (a restart would empty it). */
export const trayWords = () => tr('En attente : des notifications sont gardées dans Steam, un redémarrage les effacerait. « Redémarrer pour finir la mise à jour » reste possible.',
  'Waiting: notifications are kept in Steam, and a restart would clear them. “Restart to finish the update” still works.');
/** The reboot after a system update waits while a new version of Steam's client is downloaded and not applied. */
export const clientRebootWords = () => tr('En attente : une mise à jour de Steam attend, et ce redémarrage l’appliquerait sans personne devant l’écran. Les deux boutons de redémarrage restent possibles.',
  'Waiting: a Steam update is waiting, and this restart would install it with nobody in front of the screen. Both restart buttons still work.');
/** steam_refresh waits while a new version of Steam's client is downloaded and not applied. */
export const clientWaitWords = () => tr('En attente : une nouvelle version de Steam est prête. Elle s’appliquera au prochain démarrage de Steam, pas pendant le repos.',
  'Waiting: a new Steam version is ready. It applies the next time Steam starts, not during rest.');

/** The system's updates in full: the welcome, the state, the automatic part, ConsoleDeck's own updates, the log. */
export function MaintenanceBody({ c, updatesTitle, onUpdates }: { c: ConsoleStatus; updatesTitle: string; onUpdates?: () => void }) {
  const { s, change } = c;
  const { set, sys, st } = waitingParts(s);
  const hook = s.hook || {};
  const welcome = !set.auto_install && !set.auto_reboot && !set.sleep_maintenance && !set.welcomed;
  const held = !!s.steam_held;
  const rebootDesc = sys.engine === 'pacman' ? tr('Après une mise à jour du cœur du système, des pilotes graphiques ou de Steam.', 'After an update to the system core, the graphics drivers or Steam.')
    : sys.engine === 'rpm-ostree' ? tr('Après chaque nouvelle version du système.', 'After each new system version.')
      : tr('Quand une mise à jour l’exige.', 'When an update needs it.');
  const sleepIssue = set.sleep_maintenance && s.sleep_by !== 'bc250-sleep' && hook.ok === false ? tr('Le réveil à l’heure d’entretien n’a pas pu être préparé.', 'The wake-up for the maintenance hour couldn’t be set.')
    : set.sleep_maintenance && s.rtc === false ? tr('Cette console ne sait pas se réveiller seule à une heure donnée.', 'This console can’t wake itself up at a set time.') : '';
  return <>
    {welcome && <PanelSection title={tr('Bienvenue', 'Welcome')}>
      <PanelSectionRow><Field focusable={false} description={<>
        <div>{tr('Pour l’instant, la console vérifie seulement s’il y a des mises à jour : rien ne s’installe ni ne redémarre tout seul.', 'For now the console only checks for updates; nothing installs or restarts on its own.')}</div>
        <div style={{ marginTop: 6 }}>{tr(`• Installer au repos : sans jeu, sans manette touchée depuis ${set.idle_minutes} min.`, `• Install at rest: no game running and the controller untouched for ${set.idle_minutes} min.`)}</div>
        <div>{`• ${tr('Redémarrer au repos', 'Restart at rest')}${colon}${rebootDesc.charAt(0).toLowerCase()}${rebootDesc.slice(1)}`}</div>
        <div>{tr(`• Entretien pendant le sommeil : réveil à ${clockHour(set.maintenance_hour)}, mise à jour, retour au sommeil (plus bas).`, `• Maintenance while asleep: wakes at ${clockHour(set.maintenance_hour)}, updates, then goes back to sleep (below).`)}</div>
      </>} /></PanelSectionRow>
      <PanelSectionRow><ButtonItem layout="below" onClick={() => change({ auto_install: true, auto_reboot: true })}>{tr('Installer et redémarrer au repos', 'Install and restart at rest')}</ButtonItem></PanelSectionRow>
      <PanelSectionRow><ButtonItem layout="below" onClick={() => change({ welcomed: true })}>{tr('Garder le manuel', 'Keep it manual')}</ButtonItem></PanelSectionRow>
    </PanelSection>}
    <PanelSection title={tr('Système', 'System')}>
      <SystemStatus c={c}>
        <SteamRows s={s} />
        <DriverRows s={s} />
      </SystemStatus>
    </PanelSection>
    <PanelSection title={tr('Automatique', 'Automatic')}>
      <PanelSectionRow><ToggleField label={tr('Installer au repos', 'Install at rest')} description={tr(`Sans jeu ni manette touchée depuis ${set.idle_minutes} min, sans téléchargement en cours.`, `No game running, controller untouched for ${set.idle_minutes} min, no download in progress.`)} checked={!!set.auto_install} onChange={(v) => change({ auto_install: v })} /></PanelSectionRow>
      <PanelSectionRow><DropdownItem label={tr('Vérifier toutes les', 'Check every')} rgOptions={[1, 3, 6, 12, 24].map(h => ({ data: h, label: tr(`${h} h`, h === 1 ? '1 hour' : `${h} hours`) }))} selectedOption={set.interval_hours} onChange={(o) => change({ interval_hours: o.data })} /></PanelSectionRow>
      <PanelSectionRow><DropdownItem label={tr('Repos demandé', 'Rest required')} rgOptions={[15, 30, 60, 120].map(m => ({ data: m, label: `${m} min` }))} selectedOption={set.idle_minutes} onChange={(o) => change({ idle_minutes: o.data })} /></PanelSectionRow>
      {/*While Steam's update is held (steam.cfg, the user's hold), neither restart is done: said here */}
      <PanelSectionRow><ToggleField label={tr('Redémarrer au repos si nécessaire', 'Restart at rest when needed')} description={held ? heldWords() : s.reboot_due && s.steam_client?.pending ? `${rebootDesc} ${clientRebootWords()}` : st.busy_wait === 'tray' ? `${rebootDesc} ${trayWords()}` : rebootDesc}
        disabled={held} checked={!held && !!set.auto_reboot} onChange={(v) => change({ auto_reboot: v })} /></PanelSectionRow>
      <PanelSectionRow><ToggleField label={tr('Relancer Steam au repos si besoin', 'Restart Steam at rest when needed')}
        description={held ? heldWords() : st.steam_refresh_wait || s.steam_client?.pending ? clientWaitWords() : tr('Quand la mémoire de son interface déborde après beaucoup de mises à jour de plugins. Jamais pendant un jeu, un téléchargement, une vidéo ou une session à distance, ni quand des notifications attendent dans Steam.',
          'When its interface uses too much memory after many plugin updates. Never during a game, a download, a video or a remote session, nor while notifications wait in Steam.')}
        disabled={held} checked={!held && set.steam_refresh !== false} onChange={(v) => change({ steam_refresh: v })} /></PanelSectionRow>
      <PanelSectionRow><ToggleField label={tr('Applications aussi', 'Apps too')} description={tr('Les applications installées à côté de Steam (navigateur, émulateurs…).', 'Apps installed alongside Steam (browser, emulators…).')} checked={!!set.flatpaks} onChange={(v) => change({ flatpaks: v })} /></PanelSectionRow>
      <PanelSectionRow><ToggleField label={tr('Entretien pendant le sommeil', 'Maintenance while asleep')} description={tr(`Réveil à ${clockHour(set.maintenance_hour)}, mise à jour, puis retour au sommeil si personne n’y touche.`, `Wakes at ${clockHour(set.maintenance_hour)}, updates, then goes back to sleep if nobody touches it.`)
        + (set.no_suspend !== false ? ` ${tr('Sans effet tant que « Empêcher la mise en veille » est actif (Repos).', 'No effect while “Prevent sleep” is on (Rest).')}`
          : set.sleep_maintenance ? ` ${tr('Prochain', 'Next')}${colon}${when(s.next_maintenance)}.` : '')} disabled={set.no_suspend !== false && !set.sleep_maintenance} checked={!!set.sleep_maintenance} onChange={(v) => change({ sleep_maintenance: v })} /></PanelSectionRow>
      {sleepIssue && <CxStatusRow tone="warn" label={sleepIssue} />}
      <PanelSectionRow><DropdownItem label={tr('Heure d’entretien', 'Maintenance hour')} rgOptions={[1, 2, 3, 4, 5, 6].map(h => ({ data: h, label: clockHour(h) }))} selectedOption={set.maintenance_hour} onChange={(o) => change({ maintenance_hour: o.data })} /></PanelSectionRow>
    </PanelSection>
    {onUpdates && <UpdatesPanelSection title={updatesTitle} onSettings={onUpdates} />}
    <PanelSection><PanelSectionRow><ButtonItem layout="below" onClick={openLog}>{tr('Journal de la dernière mise à jour', 'Log of the last update')}</ButtonItem></PanelSectionRow></PanelSection>
  </>;
}

/** « Réveil par le réseau »: the switch, or why it is not offered. */
export function WakeSection({ c }: { c: ConsoleStatus }) {
  const w = c.s?.wol || {};
  return <PanelSection title={tr('Réveil par le réseau', 'Wake on LAN')}>
    {w.available && w.settable !== false
      ? <PanelSectionRow><ToggleField label={tr('Réveil par le réseau', 'Wake on LAN')} description={w.enabled ? tr('Un téléphone ou un ordinateur peut allumer la console depuis le réseau. Depuis l’arrêt complet, la carte mère doit aussi l’autoriser.', 'A phone or computer can turn the console on over the network. From a full shutdown, the motherboard must support it too.') : tr('Désactivé : la console ignore les demandes de réveil.', 'Off: the console ignores wake-up requests.')}
        checked={!!w.enabled} onChange={(v) => c.act(() => setWakeOnLan(v), v ? tr('Réveil par le réseau activé.', 'Wake on LAN on.') : tr('Réveil par le réseau désactivé.', 'Wake on LAN off.'))} /></PanelSectionRow>
      : <CxStatusRow tone="warn" label={tr('Réveil par le réseau indisponible', 'Wake on LAN unavailable')} description={wolReason(w)} />}
  </PanelSection>;
}

/** The technical words, one press away. */
/** The client and Decky's DFL, then what steamInternals found this load and how (global, export, scope, alias, none):
 * what to look at first when an update of Steam's client breaks a page. */
export function internalsTech(): string {
  try {
    const found = Object.entries(status()).map(([k, f]) => `${k} ${f.via}`).join(', ');
    return `${clientKind()} · DFL ${deckyDfl() || '—'}${found ? ` · ${found}` : ''}`;
  } catch { return '—'; }
}

export function TechDetails({ c }: { c: ConsoleStatus }) {
  const { s } = c;
  const { st, set, sys, flatsSystem, flatsUser, pkgs, checkError } = waitingParts(s);
  const lines = driverLines(st), drivers = [...lines.rows.map((r) => r.key), ...lines.other];
  const run = st.last_run || {}, w = s.wol || {}, hook = s.hook || {};
  const tech = { pending: pendingTech(sys, pkgs, flatsSystem, flatsUser), run: run.finished ? lastRunTech(run) : '', wol: wolTech(w), sleep: sleepTech(s, set, hook) };
  return <CxMore title={tr('Détails techniques', 'Technical details')}>
    <CxDetail label={tr('Système', 'System')}>{systemTech(sys, s.kernel)} · {engineTech(sys)}</CxDetail>
    <CxDetail label={tr('En attente', 'Pending')}>{tech.pending}</CxDetail>
    {checkError && <CxDetail label={tr('Vérification', 'Check')}>{checkErrorTech(checkError)}</CxDetail>}
    {drivers.length > 0 && <CxDetail label={tr('Pilotes absents (DKMS)', 'Missing drivers (DKMS)')}>{drivers.join(', ')}</CxDetail>}
    {tech.run && <CxDetail label={tr('Dernière mise à jour', 'Last update')}>{tech.run}</CxDetail>}
    {tech.wol && <CxDetail label={tr('Réseau', 'Network')}>{tech.wol}</CxDetail>}
    {st.last_stop && <CxDetail label={tr('Dernier arrêt inattendu', 'Last unexpected shutdown')}>{stopTech(st.last_stop)}</CxDetail>}
    {tech.sleep && <CxDetail label={tr('Sommeil', 'Sleep')}>{tech.sleep}</CxDetail>}
    <CxDetail label={tr('Internes de Steam', 'Steam internals')}>{internalsTech()}</CxDetail>
    <CxDetail label={tr('Version des paramètres', 'Settings version')}>{s.version}</CxDetail>
  </CxMore>;
}

/** The state not read yet, or the backend silent. */
export function StatusWaiting({ c }: { c: ConsoleStatus }) {
  return c.failed
    ? <CxStatusRow tone="error" label={tr('Les paramètres de la console ne répondent pas.', 'The console settings aren’t responding.')} description={tr('Nouvel essai dans 15 s.', 'Trying again in 15 s.')} details={<CxDetail label={tr('Erreur', 'Error')}>{c.failed}</CxDetail>} />
    : <CxBusy label={tr('Lecture de l’état…', 'Reading the state…')} />;
}
