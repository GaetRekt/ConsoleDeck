/* The VPN page, full screen, at the controller: the user's WireGuard and OpenVPN profiles, NetBird on
 * his own server, Pangolin's machine client. One line per profile — its link light, its name, its kind, its state — and
 * three switches: on or off, « Au démarrage », « Couper pendant un jeu ». Below: the files to import (Téléchargements,
 * DeckyLocalsend's folder, what the phone sent through the remote), NetBird's server, key or login by QR code, Pangolin's
 * identifiers. The backend does everything (vpn.py, through `vpn_do` and its list of actions); a key typed here goes to
 * it once and is never shown again. The state is read every 3 s while the page is open, and never once it is closed.
 *
 * The signature of the page is the link light, the small lamp of a network socket: lit in the colour of the state. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Focusable, Navigation, TextField } from '@decky/ui';
import { callable } from '@decky/api';
import { ButtonItem, PanelSection, PanelSectionRow } from './ui/dual';
import { CX_SCROLL_TOP, CxButton, CxStatus, CxStyle, CxSwitch, cx, cxFont, cxLegend, cxMix, toneColor, useCxTopBar, type CxTone } from './ui/console';
import { colon, size, tr, when } from './i18n';
import { CxAccessStyle, accessClass, usePrefs } from './prefs';
import { Qr } from './remote';
import { qrMatrix } from './qr';
import { deName } from './space';
import { useConsoleLook } from './look';

const vpnStatus = callable<[], any>('vpn_status');
const vpnFiles = callable<[], any>('vpn_files');
const vpnDo = callable<[string, any], any>('vpn_do');

export const VPN_ROUTE = '/consoledeck/vpn';
export function openVpn() {
  try { Navigation.CloseSideMenus?.(); Navigation.Navigate(VPN_ROUTE); } catch (e) { console.warn('[ConsoleDeck] vpn page', e); }
}
const STATUS_EVERY_MS = 3000;
const FILES_EVERY_MS = 10000;

// ---- words -------------------------------------------------------------------------------------------------------------

const TYPES: Record<string, string> = { wireguard: 'WireGuard', openvpn: 'OpenVPN', netbird: 'NetBird', pangolin: 'Pangolin', vpn: 'VPN' };
const FOLDERS: Record<string, [string, string]> = {
  phone: ['Envoyé du téléphone', 'Sent from the phone'], downloads: ['Téléchargements', 'Downloads'], localsend: ['DeckyLocalsend', 'DeckyLocalsend'],
};
const folderName = (label: string) => tr(...(FOLDERS[label] || [label, label]));

/** A refusal of the backend, in a sentence and what to do. */
export function vpnError(code: string, detail = ''): string {
  const words: Record<string, [string, string]> = {
    file: ['Ce fichier ne peut plus être lu : il a peut-être été déplacé.', 'This file can no longer be read: it may have moved.'],
    size: ['Ce fichier dépasse 64 Kio : ce n’est pas un profil.', 'This file is over 64 KiB: it is not a profile.'],
    binary: ['Ce fichier n’est pas un texte : ce n’est pas un profil.', 'This file is not text: it is not a profile.'],
    not_wireguard: ['Ce fichier n’est pas un profil WireGuard complet : il lui faut [Interface] et sa clé privée.', 'This file is not a complete WireGuard profile: it needs [Interface] and its private key.'],
    not_openvpn: ['Ce fichier n’est pas un profil OpenVPN : aucune ligne « remote ».', 'This file is not an OpenVPN profile: no « remote » line.'],
    external_files: ['Ce profil OpenVPN appelle des fichiers posés à côté de lui. Il faut un profil qui contient ses certificats et ses clés.', 'This OpenVPN profile calls files lying beside it. Ask for a profile that holds its certificates and keys.'],
    scripts: ['Ce profil OpenVPN lance des scripts : il est refusé.', 'This OpenVPN profile runs scripts: it is refused.'],
    import: ['La console a refusé ce profil.', 'The console refused this profile.'],
    openvpn_missing: ['Le module OpenVPN manque : l’installer d’abord, plus bas.', 'The OpenVPN module is missing: install it first, below.'],
    nmcli_missing: ['Le gestionnaire de réseau de la console ne répond pas.', 'The console’s network manager does not answer.'],
    key: ['Ce profil n’existe plus.', 'This profile no longer exists.'],
    busy: ['Déjà en cours.', 'Already under way.'],
    url: ['Adresse refusée : elle commence par https:// et ne contient ni espace ni guillemet.', 'Address refused: it starts with https:// and contains no spaces or quotes.'],
    setup_key: ['Clé refusée : lettres, chiffres et tirets, comme NetBird la donne.', 'Key refused: letters, digits and dashes, as NetBird gives it.'],
    service: ['Le service NetBird ne démarre pas.', 'The NetBird service does not start.'],
    netbird_missing: ['NetBird n’est pas installé.', 'NetBird is not installed.'],
    pangolin_missing: ['Enregistrer d’abord l’identifiant, le secret et l’adresse.', 'Save the identifier, the secret and the address first.'],
    id: ['Identifiant refusé : lettres, chiffres, - et _.', 'Identifier refused: letters, digits, - and _.'],
    secret: ['Secret refusé : 8 caractères au moins, sans espace.', 'Secret refused: 8 characters at least, no space.'],
    endpoint: ['Adresse refusée : elle commence par https://.', 'Address refused: it starts with https://.'],
    boot: ['Le réglage du démarrage n’a pas été pris.', 'The start-up setting was not applied.'],
    connect: ['La connexion a échoué.', 'The connection failed.'],
    disconnect: ['La déconnexion a échoué.', 'Disconnecting failed.'],
    refused: ['L’installation n’a pas pu démarrer.', 'The install could not start.'],
    package_lock: ['La dernière installation du système a été interrompue et bloque celle-ci : voir Mises à jour.', 'The last system install was cut short and blocks this one: see Updates.'],
    no_pacman: ['Ce système ne s’installe pas d’ici.', 'On this system, it can’t be installed from here.'],
    arch: ['Aucune version pour ce processeur.', 'No build for this processor.'],
    delete: ['Le fichier n’a pas pu être effacé.', 'The file could not be deleted.'],
    not_imported: ['Seul un fichier qui vient d’être importé s’efface d’ici.', 'Only a file just imported is deleted from here.'],
    login: ['La connexion au compte a échoué.', 'Logging in failed.'],
  };
  const said = words[code] ? tr(...words[code]) : tr('Échec.', 'Failed.');
  return detail ? `${said}${colon}${detail}` : said;
}

