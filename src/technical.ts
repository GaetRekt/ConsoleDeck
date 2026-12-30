// the technical words (pacman, rpm-ostree, Flatpak, RTC, ethtool, kernel…; never an address of the console) live here, and the panel
// shows them only under « Détails techniques ». The panel itself speaks of the system, the applications and waking by the
// network (index.tsx); a test keeps these words out of its sentences.
import { colon, packages, tr, when } from './i18n';

// What updates the system here, from /etc/os-release (backend system.py).
export const SYSTEM_ENGINES = ['pacman', 'rpm-ostree'];
export function engineTech(sys: any): string {
  switch (sys?.engine) {
    case 'pacman': return tr('Paquets du système par pacman, Flatpak à part.', 'System packages through pacman, Flatpak beside.');
    case 'rpm-ostree': return tr('Image du système par rpm-ostree : chaque mise à jour se termine par un redémarrage.', 'System image through rpm-ostree: every update ends with a restart.');
    case 'steamos': return tr('Système mis à jour par SteamOS ; la console s’occupe des Flatpak.', 'System updated by SteamOS; the console looks after the Flatpaks.');
    default: return tr(`Moteur de mise à jour non pris en charge sur ${sys?.name || 'ce système'}`, `No supported update engine on ${sys?.name || 'this system'}`)
      + (sys?.note === 'read_only' ? tr(' (système en lecture seule)', ' (read-only system)') : '') + tr(' ; Flatpak seulement.', '; Flatpak only.');
  }
}

// The steps of an update, as the backend names them (updates.py).
const STEP: Record<string, string> = { pacman: 'pacman', 'rpm-ostree': 'rpm-ostree', 'flatpak-system': 'Flatpak (system)', 'flatpak-user': 'Flatpak (--user)' };
export const stepsTech = (names: string[] = []) => names.map((n) => STEP[n] || n).join(', ');

// The check's error codes (the backend stores a code: the sentence follows a later change of Steam's language).
const CHECK: Record<string, string> = {
  repos_unreachable: tr('Les dépôts ne répondent pas (réseau ou miroirs).', 'The repositories do not answer (network or mirrors).'),
  mirror_stale: tr('Signature de la base refusée par pacman : le premier miroir sert une base et une signature qui ne vont pas ensemble.', 'pacman refused the database signature: the first mirror serves a database and a signature that don’t match.'),
  checkupdates_missing: tr('checkupdates manque : installer le paquet pacman-contrib.', 'checkupdates is missing: install the pacman-contrib package.'),
  check_failed: tr('rpm-ostree n’a pas pu vérifier (réseau ou registre).', 'rpm-ostree could not check (network or registry).'),
};
export const checkErrorTech = (code: string) => CHECK[code] || code;

// The system's package manager left its lock behind (a power cut during an install): what takes it away, by hand.
export const packageLockTech = () => tr('Mode bureau, dans un terminal : sudo rm /var/lib/pacman/db.lck puis sudo pacman -Syu.', 'Desktop mode, in a terminal: sudo rm /var/lib/pacman/db.lck then sudo pacman -Syu.');

// What waits, counted the technical way: packages (or the new image) and the two Flatpak installations.
export function pendingTech(sys: any, pkgs: any[], flatsSystem: any[], flatsUser: any[]): string {
  const system = sys?.engine === 'rpm-ostree' ? (pkgs.length ? `rpm-ostree${colon}${pkgs[0]?.new || tr('nouvelle image', 'new image')}` : '')
    : SYSTEM_ENGINES.includes(sys?.engine) ? `pacman${colon}${packages(pkgs.length)}` : '';
  const flat = `Flatpak${colon}${tr(`${flatsSystem.length} du système, ${flatsUser.length} de l’utilisateur (--user)`, `${flatsSystem.length} system, ${flatsUser.length} user (--user)`)}`;
  return [system, flat].filter(Boolean).join(' · ');
}

// The last update, when it did not go all well.
export function lastRunTech(run: any): string {
  if (run.result === 'success') return run.cleanup_failed?.length ? `flatpak uninstall --unused${colon}${stepsTech(run.cleanup_failed)}` : '';
  return run.failed?.length ? `${tr('En échec', 'Failed')}${colon}${stepsTech(run.failed)}` : `${tr('Code de sortie', 'Exit code')} ${run.code ?? '?'}`;
}

// Waking by the network, in words: no address of the console in the hub, not even
// here — no card name, no MAC address, no IP; the state is said (« disponible », on or off), and why it is not offered.
export function wolTech(w: any): string {
  if (w?.available && w.settable !== false) {
    return w.enabled ? tr('Réveil par le réseau disponible et activé : la console répond au paquet magique reçu par le câble.', 'Wake on LAN available and on: the console answers the magic packet received through the cable.')
      : tr('Réveil par le réseau disponible, désactivé pour l’instant.', 'Wake on LAN available, off for now.');
  }
  return ({
    no_wired: tr('Aucune connexion filaire active.', 'No active wired connection.'),
    no_magic: tr('La carte réseau ne sait pas se réveiller par paquet magique (ethtool).', 'The network card cannot wake on a magic packet (ethtool).'),
    no_tool: tr('Ni NetworkManager ni ethtool ne peuvent régler la carte réseau (connexion gérée par un autre service, systemd-networkd par exemple).',
      'Neither NetworkManager nor ethtool can set the network card (the connection is handled by another service, systemd-networkd for instance).'),
  } as Record<string, string>)[w?.reason] || (w?.reason || w?.available === false ? tr('Réveil par le réseau indisponible.', 'Wake on LAN unavailable.') : '');
}

// The wake-up at the maintenance hour: who puts the console to sleep, and what stands in the way.
export function sleepTech(s: any, set: any, hook: any): string {
  return [
    s.sleep_by === 'bc250-sleep' ? tr('Veille de bc250-sleep (fichier d’alarme).', 'bc250-sleep’s sleep (alarm file).') : '',
    set.sleep_maintenance && s.sleep_by !== 'bc250-sleep' && hook.ok === false ? `${tr('Crochet de veille', 'Sleep hook')}${colon}${hook.error || '?'}` : '',
    set.sleep_maintenance && s.rtc === false ? tr('Aucune horloge RTC (/sys/class/rtc/rtc0/wakealarm).', 'No RTC clock (/sys/class/rtc/rtc0/wakealarm).') : '',
  ].filter(Boolean).join(' ');
}

export const systemTech = (sys: any, kernel: string) => `${sys?.name ? `${sys.name}${sys.version ? ` ${sys.version}` : ''} · ` : ''}${tr('Noyau', 'Kernel')} ${kernel}`;

// The last run that ended without a shutdown: when, how hot, what the processor told the kernel (its own words, in
// English), and where the end of its journal is kept.
export function stopTech(stop: any): string {
  return [stop.at ? when(stop.at) : tr('heure inconnue', 'time unknown'), stop.temp ? `${stop.temp}\u00a0°C` : '',
    stop.reason ? `${tr('raison donnée par le processeur', 'reason given by the processor')}${colon}${stop.reason}` : tr('aucune raison donnée', 'no reason given'), stop.log || ''].filter(Boolean).join(' · ');
}
