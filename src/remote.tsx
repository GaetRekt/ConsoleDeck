/* The web remote, on the console's side: the commands the backend passes on (a button, a game to launch or to quit, a line
 * of text), what it asks for the phone's page (the recent games, what the console does now), and the panel's section — the
 * switch, « Associer un téléphone » (the address, the code and its QR, a phone accepted only while it is open), the phones.
 * The same address is the phone portal: the pages the other plugins offer the phone are listed there too
 * (phoneportal.py); the panel names them, never their addresses. */
import { useEffect, useRef, useState } from 'react';
import { Navigation, classMap, getFocusNavController, modules } from '@decky/ui';
import { callable } from '@decky/api';
import { ButtonItem, CxDetail, CxMore, CxStatusRow, DropdownItem, Field, PanelSection, PanelSectionRow, ToggleField } from './ui/dual';
import { useShown } from './shown';
import { confirmDestructive, cx } from './ui/console';
import { tr } from './i18n';
import { steamDocuments } from './prefs';
import { press } from './remoteInput';
import { qrMatrix, qrPath } from './qr';
import { saverShown, wakeFound, wakeSteam, watchSaver } from './steamWake';
import { mainWindow, screensaverService } from './ui/steamInternals';
import { noteRemoteUse } from './remoteIdle';
import { consoleNow, gameOnScreen, listenToGameDeck, quitGame } from './remoteNow';
import { openField, writeText } from './remoteText';
import { remoteWords } from './placeWords';

/** The plugins Decky runs now, by name. */
const runningNames = (): string[] => { try { return ((globalThis as any).DeckyPluginLoader?.plugins || []).map((p: any) => String(p?.name || '')).filter(Boolean); } catch { return []; } };

const remoteRecent = callable<[any[]], any>('remote_recent');
const getRemote = callable<[], any>('get_remote');
const remoteWoke = callable<[number, boolean], any>('remote_woke');
const remoteWakeKey = callable<[], any>('remote_wake_key');
const remoteAnswer = callable<[number, any], any>('remote_answer');
const remoteText = callable<[], any>('remote_text');
const remotePairing = callable<[boolean], any>('remote_pairing');
const remoteForget = callable<[], any>('remote_forget');

let saverWatch: ReturnType<typeof watchSaver> | null = null;
// What steamWake.ts looks through: Steam's modules, its class names about the screen saver, its windows.
const wakeDeps = {
  modules: () => { try { return Array.from((modules as Map<string, any>).values()); } catch { return []; } },
  classes: () => {
    const out: string[] = [];
    try { for (const m of classMap) for (const [k, v] of Object.entries(m)) if (/screensaver/i.test(k) && typeof v === 'string' && /^[\w-]+$/.test(v)) out.push(v); } catch { /* none */ }
    return out.slice(0, 40);
  },
  documents: steamDocuments,
  popupNames: () => {
    try { const pm = (globalThis as any).g_PopupManager; return Array.from((pm?.m_mapPopups?.keys?.() ?? []) as Iterable<string>).map(String); } catch { return []; }
  },
  service: () => screensaverService(),
  active: () => saverWatch?.active() === true,
};

/** Whether Steam's screen saver covers the screen now (steamWake.ts saverShown): a note that calls the player waits for it to go. */
export function screenSaverShown(): boolean {
  try { return !!saverShown(wakeDeps); } catch { return false; }
}

/** Steam's screen saver closed (and Steam's idle state reset) for something that calls the player — a call, an invitation
 * (index.tsx, notices.ts wakesScreen). True when it was on screen. No key is typed: the virtual keyboard is the remote's. */
export function wakeScreen(): boolean {
  try { return wakeSteam(wakeDeps); } catch { return false; }
}

const bridge = {
  navigation: Navigation as any,
  focusController: () => { try { return getFocusNavController(); } catch { return null; } },
  documents: steamDocuments,
  // which side menu is open: Steam's own store of its main window (0 when unknown)
  openSideMenu: () => { try { return Number(mainWindow()?.MenuStore?.m_eOpenSideMenu) || 0; } catch { return 0; } },
  covered: () => gameOnScreen(() => mainWindow()?.m_history?.location?.pathname),
};