/** A profile's state: its tone (the colour of its link light) and its sentence. */
export function stateOf(p: any): { tone: CxTone; label: string } {
  switch (p?.state) {
    case 'on': return { tone: 'ok', label: tr('Connecté', 'Connected') };
    case 'busy': return { tone: 'busy', label: tr('En cours', 'Connecting') };
    case 'paused': return { tone: 'info', label: tr('Coupé pendant le jeu, rétabli à la sortie', 'Cut during the game, back once it ends') };
    case 'login': return { tone: 'warn', label: tr('Connexion au compte demandée', 'Account login needed') };
    case 'error': return { tone: 'error', label: p.reason ? `${tr('Erreur', 'Error')}${colon}${p.reason}` : tr('Erreur', 'Error') };
    default: return { tone: 'info', label: tr('Coupé', 'Off') };
  }
}

/** The notification of an event `{kind: 'vpn', do}` of the backend. */
export function vpnNote(e: any): [string, string] | null {
  switch (e?.do) {
    case 'received': return [tr('Profil VPN reçu', 'VPN profile received'), tr(`${e.name} attend dans Paramètres de la console › Connexions › VPN.`, `${e.name} waits in Console settings › Connections › VPN.`)];
    case 'installed': return e.ok ? [tr(`${TYPES[e.what] || e.what} est installé`, `${TYPES[e.what] || e.what} is installed`), tr('Disponible dans Paramètres de la console › Connexions › VPN.', 'Available in Console settings › Connections › VPN.')]
      : [tr('Installation échouée', 'Install failed'), tr(`${TYPES[e.what] || e.what} n’a pas pu s’installer : la raison est dans Paramètres de la console › Connexions › VPN.`, `${TYPES[e.what] || e.what} could not be installed: the reason is in Console settings › Connections › VPN.`)];
    case 'paused': return [tr('VPN coupé pour le jeu', 'VPN cut for the game'), tr('Il revient à la sortie du jeu.', 'It comes back once the game ends.')];
    case 'resumed': return [tr('VPN rétabli', 'VPN back'), tr('Le jeu est fini : la connexion est revenue.', 'The game is over: the connection is back.')];
    default: return null;
  }
}

