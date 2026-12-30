// The Updates page in one sentence: what the state of the updates means for the player, and the one button worth
// pressing now. Pure (the backend's state in, words out): the page, the quick access panel and the end-of-install
// notification say the same thing because they read it here.
import { apps, cap, colon, systemUpdates, tr, when } from './i18n';
import { SYSTEM_ENGINES } from './technical';

export type UpdateAct = 'restart' | 'installRestart' | 'install' | 'check' | 'repair';
export type UpdateState = { kind: string; tone: 'ok' | 'info' | 'warn' | 'error' | 'busy'; label: string; description: string;
  /** The one button in view, null when there is nothing to press (busy). */
  primary: UpdateAct | null;
  /** The other things that can be done now, under « Détails ». */
  others: UpdateAct[] };

/** A package that replaces the running kernel (updates.is_kernel on the backend): it waits for a restart that can follow. */
export const isKernel = (name: string) => /^linux(-[\w.+-]+)?$/.test(name) && !/^linux-(firmware|api-headers|tools|docs|headers-meta)[\w.+-]*$/.test(name);

const busyText: Record<string, string> = { game: tr('un jeu est lancé', 'a game is running'),
  'package-manager': tr('le système installe déjà quelque chose', 'the system is already installing something'),
  'package-lock': tr('la dernière installation a été interrompue', 'the last install was cut short'),
  transfer: tr('un téléchargement ou une installation est en cours', 'a download or an install is running') };
/** Why the console is not at rest, in words: « console utilisée il y a 3 min ». */
export const busyLabel = (why: string) => {
  // a program holds the « idle » lock (MediaDeck playing, NovaHome in a call…)
  if (why.startsWith('in-use:')) return tr(`la console sert (${why.slice(7)})`, `the console is in use (${why.slice(7)})`);
  if (!why.startsWith('input:')) return busyText[why] || why || tr('console utilisée', 'console in use');
  const min = Math.round(Number(why.slice(6)) / 60);
  return min < 1 ? tr('console utilisée à l’instant', 'console used just now') : tr(`console utilisée il y a ${min} min`, `console used ${min} min ago`);
};

/** What waits, as the page needs it. */
export function waitingParts(s: any) {
  const st = s?.state || {}, set = s?.settings || {}, sys = s?.system || {};
  // Flatpaks of the system installation and of the console's user (--user); the total shows, the detail splits.
  const flatsSystem = set.flatpaks ? st.flatpaks || [] : [], flatsUser = set.flatpaks ? st.flatpaks_user || [] : [];
  const pkgs = st.packages || [], flats = [...flatsSystem, ...flatsUser];
  const hasSystem = SYSTEM_ENGINES.includes(sys.engine);
  const installing = s?.unit?.active === 'active' || s?.unit?.active === 'activating';
  const kernels = sys.engine === 'pacman' ? pkgs.map((p: any) => String(p?.name || '')).filter(isKernel) : [];
  const system = !hasSystem || !pkgs.length ? '' : sys.engine === 'rpm-ostree' ? tr('nouvelle version du système', 'new system version') : systemUpdates(pkgs.length);
  const checkError = st.check_error && hasSystem ? String(st.check_error) : '';
  return { st, set, sys, flatsSystem, flatsUser, pkgs, flats, installing, kernels, system, checkError };
}

/** « Firefox à mettre à jour », « 2 applications à mettre à jour », « 3 mises à jour du système et 2 applications à installer »; '' when nothing waits. */
export function waitingWords(system: string, flats: number, name = ''): string {
  if (!system && flats === 1 && name) return tr(`${name} à mettre à jour`, `Update available for ${name}`);
  if (!system) return flats ? tr(`${apps(flats)} à mettre à jour`, `${apps(flats)} to update`) : '';
  return cap(flats ? tr(`${system} et ${apps(flats)} à installer`, `${system} and ${apps(flats)} to install`) : tr(`${system} à installer`, `${system} to install`));
}

/** A check that failed, in a sentence: the first server not up to date (its database and its signature do not match: it has
 * not caught up yet) is said as such — nothing is wrong with the console. */
const unchecked = (code = '') => code === 'mirror_stale' ? tr('Le serveur de mises à jour n’est pas à jour', 'The update server isn’t up to date')
  : tr('Le système n’a pas pu être vérifié', 'The system couldn’t be checked');
const both = (a: string, b: string) => `${a}. ${b}.`;

/** When the console tries a failed check again: « Nouvel essai aujourd’hui à 19:32 ». */
export function retryWords(next: number, now = Date.now() / 1000): string {
  return next > now + 60 ? tr(`Nouvel essai ${when(next)}, console allumée et sans jeu.`, `Trying again ${when(next)}, with the console on and no game running.`)
    : next ? tr('Nouvel essai dans un instant.', 'Trying again in a moment.') : tr('Nouvel essai quand vous voulez.', 'Try again whenever you like.');
}