/** The last games played, from Steam's own list of apps (games and non-Steam shortcuts), most recent first. */
export function recentGames(limit = 10, store: any = (globalThis as any).appStore): Array<{ appid: number; name: string }> {
  try {
    const all: any[] = Array.from(store?.m_mapApps?.values?.() ?? []);
    return all.filter((o) => Number(o?.rt_last_time_played) > 0 && o?.display_name && (o.app_type === 1 || o.app_type === 1073741824))
      .sort((a, b) => Number(b.rt_last_time_played) - Number(a.rt_last_time_played)).slice(0, limit)
      .map((o) => ({ appid: Number(o.appid), name: String(o.display_name) }));
  } catch { return []; }
}

/** Launches a game of Steam's library; '' when Steam was asked, else why not. */
function launch(appid: number): '' | 'gone' | 'steam' {
  try {
    const overview = (globalThis as any).appStore?.GetAppOverviewByAppID?.(appid);
    if (!overview) return 'gone';
    const apps = (globalThis as any).SteamClient?.Apps;
    if (typeof apps?.RunGame !== 'function') return 'steam';
    apps.RunGame(String(overview.gameid || appid), '', -1, 100);
    return '';
  } catch { return 'steam'; }
}

/** What is listened to while the plugin is loaded: GameDeck's transfers (remoteNow.ts), Steam's word on its screen saver
 * (steamWake.ts). Returns what stops it. */
export function startRemoteNow(): () => void {
  const stop = listenToGameDeck();
  saverWatch = watchSaver(() => screensaverService(), () => (globalThis as any).SteamClient?.Input);
  return () => { stop(); saverWatch?.stop(); saverWatch = null; };
}

const ASKED = ['now', 'launch', 'quit', 'field', 'text'];
/** The answer to a question of the backend (main.py `_ask_frontend`). */
async function answerTo(event: any): Promise<any> {
  const said = (error: string) => (error ? { ok: false, error } : { ok: true });
  switch (event.do) {
    case 'now': return consoleNow();
    case 'launch': return said(launch(Number(event.appid)));
    case 'quit': return said(quitGame(Number(event.appid)));
    case 'field': { const f = openField(steamDocuments()); return 'error' in f ? { ok: false, error: f.error } : { ok: true, name: f.name }; }
    // the text itself never travels in an event: it is taken once from the backend
    default: return said(writeText(steamDocuments(), (await remoteText())?.text, event.enter === true));
  }
}

/** An event `{kind: 'remote', do, …}` of the backend. */
export function onRemote(event: any) {
  if (event?.do === 'recent') { void remoteRecent(recentGames()).catch(() => undefined); return; }
  if (ASKED.includes(event?.do)) {
    if (event.do !== 'now') noteRemoteUse();
    void answerTo(event).then((answer) => remoteAnswer(Number(event.id) || 0, answer)).catch(() => undefined);
    return;
  }
  // The remote is in use: Steam's screen saver delay held at « Désactivé » until 3 min after the last command (remoteIdle.ts).
  noteRemoteUse();
  // Every command wakes Steam first, as a real controller does; a screen saver on screen takes the command whole. Steam
  // has no call that closes it: the backend types Shift on its virtual keyboard (vkeyboard.py).
  if (event?.do === 'wake') { void remoteWoke(Number(event.id) || 0, wakeSteam(wakeDeps)).catch(() => undefined); return; }
  if (event?.do === 'press') {
    // during a game the backend waits for the answer (an `id`): refused when nothing of Steam is on screen
    const answer = (a: any) => { if (event.id) void remoteAnswer(Number(event.id) || 0, a).catch(() => undefined); };
    if (wakeSteam(wakeDeps)) { void remoteWakeKey().catch(() => undefined); answer({ ok: true }); return; }
    const how = press(bridge, String(event.button || ''), undefined, event.repeat === true);
    if (how === 'none') console.info('[ConsoleDeck] remote: nothing to press');
    answer(how === 'game' ? { ok: false, error: 'game' } : { ok: true });
  }
}