// ---- pieces ------------------------------------------------------------------------------------------------------------

const VPN_CSS = `
.cx-vpn-body{max-width:1180px;}
.cx-vpn-section{margin-bottom:40px;}
.cx-vpn-title{font-weight:700;margin-bottom:8px;}
.cx-vpn-hint{color:${cx.dim};margin-bottom:16px;max-width:980px;line-height:1.4;}
.cx-vpn-row{display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid ${cx.line};}
.cx-vpn-name{flex:1 1 auto;min-width:0;}
.cx-vpn-meta{color:${cx.dim};margin-top:4px;}
.cx-vpn-light{flex:0 0 auto;width:10px;height:10px;border-radius:5px;margin:0 4px;}
.cx-vpn-chips{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}
/* a switch inside a focused button: drawn over the accent, as on a focused line */
.cx-vpn-chips .cx-button-focus{--cx-switch-off:${cxMix(cx.onAccent, 28)};--cx-switch-knob-off:${cx.onAccent};--cx-switch-on:${cx.onAccent};--cx-switch-knob-on:${cx.accent};}
.cx-vpn-card{padding:16px 20px;border-radius:12px;background:${cx.surface};margin-bottom:12px;}
.cx-vpn-field{display:flex;flex-direction:column;gap:6px;flex:1 1 320px;min-width:240px;}
.cx-vpn-field input{background:${cx.surface}!important;color:${cx.text}!important;border:1px solid ${cx.line}!important;border-radius:8px!important;padding:10px 16px!important;font-size:${cxFont('body')}!important;}
.cx-vpn-field input:focus{border-color:${cx.accent}!important;background:${cx.surfaceFocus}!important;}
.cx-vpn-fields{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end;margin-bottom:12px;}
`;

type Said = { tone: CxTone; text: string } | null;

const scrollIn = (e: any) => { try { e.currentTarget?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); } catch { /* left */ } };

/** A connection of « Connexions »: its name (and its type only when the name does not say it), its state in words under it,
 * then what A does: « Connecter » / « Couper » (an action, never the state written on a button), and two switches,
 * « Au démarrage » and « Couper pendant un jeu », each with its own state on the kit's switch. */