export function updateState(s: any, now = Date.now() / 1000): UpdateState {
  const { st, set, flats, pkgs, installing, kernels, system, checkError } = waitingParts(s);
  const held = !!s?.steam_held, stuck = !!s?.drivers_hold, run = st.last_run || {};
  const waits = waitingWords(system, flats.length, String(st.flatpak_name || ''));
  const lastCheck = `${tr('Dernière vérification', 'Last check')}${colon}${when(st.last_check)}`;
  const locked = s?.package_lock === 'package-lock';
  const can: UpdateAct[] = [];
  if (locked) can.push('repair');
  if (s?.reboot_due && !held) can.push('restart');
  if (kernels.length && !stuck && !locked) can.push('installRestart');
  if (flats.length || (pkgs.length > kernels.length && !locked)) can.push('install');
  can.push('check');
  const is = (kind: string, tone: UpdateState['tone'], label: string, description: string, primary: UpdateAct | null = can[0]): UpdateState =>
    ({ kind, tone, label, description, primary, others: can.filter((x) => x !== primary) });
  const none = (kind: string, label: string, description: string): UpdateState => ({ kind, tone: 'busy', label, description, primary: null, others: [] });

  if (installing) return none('installing', tr('Mise à jour en cours', 'Update running'), tr('La console ne se mettra pas en veille avant la fin.', 'The console won’t sleep until it’s done.'));
  if (s?.checking) return none('checking', tr('Recherche de mises à jour…', 'Looking for updates…'), lastCheck);
  if (locked) return is('locked', 'warn', tr('La dernière installation a été interrompue', 'The last install was cut short'),
    tr('Les mises à jour du système attendent : cette installation a laissé un verrou. « Réparer » le retire, après votre accord, et vérifie les paquets.',
      'System updates are waiting: that install left a lock behind. “Repair” removes it, once you agree, and checks the packages.'), 'repair');
  if (s?.reboot_due) {
    const also = waits ? ` ${both(waits, tr('Cela peut attendre après le redémarrage', 'That can wait until after the restart')).trim()}` : '';
    const label = tr('Un redémarrage finira la mise à jour', 'A restart will finish the update');
    if (held) return is('restart', 'info', label, tr('Suspendu tant qu’une mise à jour de Steam est en attente : un redémarrage pourrait l’appliquer.', 'Paused while a Steam update is on hold, since a restart could install it.'));
    if (stuck) return is('restart', 'warn', label, tr('Un pilote n’est pas prêt : la console ne redémarre pas d’elle-même.', 'A driver isn’t ready: the console won’t restart on its own.'), can.includes('install') ? 'install' : 'check');
    return is('restart', 'info', label, (set.auto_reboot ? tr('La console le fera au repos, ou maintenant si vous le voulez.', 'The console will do it at rest, or now if you want.') : tr('Choisissez le moment.', 'Choose the moment.')) + also);
  }
  const failed = !!run.finished && run.result === 'failed' && !!waits;
  const byItself = !set.auto_install ? ''
    : st.blocked ? tr('La console réessaiera après la prochaine vérification.', 'The console will try again after the next check.')
      : s?.at_rest && st.busy_wait === 'steam-download' ? tr('Steam télécharge : l’installation attendra la fin.', 'Steam is downloading: the install will wait until it’s done.')
      : s?.at_rest ? tr('La console est au repos : l’installation va commencer.', 'The console is at rest: the install is about to start.')
        : `${cap(busyLabel(String(s?.busy || '')))}${colon}${tr('l’installation attend le repos.', 'the install waits until the console is at rest.')}`;
  if (failed) return is('failed', 'error', tr('La dernière mise à jour n’a pas abouti', 'The last update didn’t finish'), [both(waits, tr('Le journal, plus bas, dit pourquoi', 'The log, further down, says why')), byItself].filter(Boolean).join(' '));
  if (kernels.length) return is('kernel', 'info', checkError ? both(tr('Mise à jour du système prête', 'System update ready'), tr('La dernière vérification a échoué', 'The last check failed')) : tr('Mise à jour du système prête · redémarrage nécessaire', 'System update ready · restart needed'),
    st.kernel_wait?.why ? `${tr('En attente', 'Waiting')}${colon}${kernelWaitWords(String(st.kernel_wait.why))}` : byItself);
  if (waits) return is('waiting', 'info', checkError ? both(waits, unchecked(checkError)) : waits, byItself || lastCheck);
  if (checkError) return is('unchecked', 'info', unchecked(checkError), checkError === 'checkupdates_missing'
    ? tr('Un outil nécessaire à la vérification manque : voir les détails techniques.', 'A tool needed for the check is missing: see the technical details.')
    : checkError === 'mirror_stale' ? `${retryWords(Number(s?.next_check) || 0, now)} ${tr('Un autre serveur peut être choisi sous « Détails ».', 'Another server can be chosen under “Details”.')}`
      : retryWords(Number(s?.next_check) || 0, now));
  return is('ok', 'ok', s?.steam_client?.pending ? tr('Le système et les applications sont à jour', 'The system and the applications are up to date') : tr('Tout est à jour', 'Everything is up to date'), lastCheck);
}