export function Qr({ text, px }: { text: string; px: number }) {
  const m = qrMatrix(text);
  if (!m) return null;
  const { path, size } = qrPath(m);
  return <svg role="img" aria-label={text} viewBox={`0 0 ${size} ${size}`} width={px} height={px} shapeRendering="crispEdges"
    style={{ display: 'block', background: cx.paper, borderRadius: 8 }}>
    <path d={path} fill={cx.shade} />
  </svg>;
}

const PORTS = [8795, 8796, 8080, 48795];

/** The other plugins' pages the phone portal offers now, named (« MediaDeck · Envoyer une vidéo »); '' when none. */
export function portalText(list: unknown): string {
  return Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x).slice(0, 8).join(' — ') : '';
}

/** How the remote wakes Steam on this console, in a sentence (Télécommande › Réglages › « Réveil de Steam »). */
export function wakeText(key: any, resets: string[]): string {
  const keyboard = key?.ready
    ? tr('Clavier virtuel prêt : un appui sur Maj ferme l’économiseur d’écran.', 'Virtual keyboard ready: pressing Shift closes the screen saver.')
    : key?.error
      ? tr(`Clavier virtuel indisponible (${key.error}) : la télécommande ne peut pas fermer l’économiseur d’écran.`, `Virtual keyboard unavailable (${key.error}): the remote can’t close the screen saver.`)
      : tr('Clavier virtuel pas encore créé.', 'Virtual keyboard not created yet.');
  const delay = tr('Pendant l’usage, l’économiseur ne démarre pas (délai de Steam remis 3 min après la dernière commande).',
    'While the remote is in use, the screen saver doesn’t start (Steam’s delay comes back 3 min after the last command).');
  const away = resets.includes('ResetIdleState') ? tr(' Présence « Absent » remise à zéro.', ' “Away” presence reset.') : '';
  return `${keyboard} ${delay}${away}`;
}

/** « Associer un téléphone », open: a phone is accepted for as long as this is on screen, five minutes at most — opened when
 * it is drawn, closed when it is folded or left. The address, the QR code and the code are only ever shown here. */
export function PairRows({ info, told, visible }: { info: any; told: (info: any) => void; visible: boolean }) {
  const tell = useRef(told);
  tell.current = told;
  const [over, setOver] = useState(false);
  const open = async () => {
    try { const r = await remotePairing(true); tell.current(r); setOver(!r?.pairing); } catch { setOver(true); }
  };
  useEffect(() => {
    if (!visible) return;
    void open();
    return () => { void remotePairing(false).then((r) => tell.current(r)).catch(() => undefined); };
  }, [visible]);
  const left = Number(info?.pairing) || 0, had = useRef(false);
  useEffect(() => { if (left > 0) had.current = true; else if (had.current) { had.current = false; setOver(true); } }, [left]);
  const code = String(info?.code || ''), qr = useRef<HTMLDivElement>(null);
  // unfolded near the bottom of the page, the QR code would be under the edge and nothing in it takes the focus
  useEffect(() => { if (code) { try { qr.current?.scrollIntoView?.({ block: 'center' }); } catch { /* as it is */ } } }, [!!code]);
  if (!left || !code) return <>
    <CxStatusRow tone="info" label={over ? tr('L’association est fermée.', 'Pairing is closed.') : tr('Préparation du code…', 'Getting the code ready…')}
      description={over ? tr('Un code reste affiché cinq minutes.', 'A code stays on screen for five minutes.') : undefined} />
    {over && <PanelSectionRow><ButtonItem layout="below" onClick={() => void open()}>{tr('Afficher un nouveau code', 'Show a new code')}</ButtonItem></PanelSectionRow>}
  </>;
  return <>
    <PanelSectionRow><Field focusable={false} childrenLayout="below" label={tr('Scanner avec le téléphone', 'Scan with the phone')}
      description={tr('Ou ouvrir l’adresse et saisir le code. Un code associe un seul téléphone et s’efface après cinq minutes.', 'Or open the address and type the code. A code pairs a single phone and goes away after five minutes.')}>
      <div ref={qr} style={{ display: 'flex', justifyContent: 'center', padding: '8px 0' }}><Qr text={info.qr} px={184} /></div>
    </Field></PanelSectionRow>
    <PanelSectionRow><Field focusable={false} label={tr('Adresse', 'Address')}
      description={tr('Page non chiffrée (HTTP) : à garder pour le Wi-Fi de la maison.', 'Unencrypted page (HTTP): keep it to your home Wi-Fi.')}><span style={{ overflowWrap: 'anywhere' }}>{info.url}</span></Field></PanelSectionRow>
    <PanelSectionRow><Field focusable={false} label={tr('Code', 'Code')}
      description={info.locked ? tr(`Trop d’essais : nouveau code, association possible dans ${info.locked} s.`, `Too many tries: a new code is ready, pairing reopens in ${info.locked} s.`) : undefined}>
      <span style={{ fontFamily: 'monospace', fontSize: '1.4em', letterSpacing: '.12em', fontVariantNumeric: 'tabular-nums', color: cx.text }}>{code.slice(0, 3)} {code.slice(3)}</span>
    </Field></PanelSectionRow>
  </>;
}