export function ConnectionRow({ p, status: s, first, said, act }: { p: any; status: any; first: boolean; said: Said;
  act: (action: string, params: any) => void }) {
  const st = stateOf(p), on = p.state === 'on' || p.state === 'busy';
  const needsSetup = (p.key === 'netbird' && !s.netbird?.url) || (p.key === 'pangolin' && !p.configured);
  // the type only when the name does not say it already (« NetBird », not « NetBird / NetBird »)
  const kind = TYPES[p.type] || p.type;
  const meta = [String(kind || '').toLowerCase() === String(p.name || '').toLowerCase() ? '' : kind, p.detail, p.key === 'netbird' && p.state === 'on' && p.peers_total ? tr(`${p.peers}/${p.peers_total} appareils joignables`, `${p.peers}/${p.peers_total} devices reachable`) : ''].filter(Boolean).join(' · ');
  return <Focusable flow-children="row" className="cx-vpn-row" data-cx-vpn={p.key}>
    <span className="cx-vpn-light" aria-hidden="true" style={{ background: st.tone === 'info' ? cx.line : toneColor(st.tone) }} />
    <div className="cx-vpn-name">
      <div style={{ fontSize: cxFont('body'), fontWeight: 600, overflowWrap: 'anywhere' }}>{p.name}</div>
      {meta ? <div className="cx-vpn-meta" style={{ fontSize: cxFont('meta') }}>{meta}</div> : null}
      <div style={{ fontSize: cxFont('meta'), marginTop: 4, color: st.tone === 'info' ? cx.dim : toneColor(st.tone) }}>{st.label}</div>
      <SaidLine s={said} />
    </div>
    <Focusable flow-children="row" className="cx-vpn-chips">
      {/* the state is the line under the name; the button says what it does */}
      <Btn autoFocus={s.warned && first} idle={p.state === 'busy' || needsSetup} label={on ? tr('Couper', 'Disconnect') : tr('Connecter', 'Connect')}
        ok={on ? tr('Couper', 'Disconnect') : tr('Connecter', 'Connect')}
        onClick={() => act(on ? 'disconnect' : 'connect', { key: p.key })} />
      {/* a start-up already chosen stays drawn as chosen while the account waits to be linked: it can be turned off */}
      <Btn toggle on={!!p.boot} idle={needsSetup && !p.boot} label={tr('Au démarrage', 'At start-up')} ok={p.boot ? tr('Ne plus relier au démarrage', 'No longer at start-up') : tr('Relier au démarrage', 'Link at start-up')}
        onClick={() => act('boot', { key: p.key, on: !p.boot })} />
      <Btn toggle on={!!p.game_pause} label={tr('Couper pendant un jeu', 'Cut during a game')} ok={p.game_pause ? tr('Garder pendant les jeux', 'Keep during games') : tr('Couper pendant les jeux', 'Cut during games')}
        onClick={() => act('game_pause', { key: p.key, on: !p.game_pause })} />
    </Focusable>
  </Focusable>;
}

export function Btn({ on, idle, label, ok, onClick, autoFocus, toggle }: { on?: boolean; idle?: boolean; label: ReactNode; ok?: string; onClick: () => void; autoFocus?: boolean;
  /** a setting that is on or off: its state on the kit's switch before the words, never as a chosen pill (three pills in a row
   * read as one choice among three) */
  toggle?: boolean }) {
  // the kit's button: `on` a setting in place, `idle` nothing to do now
  if (toggle) return <CxButton size="meta" disabled={idle} autoFocus={autoFocus} onClick={onClick} legend={{ ok: ok ?? '' }} onGamepadFocus={scrollIn}
    icon={<CxSwitch on={!!on} label={typeof label === 'string' ? label : undefined} />}>{label}</CxButton>;
  return <CxButton size="meta" on={on} disabled={idle} autoFocus={autoFocus} onClick={onClick} legend={{ ok: ok ?? '' }} onGamepadFocus={scrollIn}>{label}</CxButton>;
}

function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return <div className="cx-vpn-section">
    <div className="cx-vpn-title" style={{ fontSize: cxFont('title') }}>{title}</div>
    {hint && <div className="cx-vpn-hint" style={{ fontSize: cxFont('meta') }}>{hint}</div>}
    {children}
  </div>;
}

function Field({ label, value, onChange, placeholder, secret }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; secret?: boolean }) {
  return <label className="cx-vpn-field">
    <span style={{ color: cx.dim, fontSize: cxFont('meta') }}>{label}</span>
    <TextField label="" value={value} bIsPassword={secret} onChange={(e: any) => onChange(String(e.target.value || '').trim())}
      // @ts-ignore — passed on to the input; A opens Steam's keyboard
      placeholder={placeholder} />
  </label>;
}

function SaidLine({ s }: { s: Said }) {
  return s ? <div style={{ fontSize: cxFont('meta'), margin: '4px 0 12px' }}><CxStatus tone={s.tone} label={s.text} /></div> : null;
}

// ---- the page ----------------------------------------------------------------------------------------------------------