/** Why the system's update (a new kernel) waits: the backend's `kernel_wait.why`, in the player's words. */
export function kernelWaitWords(why: string): string {
  const w: Record<string, string> = {
    'auto-reboot-off': tr('« Redémarrer au repos » est coupé : choisissez le moment.', '“Restart at rest” is off: choose the moment.'),
    tray: tr('des notifications sont gardées dans Steam, un redémarrage les effacerait.', 'notifications are kept in Steam, and a restart would clear them.'),
    'client-update': tr('une mise à jour de Steam attend, ce redémarrage l’appliquerait.', 'a Steam update is waiting, and this restart would install it.'),
    held: tr('les mises à jour de Steam sont suspendues.', 'Steam updates are on hold.'),
    'put-off': tr('le redémarrage a été repoussé.', 'the restart was put off.'),
    dkms: tr('des pilotes ne sont pas prêts.', 'some drivers aren’t ready.'),
    'no-answer': tr('l’écran n’a pas répondu.', 'the screen didn’t answer.'),
  };
  return w[why] || tr('la console sert.', 'the console is in use.');
}

/** The end of an install, in the notification: the same conclusion as the page. */
export function installedWords(d: { reboot?: boolean; left?: number; unchecked?: boolean }): string {
  if (d.reboot) return tr('Un redémarrage finira la mise à jour (au repos, ou depuis Paramètres de la console › Mises à jour).', 'A restart will finish the update (at rest, or from Console settings › Updates).');
  if (d.left) return tr('Le reste attend : voir Paramètres de la console › Mises à jour.', 'The rest is waiting: see Console settings › Updates.');
  if (d.unchecked) return `${unchecked()}${colon}${tr('nouvel essai plus tard.', 'trying again later.')}`;
  return tr('Rien d’autre à faire.', 'Nothing else to do.');
}

const DEVICE: Record<string, () => string> = {
  xone: () => tr('L’adaptateur sans fil Xbox', 'The Xbox wireless adapter'),
  'hid-xpadneo': () => tr('Une manette Xbox en Bluetooth', 'An Xbox controller over Bluetooth'),
  'xpad-noone': () => tr('Une manette USB de type Xbox 360', 'An Xbox 360 style USB controller'),
};
/** The controllers' drivers missing, one calm line each: for the system in use, else for the one a restart brings.
 * A warning only when the console uses the driver. `other`: the drivers without a name for the player (technical). */
export function driverLines(st: any): { rows: { key: string; tone: 'info' | 'warn'; label: string; description: string }[]; other: string[] } {
  const here = st?.drivers_here && typeof st.drivers_here === 'object' ? st.drivers_here : {};
  const next = st?.dkms_missing && typeof st.dkms_missing === 'object' ? st.dkms_missing : {};
  const now: string[] = (here.modules || []).map(String), later: string[] = [...new Set<string>((Object.values(next.kernels || {}).flat() as any[]).map(String))].filter((m) => !now.includes(m));
  const usedNow: string[] = here.used || [], usedLater: string[] = next.used || later;
  const row = (m: string, used: boolean, inUse: boolean) => ({ key: m, tone: used ? 'warn' as const : 'info' as const,
    label: inUse ? tr(`${DEVICE[m]()} ne marchera pas avec cette version du système`, `${DEVICE[m]()} won’t work with this system version`)
      : tr(`${DEVICE[m]()} ne marchera pas avec la prochaine version du système`, `${DEVICE[m]()} won’t work with the next system version`),
    description: used ? tr('Son pilote n’est pas prêt. Les autres manettes marchent.', 'Its driver isn’t ready. Other controllers work.')
      : tr('Son pilote n’est pas prêt. Cette console ne s’en sert pas : rien à faire.', 'Its driver isn’t ready. This console doesn’t use it: nothing to do.') });
  return { rows: [...now.filter((m) => DEVICE[m]).map((m) => row(m, usedNow.includes(m), true)), ...later.filter((m) => DEVICE[m]).map((m) => row(m, usedLater.includes(m), false))],
    other: [...now, ...later].filter((m) => !DEVICE[m]) };
}