/** « Oublier les téléphones ? »: what it takes to come back, first. */
const askForget = (n: number) => confirmDestructive({ title: n > 1 ? tr('Oublier les téléphones ?', 'Forget the phones?') : tr('Oublier le téléphone ?', 'Forget the phone?'),
  loss: [n > 1 ? tr(`Les ${n} téléphones associés ne pilotent plus la console. Pour revenir, chacun devra saisir un nouveau code.`, `The ${n} paired phones no longer control the console. To reconnect, each one needs a new code.`)
    : tr('Le téléphone associé ne pilote plus la console. Pour revenir, il devra saisir un nouveau code.', 'The paired phone no longer controls the console. To reconnect, it needs a new code.')],
  confirm: tr('Oublier', 'Forget') });

export function RemoteSection({ set, change }: { set: any; change: (patch: any) => void }) {
  const visible = useShown();
  const [info, setInfo] = useState<any>(null);
  useEffect(() => {
    if (!visible || !set.remote_enabled) { setInfo(null); return; }
    let over = false, timer: any;
    // the code changes after five wrong tries and after each phone paired: read again every 5 s
    const read = async () => { try { const r = await getRemote(); if (!over) setInfo(r); } catch { /* next time */ } if (!over) timer = setTimeout(read, 5000); };
    void read();
    return () => { over = true; clearTimeout(timer); };
  }, [visible, set.remote_enabled, set.remote_port]);
  // the answer to a gesture of the pairing: the address, the code, the phones; the rest of what is shown stays
  const told = (r: any) => { if (r && typeof r === 'object') setInfo((now: any) => ({ ...now, ...r })); };
  const forgetAll = async () => { if (await askForget(Number(info?.phones) || 1)) { try { told(await remoteForget()); } catch { /* said by the next reading */ } } };
  return <PanelSection title={tr('Télécommande', 'Remote')}>
    <PanelSectionRow><ToggleField label={tr('Télécommande sur le réseau local', 'Remote on the local network')}
      description={remoteWords(runningNames(), tr)}
      checked={!!set.remote_enabled} onChange={(v) => change({ remote_enabled: v })} /></PanelSectionRow>
    {set.remote_enabled && info?.error && <CxStatusRow tone="error" label={tr('La télécommande n’a pas pu démarrer.', 'The remote couldn’t start.')}
      description={tr('Le port est peut-être pris : en choisir un autre.', 'The port may be in use: pick another one.')} details={<CxDetail label={tr('Erreur', 'Error')}>{info.error}</CxDetail>} />}
    {set.remote_enabled && info?.running && <>
      {/* no address of the local network on the screen by itself: only when asked for, and a phone is accepted only then */}
      <CxMore title={tr('Associer un téléphone', 'Pair a phone')}><PairRows info={info} told={told} visible={visible} /></CxMore>
      <CxStatusRow tone={info.phones ? 'ok' : 'info'} label={info.phones ? tr(`${info.phones} téléphone${info.phones > 1 ? 's' : ''} associé${info.phones > 1 ? 's' : ''}`, `${info.phones} phone${info.phones > 1 ? 's' : ''} paired`) : tr('Aucun téléphone associé', 'No phone paired')}
        description={tr('Un téléphone reste associé, même après un redémarrage, jusqu’à 30 jours sans usage. Éteindre la télécommande les oublie tous.', 'A phone stays paired, even after a restart, until it goes 30 days without use. Turning the remote off forgets them all.')} />
      {info.phones > 0 && <PanelSectionRow><ButtonItem layout="below" onClick={() => void forgetAll()}>{tr('Oublier les téléphones', 'Forget the phones')}</ButtonItem></PanelSectionRow>}
      {portalText(info.portal) && <CxDetail label={tr('Aussi à cette adresse', 'Also at this address')}>{portalText(info.portal)}</CxDetail>}
    </>}
    {set.remote_enabled && <CxMore title={tr('Réglages de la télécommande', 'Remote settings')}>
      <PanelSectionRow><DropdownItem label={tr('Port', 'Port')} rgOptions={(PORTS.includes(set.remote_port) ? PORTS : [set.remote_port, ...PORTS]).map((p) => ({ data: p, label: String(p) }))}
        selectedOption={set.remote_port} onChange={(o) => change({ remote_port: o.data })} /></PanelSectionRow>
      <PanelSectionRow><ToggleField label={tr('Réseau local seulement', 'Local network only')}
        description={tr('Seuls les appareils branchés sur la box (câble ou wifi) peuvent l’ouvrir, jamais un VPN (WireGuard, NetBird, Tailscale…).', 'Only devices on your home router (wired or Wi-Fi) can open it, never through a VPN (WireGuard, NetBird, Tailscale…).')}
        checked={set.remote_lan_only !== false} onChange={(v) => change({ remote_lan_only: v })} /></PanelSectionRow>
      <PanelSectionRow><ToggleField label={tr('Serveur en root (ancien mode)', 'Server as root (old method)')}
        description={tr('Éteint : la page du téléphone tourne sous l’utilisateur de la console, sans droits root ; seules les commandes reviennent aux paramètres de la console, vérifiées. À allumer seulement si python3 manque sur la console.', 'Off: the phone’s page runs as the console’s user, without root rights; only its commands reach the console settings, after being checked. Turn this on only if python3 is missing on the console.')}
        checked={!!set.remote_as_root} onChange={(v) => change({ remote_as_root: v })} /></PanelSectionRow>
      <CxDetail label={tr('Réveil de Steam', 'Waking Steam')}>{wakeText(info?.wake_key, wakeFound(wakeDeps).resets)}</CxDetail>
      <CxDetail label={tr('Sécurité', 'Safety')}>{tr('Réponses aux seules adresses du réseau local ; un code à six chiffres associe un téléphone, seulement pendant que « Associer un téléphone » est ouvert ici ; cinq codes faux tirent un nouveau code. La console ne garde que l’empreinte de chaque téléphone. La page n’est pas chiffrée (HTTP) : sur un Wi-Fi public ou partagé avec des inconnus, quelqu’un pourrait lire ce qui passe et se servir de la télécommande. À garder pour le réseau de la maison. Si un pare-feu tourne, ce port doit être autorisé en TCP.', 'Answers local network addresses only; a six-digit code pairs a phone, only while “Pair a phone” is open here; five wrong codes generate a new one. The console only keeps a fingerprint of each phone. The page is not encrypted (HTTP): on a public Wi-Fi, or one shared with strangers, someone could read what goes through and use the remote. Keep it to your home network. If a firewall is running, allow this TCP port.')}{info?.running && info?.user ? (info.as_root
        ? tr(' Le serveur tourne en root.', ' The server runs as root.')
        : tr(` Le serveur tourne sous l’utilisateur « ${info.user} », sans droits root.`, ` The server runs as the user “${info.user}”, without root rights.`)) : ''}</CxDetail>
    </CxMore>}
  </PanelSection>;
}