export function VpnPage() {
  const root = useRef<HTMLDivElement>(null);
  const top = useCxTopBar(root);
  const look = useConsoleLook();   // the console's look on the page's root (look.tsx), with or without a theme
  const set = usePrefs();
  const [s, setS] = useState<any>(null);
  const [files, setFiles] = useState<any[]>([]);
  const [said, setSaid] = useState<Record<string, Said>>({});
  const [imported, setImported] = useState<{ file: string; name: string } | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [setupKey, setSetupKey] = useState('');
  const [pg, setPg] = useState<{ id: string; secret: string; endpoint: string } | null>(null);
  const alive = useRef(true);

  const readStatus = async () => { try { const r = await vpnStatus(); if (alive.current) setS(r); } catch { /* next time */ } };
  const readFiles = async () => { try { const r = await vpnFiles(); if (alive.current) setFiles(Array.isArray(r?.files) ? r.files : []); } catch { /* next time */ } };
  useEffect(() => {
    alive.current = true;
    let t1: any, t2: any;
    const loopStatus = async () => { await readStatus(); if (alive.current) t1 = setTimeout(loopStatus, STATUS_EVERY_MS); };
    const loopFiles = async () => { await readFiles(); if (alive.current) t2 = setTimeout(loopFiles, FILES_EVERY_MS); };
    void loopStatus(); void loopFiles();
    return () => { alive.current = false; clearTimeout(t1); clearTimeout(t2); };
  }, []);
  useEffect(() => {
    if (s?.ok && url === null) setUrl(s.netbird?.url || '');
    if (s?.ok && pg === null) setPg({ id: s.pangolin?.id || '', secret: '', endpoint: s.pangolin?.endpoint || '' });
  }, [s?.ok]);

  const say = (where: string, v: Said) => setSaid((d) => ({ ...d, [where]: v }));
  const act = async (where: string, action: string, params: any, ok?: string) => {
    say(where, null);
    let r: any;
    try { r = await vpnDo(action, params); } catch (e) { r = { ok: false, error: 'failed', detail: String((e as any)?.message || e) }; }
    if (r?.ok === false) say(where, { tone: 'error', text: vpnError(String(r.error || ''), String(r.detail || '')) });
    else if (r?.queued) say(where, { tone: 'info', text: tr('L’installation attend que la console soit libre (pas de jeu, pas d’autre installation).', 'The install waits for the console to be free (no game, no other install).') });
    else if (ok) say(where, { tone: 'ok', text: ok });
    void readStatus();
    return r;
  };

  const page = (children: ReactNode) => (
    <Focusable ref={root} className={['cx-scroll', accessClass(set, true)].filter(Boolean).join(' ')} onCancelButton={() => Navigation.NavigateBack()}
      {...cxLegend({ cancel: tr('Retour', 'Back') })}
      style={{ ...look, position: 'fixed', inset: 0, top, zIndex: 10, overflowY: 'auto', scrollPaddingTop: CX_SCROLL_TOP, scrollPaddingBottom: 96, boxSizing: 'border-box', padding: '28px 72px 128px', background: cx.ink, color: cx.text }}>
      <CxStyle /><CxAccessStyle /><style>{VPN_CSS}</style>
      <div className="cx-vpn-body" style={{}}>
        <div style={{ fontSize: cxFont('h1'), fontWeight: 600 }}>VPN</div>
        <div style={{ fontSize: cxFont('body'), color: cx.dim, margin: '8px 0 24px' }}>
          {tr('Relier la console aux réseaux privés : WireGuard, OpenVPN, NetBird auto-hébergé, Pangolin.', 'Link the console to your private networks: WireGuard, OpenVPN, NetBird on your server, Pangolin.')}</div>
        {children}
      </div>
    </Focusable>
  );
  if (!s?.ok) return page(<div style={{ fontSize: cxFont('body') }}><CxStatus tone="busy" label={tr('Lecture des connexions…', 'Reading the connections…')} /></div>);

  const tools = s.tools || {}, rows: any[] = s.profiles || [], job = s.install || {}, queue: string[] = s.queue || [];
  const sso = s.netbird?.sso || {};
  const installing = job.log && !job.finished ? String(job.kind) : '';
  const installRow = (kind: string, what: string) => {
    if (installing === kind) return <CxStatus tone="busy" label={tr(`Installation ${deName(what)}… La console ne se mettra pas en veille avant la fin.`, `Installing ${what}… The console will not sleep before it ends.`)} />;
    if (queue.includes(kind)) return <CxStatus tone="info" label={tr(`${what} s’installera dès que la console sera libre : pas de jeu, pas d’autre installation.`, `${what} will install as soon as the console is free: no game, no other install.`)} />;
    const failed = job.kind === kind && job.result === 'failed';
    return <>
      {failed && <div style={{ marginBottom: 12 }}><CxStatus tone="error" label={tr(`L’installation ${deName(what)} a échoué`, `Installing ${what} failed`)}
        detail={job.tail ? String(job.tail).trim().split('\n').slice(-3).join(' · ') : undefined} /></div>}
      <Focusable flow-children="row" className="cx-vpn-chips">
        <Btn label={failed ? tr('Réessayer l’installation', 'Try the install again') : tr(`Installer ${what}`, `Install ${what}`)} ok={tr('Installer', 'Install')}
          onClick={() => act(`install-${kind}`, 'install', { kind }, tr('Installation lancée.', 'Install started.'))} />
      </Focusable>
      <SaidLine s={said[`install-${kind}`] || null} />
    </>;
  };

  return page(<Focusable flow-children="column">
    {!s.warned && <div className="cx-vpn-card" style={{ fontSize: cxFont('meta') }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
        <CxStatus tone="warn" label={tr('Pas d’achat sur Steam à travers un VPN', 'No Steam purchase through a VPN')}
          detail={tr('Les conditions d’utilisation de Steam l’interdisent : couper le VPN avant d’acheter, sinon le compte risque d’être bloqué.', 'Steam’s terms of use forbid it: turn the VPN off before buying, or the account may be locked.')} />
        <CxStatus tone="warn" label={tr('Les adresses peuvent fuir hors du VPN', 'Addresses may leak outside the VPN')}
          detail={tr('Selon le profil, les demandes de noms (DNS) passent encore par le réseau de la maison. À vérifier si cela compte.', 'Depending on the profile, name lookups (DNS) still go through the home network. Check it if that matters to you.')} />
      </div>
      <Focusable flow-children="row" className="cx-vpn-chips"><Btn autoFocus label={tr('Compris', 'Understood')} ok={tr('Compris', 'Understood')} onClick={() => act('warn', 'warned', {})} /></Focusable>
    </div>}

    <Section title={tr('Connexions', 'Connections')} hint={tr('« Au démarrage » relie la console dès qu’elle s’allume. « Couper pendant un jeu » la coupe pendant chaque jeu et la rétablit à la sortie.', '“At start-up” links the console as soon as it is on. “Cut during a game” cuts it during each game and brings it back after.')}>
      {rows.length === 0 && <div style={{ fontSize: cxFont('meta') }}><CxStatus tone="info" label={tr('Aucun profil pour l’instant : importer un fichier, ou installer NetBird ou Pangolin, plus bas.', 'No profile yet: import a file, or install NetBird or Pangolin, below.')} /></div>}
      {rows.map((p, i) => <ConnectionRow key={p.key} p={p} status={s} first={i === 0} said={said[`row-${p.key}`] || null}
        act={(action, params) => { void act(`row-${p.key}`, action, params); }} />)}
    </Section>

    <Section title={tr('Importer un profil WireGuard ou OpenVPN', 'Import a WireGuard or OpenVPN profile')}
      hint={tr('Les fichiers .conf et .ovpn de Téléchargements, du dossier de DeckyLocalsend, et ceux envoyés du téléphone (Télécommande › Profil VPN). Le profil importé s’appelle « CD-… » et ne se relie pas au démarrage sans demande expresse.', 'The .conf and .ovpn files in Downloads, in DeckyLocalsend’s folder, and those sent from the phone (Remote › VPN profile). The imported profile is named “CD-…” and does not link at start-up until you ask.')}>
      {imported && <div className="cx-vpn-card" style={{ fontSize: cxFont('meta') }}>
        <div style={{ marginBottom: 12 }}><CxStatus tone="ok" label={tr(`Importé sous le nom ${imported.name}`, `Imported as ${imported.name}`)}
          detail={tr('Le fichier d’origine contient les clés. L’effacer maintenant ?', 'The original file holds your keys. Delete it now?')} /></div>
        <Focusable flow-children="row" className="cx-vpn-chips">
          <Btn label={tr('Effacer le fichier', 'Delete the file')} ok={tr('Effacer', 'Delete')} onClick={async () => {
            const r = await act('import', 'delete_source', { file: imported.file }, tr('Fichier effacé.', 'File deleted.'));
            if (r?.ok !== false) setImported(null); void readFiles();
          }} />
          <Btn label={tr('Le garder', 'Keep it')} ok={tr('Garder', 'Keep')} onClick={() => setImported(null)} />
        </Focusable>
      </div>}
      <SaidLine s={said.import || null} />
      {!tools.nmcli && <div style={{ fontSize: cxFont('meta') }}><CxStatus tone="warn" label={vpnError('nmcli_missing')} /></div>}
      {files.length === 0 ? <div style={{ fontSize: cxFont('meta') }}><CxStatus tone="info" label={tr('Aucun fichier .conf ni .ovpn trouvé pour l’instant.', 'No .conf or .ovpn file found yet.')} /></div>
        : files.map((f) => <Focusable key={f.id} flow-children="row" className="cx-vpn-row">
          <div className="cx-vpn-name">
            <div style={{ fontSize: cxFont('body'), fontWeight: 600, overflowWrap: 'anywhere' }}>{f.name}</div>
            <div className="cx-vpn-meta" style={{ fontSize: cxFont('meta') }}>{[TYPES[f.kind], folderName(f.label), size(f.size), when(f.mtime)].join(' · ')}</div>
          </div>
          <Focusable flow-children="row" className="cx-vpn-chips">
            <Btn idle={f.kind === 'openvpn' && !tools.openvpn} label={tr('Importer', 'Import')} ok={tr('Importer', 'Import')} onClick={async () => {
              const r = await act('import', 'import', { file: f.id });
              if (r?.ok) setImported({ file: f.id, name: String(r.name || '') });
              if (r?.warning) say('import', { tone: 'warn', text: String(r.warning) });
            }} />
          </Focusable>
        </Focusable>)}
      {!tools.openvpn && <div style={{ marginTop: 16, fontSize: cxFont('meta') }}>
        <div className="cx-vpn-hint">{tr('Les profils OpenVPN demandent un module de plus, pris dans les dépôts officiels.', 'OpenVPN profiles need one more module, from the official repositories.')}</div>
        {installRow('openvpn', 'OpenVPN')}
      </div>}
    </Section>

    <Section title="NetBird" hint={tr('Le serveur NetBird : son adresse de gestion, puis une clé d’installation, ou la connexion au compte depuis le téléphone.', 'Your NetBird server: its management address, then a setup key, or logging in to your account from the phone.')}>
      {!tools.netbird ? <div style={{ fontSize: cxFont('meta') }}>{installRow('netbird', 'NetBird')}</div> : <>
        <div className="cx-vpn-fields">
          <Field label={tr('Adresse de gestion', 'Management address')} value={url ?? ''} onChange={setUrl} placeholder="https://netbird.example.org" />
          <Focusable flow-children="row" className="cx-vpn-chips"><Btn idle={!url || url === s.netbird?.url} label={tr('Enregistrer', 'Save')} ok={tr('Enregistrer', 'Save')}
            onClick={() => act('netbird', 'netbird_url', { url }, tr('Adresse enregistrée.', 'Address saved.'))} /></Focusable>
        </div>
        <div className="cx-vpn-fields">
          <Field secret label={tr('Clé d’installation (jamais gardée)', 'Setup key (never kept)')} value={setupKey} onChange={setSetupKey} placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX" />
          <Focusable flow-children="row" className="cx-vpn-chips">
            <Btn idle={!setupKey || !s.netbird?.url} label={tr('Connecter avec la clé', 'Connect with the key')} ok={tr('Connecter', 'Connect')}
              onClick={async () => { await act('netbird', 'netbird_key', { setup_key: setupKey }, tr('Connexion en cours…', 'Connecting…')); setSetupKey(''); }} />
            <Btn idle={!s.netbird?.url || sso.running} label={tr('Se connecter depuis le téléphone', 'Log in from the phone')} ok={tr('Afficher le QR code', 'Show the QR code')}
              onClick={() => act('netbird', 'netbird_sso', {})} />
          </Focusable>
        </div>
        <SaidLine s={said.netbird || null} />
        {sso.running && !sso.url && <div style={{ fontSize: cxFont('meta') }}><CxStatus tone="busy" label={tr('NetBird prépare la connexion…', 'NetBird is preparing the login…')} /></div>}
        {sso.running && sso.url && <div className="cx-vpn-card" style={{ display: 'flex', gap: 24, alignItems: 'center', flexWrap: 'wrap' }}>
          {qrMatrix(sso.url) ? <Qr text={sso.url} px={240} /> : null}
          <div style={{ flex: '1 1 320px', minWidth: 0, fontSize: cxFont('meta') }}>
            <div style={{ fontSize: cxFont('body'), fontWeight: 600, marginBottom: 8 }}>{tr('Scanner avec le téléphone et se connecter au compte', 'Scan with the phone and log in to your account')}</div>
            <div style={{ color: cx.dim, overflowWrap: 'anywhere', marginBottom: 12 }}>{qrMatrix(sso.url) ? sso.url : tr(`Adresse trop longue pour un QR code${colon}${sso.url}`, `Address too long for a QR code${colon}${sso.url}`)}</div>
            <Focusable flow-children="row" className="cx-vpn-chips"><Btn label={tr('Annuler', 'Cancel')} ok={tr('Annuler', 'Cancel')} onClick={() => act('netbird', 'netbird_sso_stop', {})} /></Focusable>
          </div>
        </div>}
      </>}
    </Section>

    <Section title="Pangolin" hint={tr('Le client machine de Pangolin : son identifiant, son secret et l’adresse du serveur, gardés sur la console dans un fichier que seul le système lit.', 'Pangolin’s machine client: its identifier, its secret and your server’s address, kept on the console in a file only the system reads.')}>
      {!tools.pangolin ? <div style={{ fontSize: cxFont('meta') }}>{installRow('pangolin', 'Pangolin')}</div> : pg && <>
        <div className="cx-vpn-fields">
          <Field label={tr('Identifiant', 'Identifier')} value={pg.id} onChange={(v) => setPg({ ...pg, id: v })} />
          <Field secret label={tr('Secret', 'Secret')} value={pg.secret} onChange={(v) => setPg({ ...pg, secret: v })}
            placeholder={s.pangolin?.has_secret ? tr('Enregistré : laisser vide pour le garder', 'Saved: leave empty to keep it') : ''} />
          <Field label={tr('Adresse du serveur', 'Server address')} value={pg.endpoint} onChange={(v) => setPg({ ...pg, endpoint: v })} placeholder="https://pangolin.example.org" />
        </div>
        <Focusable flow-children="row" className="cx-vpn-chips">
          <Btn idle={!pg.id || !pg.endpoint || (!pg.secret && !s.pangolin?.has_secret)} label={tr('Enregistrer', 'Save')} ok={tr('Enregistrer', 'Save')}
            onClick={async () => { const r = await act('pangolin', 'pangolin_save', pg, tr('Enregistré.', 'Saved.')); if (r?.ok) setPg({ ...pg, secret: '' }); }} />
        </Focusable>
        <SaidLine s={said.pangolin || null} />
      </>}
    </Section>
    <SaidLine s={said.warn || null} />
  </Focusable>);
}

/** The panel's way in. */
export function VpnSection() {
  return <PanelSection title="VPN">
    <PanelSectionRow><ButtonItem layout="below" description={tr('WireGuard, OpenVPN, NetBird et Pangolin : les profils, leur état, en plein écran.', 'WireGuard, OpenVPN, NetBird and Pangolin: your profiles and their state, full screen.')}
      onClick={openVpn}>{tr('Connexions VPN', 'VPN connections')}</ButtonItem></PanelSectionRow>
  </PanelSection>;
}
