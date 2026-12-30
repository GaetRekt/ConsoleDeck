/* The rubrics and sections the hub « Paramètres » adds to ConsoleDeck's own pages:
 *  - « Image » (new): the TV and its mode, the resolution (back by itself after 15 s, never during a game), HDR as a state,
 *    the edges of the picture, the night mode;
 *  - « Son »: the volume (Steam's own, else the console's sound server), « Sourdine », the output when there are several,
 *    the interface's sounds, mono audio;
 *  - « Manettes » (new; « Manettes et Bluetooth »): the controllers and their batteries, « Identifier », when wireless controllers turn
 *    off, the Bluetooth devices (read only: no switch, — it would cut the controllers);
 *  - « Alimentation et repos »: the screen saver's delay through the console's lease, the system's sleep (only « Couper la
 *    veille »: a BC-250 does not come back from S3);
 *  - « Connexions »: the connection's state (no address, no network name), Wi-Fi only with a Wi-Fi card;
 *  - « Mises à jour »: Steam's own (a check only; applying it restarts Steam and stays Steam's);
 *  - « Système » (new): language and time, « À propos de la console » (the one place where the plugins' names appear), the
 *    technical details;
 *  - « Notifications »: Steam's own during a game and their sound; « Apparence »: Steam's interface scale (read).
 * Every write goes through hubWrite (a closed list, read again) or one of Steam's own calls (steamSettings); a result is said
 * in its row, never by a notification. Each section reads its sources while it is shown and stops when it goes. */
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Focusable, ModalRoot, Navigation, showModal } from '@decky/ui';
import { callable } from '@decky/api';
import { FaGamepad } from 'react-icons/fa';
import { french, tr, twelveHours } from './i18n';
import { HubLeave } from './shown';
import { ButtonItem, CxMore, CxStatusRow, DropdownItem, PanelSection, ToggleField } from './ui/dual';
import { CxButton, CxChip, CxRow, CxStyle, confirmDestructive, cx, cxFmt, cxFont, cxSpace, type CxTone } from './ui/console';
import { CxSliderRow } from './hubSlider';
import * as S from './steamSettings';
import { CONTROLLER_OFF_VALUES, SCREENSAVER_VALUES, allowedWrite, coalesce, writeSetting, type HubWriteIO } from './hubWrite';
import { choices, chosenKey, planChange, revertTimer, screenWords, sizeWords, REVERT_MS, type Back } from './displayMode';
import { clientKind, clientSettingWriter, clientSettings, status as internalsStatus } from './ui/steamInternals';
import { gameRunning } from './game';
import { idleLease } from './remoteIdle';
import { volumeMuteKeeper } from './volumeMute';
import { outputLabels } from './audioWords';
import { ConsoleNameRow } from './consoleName';

const audioState = callable<[], any>('audio_state');
const audioSet = callable<[number | null, boolean | null], any>('audio_set');
const videoEncoder = callable<[], any>('video_encoder');
const bluetoothOverview = callable<[], any>('bluetooth_overview');

export const IO: HubWriteIO = { writer: () => clientSettingWriter(), read: () => clientSettings() };
const NOT_KEPT = () => tr('Steam n’a pas gardé ce réglage.', 'Steam did not keep this setting.');
const NOT_WRITTEN = () => tr('Ce réglage n’a pas pu être écrit.', 'This setting could not be written.');

/** Leaves for a page of Steam: through the hub (which remembers the rubric and the row) when there is one. */
export function useOpenSteam() {
  const leave = useContext(HubLeave);
  return (route: string) => {
    if (leave) { leave(route); return; }
    try { Navigation.CloseSideMenus?.(); Navigation.Navigate(route); } catch { /* stays */ }
  };
}

/** The last row of a rubric: Steam's own page for what the hub does not do. */
export function SteamLink({ route, label, hint }: { route: string; label: string; hint?: string }) {
  const open = useOpenSteam();
  return <CxRow label={label} description={hint} onActivate={() => open(route)} legend={{ ok: tr('Ouvrir dans Steam', 'Open in Steam') }} />;
}
export function SteamLinks({ links }: { links: { route: string; label: string; hint?: string }[] }) {
  return <PanelSection title={tr('Dans Steam', 'In Steam')}>{links.map((l) => <SteamLink key={l.route + l.label} {...l} />)}</PanelSection>;
}

/** One of Steam's client settings, read when the row is drawn, written through hubWrite: the value shown is what Steam
 * holds afterwards; `said` when Steam refused or did not keep it. */
export function useClientSetting<T = any>(key: string): { value: T | null; set: (v: T) => Promise<boolean>; said: string | null } {
  const read = () => { try { const v = clientSettings()?.[key]; return v === undefined ? null : (v as T); } catch { return null; } };
  const [value, setValue] = useState<T | null>(read);
  const [said, setSaid] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const set = async (v: T) => {
    if (!allowedWrite(key, v)) { setSaid(NOT_WRITTEN()); return false; }
    setValue(v); setSaid(null);
    const r = await writeSetting(key, v, IO);
    if (!alive.current) return r.ok;
    setValue(r.value === undefined ? null : r.value);
    if (!r.ok) setSaid(r.why === 'not-kept' ? NOT_KEPT() : NOT_WRITTEN());
    return r.ok;
  };
  return { value, set, said };
}

/** A boolean setting of Steam as a switch (`invert`: Steam's key says the opposite, « disable_… »). */
export function SettingToggle({ k, label, description, invert }: { k: string; label: string; description?: string; invert?: boolean }) {
  const s = useClientSetting<boolean>(k);
  if (typeof s.value !== 'boolean') return null;
  const on = invert ? !s.value : s.value;
  return <ToggleField label={label} description={s.said || description} checked={on} onChange={(v: boolean) => void s.set(invert ? !v : v)} />;
}

const NBSP = '\u00a0';
const minutes = (m: number) => (m >= 60 && m % 60 === 0 ? `${m / 60}${NBSP}h` : `${m}${NBSP}min`);

// ---- Image -----------------------------------------------------------------------------------------------------------------

/** « Garder cette résolution ? »: B and the first focus are « Revenir » ; without an answer the mode before comes back after
 * 15 s. One sentence, no countdown second by second (no endless motion), « dans 5 s » near the end. */
export function KeepResolution({ before, after, revert, keep, closeModal }: { before: string; after: string; revert: () => void; keep: () => void; closeModal?: () => void }) {
  const [late, setLate] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLate(true), REVERT_MS - 5000); return () => clearTimeout(t); }, []);
  const button = (id: 'back' | 'keep', words: string) => <CxButton key={id} kind={id === 'back' ? 'main' : 'plain'} autoFocus={id === 'back'} data-cx-keep={id}
    onClick={() => { (id === 'back' ? revert : keep)(); closeModal?.(); }} legend={{ ok: words, cancel: tr('Revenir', 'Switch back') }} style={{ minWidth: '10em' }}>{words}</CxButton>;
  return <ModalRoot closeModal={closeModal} onCancel={() => { revert(); closeModal?.(); }}>
    <CxStyle />
    <div style={{ display: 'flex', flexDirection: 'column', gap: cxSpace('l'), color: cx.text, maxWidth: 'min(720px, 80vw)' }}>
      <div style={{ fontSize: cxFont('title'), fontWeight: 700 }}>{tr('Garder cette résolution ?', 'Keep this resolution?')}</div>
      <div style={{ fontSize: cxFont('body'), lineHeight: 1.45 }}>{late
        ? tr(`Retour à ${before} dans 5 s.`, `Switching back to ${before} in 5 s.`)
        : tr(`L’image est maintenant en ${after}. Sans réponse, la console revient à ${before} dans 15 s.`, `The display is now ${after}. If you don’t answer, it switches back to ${before} in 15 s.`)}</div>
      <Focusable flow-children="row" style={{ display: 'flex', flexWrap: 'wrap', gap: cxSpace('m'), justifyContent: 'flex-end' }}>
        {button('back', tr(`Revenir à ${before}`, `Switch back to ${before}`))}{button('keep', tr('Garder', 'Keep'))}
      </Focusable>
    </div>
  </ModalRoot>;
}

/** Writes a plan of displayMode: the mode, or « Automatique ». */
async function applyBack(display: number, back: Back): Promise<boolean> {
  return back.kind === 'auto' ? S.clearDisplayMode(display) : S.setDisplayMode(display, back.mode, back.rgbRange);
}

/** « Enregistrement de parties »: Steam's own page, where it records a game. Only when Steam has it (its settings carry the
 * recording's mode). A console whose chip compresses no video (BC-250) is told so before, once, in plain words. */
export function recordingLink(mode: unknown, hardware: unknown): { route: string; label: string; hint: string } | null {
  if (typeof mode !== 'number') return null;
  return { route: '/settings/gamerecording', label: tr('Enregistrement de parties (Steam)', 'Game recording (Steam)'),
    hint: hardware === false
      ? tr('Cette console n’a pas d’encodeur vidéo matériel utilisable : le processeur s’en charge, et un jeu exigeant peut ralentir pendant l’enregistrement.', 'This console has no usable hardware video encoder: the processor does the work, and a demanding game may slow down while recording.')
      : tr('Enregistrer en arrière-plan, qualité, place prise.', 'Background recording, quality, space used.') };
}

export function DisplayBody() {
  const [d, setD] = useState<S.DisplayInfo | null | undefined>(undefined);
  const [said, setSaid] = useState<{ tone: CxTone; text: string } | null>(null);
  const [round, setRound] = useState(0);
  const [playing] = useState(gameRunning);
  const pending = useRef<ReturnType<typeof revertTimer> | null>(null);
  useEffect(() => {
    let over = false;
    void S.displayState().then((x) => { if (!over) setD(x); });
    return () => { over = true; };
  }, [round]);
  useEffect(() => {
    // a change made elsewhere (Steam's page, the TV) is read again
    // never cancelled here: our own SetMode is a change too, and a way back pending outlives the page (it is the safety)
    const stop = S.onDisplayChanged(() => setRound((n) => n + 1));
    return () => { stop?.(); };
  }, []);
  const [encoder, setEncoder] = useState<any>(undefined);
  useEffect(() => { let over = false; void videoEncoder().then((x) => { if (!over) setEncoder(x?.hardware); }).catch(() => undefined); return () => { over = true; }; }, []);
  const recording = recordingLink(S.clientSetting('gamerecording_background_mode'), encoder);
  const hdr = S.clientSetting('gamescope_hdr_enabled');
  const under = S.underscan();
  const night = S.nightMode();
  const current = d?.modes.find((m) => m.id === d.current);
  const auto = tr('Automatique', 'Automatic');
  const pick = async (key: string) => {
    if (!d) return;
    const plan = planChange(d, key, gameRunning());
    if (plan.kind === 'none') { if (plan.why === 'game') setSaid({ tone: 'info', text: tr('À régler une fois le jeu fermé.', 'Can be changed once the game is closed.') }); return; }
    const before = d.override === false ? auto : current ? sizeWords(current) : auto;
    const after = plan.kind === 'auto' ? auto : sizeWords(d.modes.find((m) => m.id === plan.mode)!);
    const ok = plan.kind === 'auto' ? await S.clearDisplayMode(plan.display) : await S.setDisplayMode(plan.display, plan.mode, plan.rgbRange);
    if (!ok) { setSaid({ tone: 'error', text: tr('Steam a refusé ce mode.', 'Steam refused this mode.') }); setRound((n) => n + 1); return; }
    setSaid(null);
    let modal: { Close: () => void } | null = null;
    const timer = revertTimer(() => { void applyBack(plan.display, plan.back).then(() => setRound((n) => n + 1)); try { modal?.Close(); } catch { /* closed */ } },
      { set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t) });
    pending.current = timer;
    try {
      modal = showModal(<KeepResolution before={before} after={after} revert={() => timer.back()} keep={() => { timer.keep(); setRound((n) => n + 1); }} />, undefined,
        { fnOnClose: () => { /* B or a click outside: KeepResolution's onCancel went back already */ } });
    } catch { /* no dialog: the timer still brings the mode back */ }
    setRound((n) => n + 1);
  };
  const list = choices(d || null, auto);
  return <>
    <PanelSection title={tr('Téléviseur', 'TV')}>
      {d === undefined ? <CxStatusRow tone="busy" label={tr('Lecture de l’écran…', 'Reading the screen…')} />
        : d === null ? <CxStatusRow tone="info" label={tr('L’écran n’a pas pu être lu.', 'Couldn’t read the display.')}
          description={tr('Ses réglages sont dans l’affichage de Steam.', 'Its settings are in Steam’s display settings.')} />
          : <>
            {/* the screen in a player's words; the manufacturer's EDID name is kept for the technical details below */}
            <CxStatusRow tone="ok" label={screenWords(d, current, tr)}
              description={current ? tr(`${sizeWords(current)} à ${Math.round(current.hz)} Hz${d.override === false ? ' · choisi par la console' : ''}`, `${sizeWords(current)} at ${Math.round(current.hz)} Hz${d.override === false ? ' · set automatically' : ''}`) : undefined} />
            {said && <CxStatusRow tone={said.tone} label={said.text} />}
            {list.length > 1 && <DropdownItem label={tr('Résolution', 'Resolution')}
              description={playing ? tr('À régler une fois le jeu fermé.', 'Can be changed once the game is closed.') : tr('Pour l’interface et les jeux sans résolution propre. Sans confirmation, l’ancienne revient au bout de 15 s.', 'Used by the interface and by games without a resolution of their own. If you don’t confirm, the previous one comes back after 15 s.')}
              rgOptions={list.map((c) => ({ data: c.key, label: c.label }))} selectedOption={chosenKey(d)} disabled={playing} onChange={(o: any) => void pick(String(o.data))} />}
          </>}
      {/* HDR as a state: « activé » only when the TV really gets it (Steam's switch may be on for a TV that cannot) */}
      {(typeof hdr === 'boolean' || d) && <CxStatusRow tone={d?.hdrActive ? 'ok' : 'info'} label={d?.hdrActive ? tr('HDR activé', 'HDR on')
        : d?.hdr === false ? tr('HDR non pris en charge par cet écran', 'HDR not supported by this display')
          : tr('HDR désactivé', 'HDR off')} />}
    </PanelSection>
    {(under || night) && <PanelSection title={tr('Image', 'Picture')}>
      {under && <UnderscanRows start={under} />}
      {night && <NightRows start={night} />}
    </PanelSection>}
    {d?.name ? <PanelSection>
      <CxMore title={tr('Détails techniques', 'Technical details')}>
        <CxRow label={tr('Nom donné par l’écran', 'Name reported by the display')} description={d.name} />
        {d.widthMm && d.heightMm ? <CxRow label={tr('Taille de l’image', 'Picture size')} description={`${Math.round(d.widthMm / 10)} × ${Math.round(d.heightMm / 10)}\u00a0cm`} /> : null}
      </CxMore>
    </PanelSection> : null}
    <SteamLinks links={[{ route: '/settings/display', label: tr('Réglages d’affichage de Steam', 'Steam’s display settings'), hint: tr('Autres modes et fréquences, couleurs, mise à l’échelle.', 'Other modes and refresh rates, color, scaling.') },
      ...(recording ? [recording] : [])]} />
  </>;
}

function UnderscanRows({ start }: { start: { on: boolean; level: number } }) {
  const [on, setOn] = useState(start.on);
  const [size, setSize] = useState(Math.round((1 - start.level) * 100));
  const send = useRef(coalesce((v: number) => { S.setUnderscan(true, 1 - v / 100); }, 80)).current;
  return <>
    <ToggleField label={tr('Réduire l’image', 'Shrink the picture')} description={tr('Si le téléviseur coupe les bords de l’image.', 'Use this if your TV cuts off the edges of the picture.')}
      checked={on} onChange={(v: boolean) => { if (S.setUnderscan(v, v ? 1 - size / 100 : null)) setOn(v); }} />
    {on && <CxSliderRow label={tr('Taille de l’image', 'Picture size')} value={size} step={4} format={(v) => cxFmt.percent(v)} onChange={(v) => { setSize(v); send.push(v); }} />}
  </>;
}

function NightRows({ start }: { start: { on: boolean; strength: number } }) {
  const [on, setOn] = useState(start.on);
  const [strength, setStrength] = useState(Math.round(start.strength * 100));
  const send = useRef(coalesce((v: number) => { S.setNightStrength(v / 100); }, 80)).current;
  return <>
    <ToggleField label={tr('Mode nuit', 'Night mode')} description={tr('Des couleurs plus chaudes le soir. Son horaire se règle dans Steam.', 'Warmer colors in the evening. Set its schedule in Steam.')}
      checked={on} onChange={(v: boolean) => { if (S.setNightMode(v)) setOn(v); }} />
    {on && <CxSliderRow label={tr('Intensité', 'Strength')} value={strength} step={5} format={(v) => cxFmt.percent(v)} onChange={(v) => { setStrength(v); send.push(v); }} />}
  </>;
}

// ---- Son -------------------------------------------------------------------------------------------------------------------

/** « Sortie »: the volume, « Sourdine », the output when there are several. Steam's own audio when it is there (its slider,
 * its volume followed when the remote or the quick menu moves it), the console's sound server otherwise. */
/** what the rubric last read (Steam's audio, the sound server), drawn at once when it opens again while it reads
 * anew — and what a test of the rubric starts from. */
export const audioMemory: { steam: S.AudioState | null | undefined; server: { ok: boolean; muted?: boolean | null; volume?: number | null } | null } = { steam: undefined, server: null };
const activeVolume = (a: S.AudioState | null | undefined) => {
  const dev = a?.outputs.find((o) => o.id === a.active);
  return dev && dev.volume !== null ? Math.round(dev.volume * 100) : null;
};
export function OutputRows() {
  const [steamAudio, setSteamAudioNow] = useState<S.AudioState | null | undefined>(audioMemory.steam);
  const [server, setServerNow] = useState<{ ok: boolean; muted?: boolean | null; volume?: number | null } | null>(audioMemory.server);
  const setSteamAudio = (a: S.AudioState | null | undefined) => { audioMemory.steam = a; setSteamAudioNow(a); };
  const setServer = (f: typeof server | ((s: typeof server) => typeof server)) => setServerNow((s) => {
    const next = typeof f === 'function' ? f(s) : f;
    audioMemory.server = next;
    return next;
  });
  const [volume, setVolume] = useState<number | null>(() => activeVolume(audioMemory.steam));
  const moved = useRef(0), activeId = useRef<number | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const read = () => {
    void S.audioState().then((a) => {
      setSteamAudio(a);
      activeId.current = a?.active ?? null;
      const dev = a?.outputs.find((o) => o.id === a.active);
      if (dev && dev.volume !== null && Date.now() - moved.current > 600) setVolume(Math.round(dev.volume * 100));
    });
    void audioState().then((r) => { setServer(r?.ok ? r : { ok: false }); }).catch(() => setServer({ ok: false }));
  };
  useEffect(() => {
    read();
    const stop = S.onVolumeChanged((id, v) => {
      if (Date.now() - moved.current < 600) return;     // our own slider moving: its value is the one shown
      if (id === activeId.current) setVolume(Math.round(v * 100));
    });
    return () => { stop?.(); };
  }, []);
  const active = steamAudio?.outputs.find((o) => o.id === steamAudio.active) || null;
  const viaSteam = !!active && active.volume !== null;
  const shown = viaSteam ? volume : server?.volume ?? null;
  const viaSteamRef = useRef<number | null>(null);
  viaSteamRef.current = viaSteam ? active!.id : null;
  // Steam's SetDeviceVolume takes the output's mute off. The mute wanted is taken once at the start of the gesture
  // (volumeMute.ts); while the mute is wanted, the volume is written by the sound server (wpctl set-volume keeps the
  // mute), never by Steam.
  const mutedRef = useRef<boolean | null>(null);
  mutedRef.current = typeof server?.muted === 'boolean' ? server.muted : null;
  const keeper = useRef(volumeMuteKeeper({
    steamWrite: (v) => viaSteamRef.current !== null && S.setDeviceVolume(viaSteamRef.current, v / 100),
    serverWrite: (v) => audioSet(v, null), muteSet: (m) => audioSet(null, m),
    shown: (r) => { if (r?.ok) setServer(r); }, failed: () => setSaid(NOT_WRITTEN()),
  }, () => mutedRef.current)).current;
  const send = useRef(coalesce((v: number) => {
    if (viaSteamRef.current !== null) keeper.write(v);
    else void audioSet(v, null).then((r) => { if (!r?.ok) setSaid(NOT_WRITTEN()); else setServer(r); }).catch(() => setSaid(NOT_WRITTEN()));
  }, 80)).current;
  const outputs = steamAudio?.outputs || [];
  return <>
    {shown !== null && <CxSliderRow label={tr('Volume', 'Volume')} description={said || undefined} value={shown} step={5} format={(v) => cxFmt.percent(v)}
      onChange={(v) => { moved.current = Date.now(); setSaid(null); if (viaSteam) setVolume(v); else setServer((s) => (s ? { ...s, volume: v } : s)); send.push(v); }} />}
    {typeof server?.muted === 'boolean' && <ToggleField label={tr('Sourdine', 'Mute')} checked={server.muted}
      description={tr('Coupe le son de cette sortie jusqu’à ce que vous le remettiez, ici ou avec la télécommande.', 'Silences this output until you turn the sound back on, here or with the remote.')}
      onChange={(v: boolean) => { setServer((s) => (s ? { ...s, muted: v } : s)); void keeper.choose(v); }} />}
    {outputs.length > 1 && <DropdownItem label={tr('Sortie', 'Output')} description={tr('« Automatique » laisse la console choisir.', '“Automatic” lets the console pick one.')}
      rgOptions={[{ data: 'auto', label: tr('Automatique', 'Automatic') }, ...outputLabels(outputs).map((label, i) => ({ data: outputs[i].id, label }))]}
      selectedOption={steamAudio?.override ?? 'auto'} onChange={(o: any) => { if (S.setOutput(o.data === 'auto' ? null : Number(o.data))) setTimeout(read, 500); }} />}
  </>;
}

/** « Sons de l’interface » (Steam's own switch) and « Audio mono » (Steam's audio store; shown only when it offers it). */
export function InterfaceSoundRows() {
  return <SettingToggle k="enable_ui_sounds" label={tr('Sons de l’interface', 'Interface sounds')} description={tr('Les sons de la croix, de A et de B.', 'Sounds for the D-pad, A and B.')} />;
}
export function MonoRow() {
  const [m, setM] = useState(() => S.monoAudio());
  if (!m) return null;
  return <PanelSection title={tr('Accessibilité', 'Accessibility')}>
    <ToggleField label={tr('Audio mono', 'Mono audio')} description={tr('La gauche et la droite jouent le même son.', 'Left and right play the same sound.')} checked={m.on}
      onChange={(v: boolean) => { if (S.setMonoAudio(v)) setM(S.monoAudio() ?? { on: v }); }} />
  </PanelSection>;
}

// ---- Manettes ----------------------------------------------------------------------------------------------------------------
// the rubric says the truth of the console. Without a Bluetooth adapter (a BC-250), no way to Steam's
// Bluetooth page (it would look for nothing): one sentence says that a controller plugs in by USB, itself or its receiver, and the Bluetooth section and
// link are not drawn. A controller made by a program (the phone's remote, a remote input tool) is « Virtuelle », never « USB »
// (the kernel's word, bluetooth.pads). A controller is named by Steam's word for its type (« Manette Xbox 360 »), never by
// the device's own string (« Xbox 360 Controller »).

const linkWords = (l: S.Controller['link']) => (l === 'usb' ? 'USB' : l === 'bluetooth' ? 'Bluetooth' : tr('Sans fil', 'Wireless'));
export const LOW_BATTERY = 25;
export const CONTROLLERS_EVERY_MS = 5000;
const inputPads = callable<[], any>('input_pads');

/** What the rubric can say of Bluetooth: 'none' (no adapter, or BlueZ absent), 'stopped' (an adapter, its service not
 * running), 'on' / 'off' (powered or not), 'unknown' (not read yet, or no answer). */
export function bluetoothState(bt: any): 'none' | 'stopped' | 'on' | 'off' | 'unknown' {
  if (bt === undefined || bt === null || bt.error) return 'unknown';
  if (!bt.present) return 'none';
  if (bt.service === false) return 'stopped';
  return bt.powered ? 'on' : 'off';
}

/** `start`: what was read already (the tests draw each state of Bluetooth and of the kernel without running the effects). */
export function ControllersBody({ start }: { start?: { bt?: any; kernel?: any[] | null } } = {}) {
  const [list, setList] = useState<S.Controller[] | null>(() => S.controllers());
  const [kernel, setKernel] = useState<any[] | null>(start?.kernel ?? null);
  const [bt, setBt] = useState<any>(start?.bt);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    // read again every 5 s while the rubric is shown (batteries, a controller plugged in), never once it is gone
    let over = false;
    const readKernel = () => { void inputPads().then((r) => { if (!over) setKernel(Array.isArray(r) ? r : null); }).catch(() => { if (!over) setKernel(null); }); };
    readKernel();
    const t = setInterval(() => { setList(S.controllers()); readKernel(); }, CONTROLLERS_EVERY_MS);
    void bluetoothOverview().then((r) => { if (!over) setBt(r || { present: false }); }).catch(() => { if (!over) setBt(null); });
    return () => { over = true; clearInterval(t); };
  }, []);
  const off = useClientSetting<number>('controller_power_off_timeout');
  const offValues = [...CONTROLLER_OFF_VALUES];
  const state = bluetoothState(bt);
  const pairing = state === 'on' || state === 'off';
  // a wireless controller through its own receiver (no Bluetooth) turns itself off too
  const wireless = pairing || (list || []).some((c) => c.link !== 'usb');
  return <>
    <PanelSection title={tr('Manettes', 'Controllers')}>
      {list === null ? <CxStatusRow tone="info" label={tr('Les manettes n’ont pas pu être lues ici.', 'The controllers could not be read here.')} />
        : !list.length ? <CxStatusRow tone="info" label={tr('Aucune manette n’est branchée.', 'No controller is connected.')} />
          : list.map((c) => {
            const low = c.battery !== null && c.battery < LOW_BATTERY && !c.charging;
            const virtual = S.isVirtualPad(c, kernel);
            return <CxRow key={c.index} label={<span style={{ display: 'flex', alignItems: 'center', gap: cxSpace('m') }}><FaGamepad aria-hidden="true" style={{ flex: '0 0 auto' }} />{c.typeName || c.name || tr('Manette', 'Controller')}</span>}
              description={virtual ? tr('Créée par un logiciel (télécommande du téléphone, accès à distance) : ce n’est pas une manette branchée.', 'Created by software (phone remote, remote access), not a physical controller.') : undefined}
              onActivate={() => { if (c.rumble && !virtual) setSaid(S.identifyController(c.index) ? null : NOT_WRITTEN()); }} legend={{ ok: c.rumble && !virtual ? tr('Identifier', 'Identify') : '' }}>
              <span style={{ display: 'flex', gap: cxSpace('s'), alignItems: 'center' }}>
                <CxChip>{virtual ? tr('Virtuelle', 'Virtual') : linkWords(c.link)}</CxChip>
                {!virtual && c.battery !== null && <CxChip tone={low ? 'warn' : undefined}>{c.charging ? tr(`En charge · ${cxFmt.percent(c.battery)}`, `Charging · ${cxFmt.percent(c.battery)}`) : tr(`Pile ${cxFmt.percent(c.battery)}`, `Battery ${cxFmt.percent(c.battery)}`)}</CxChip>}
              </span>
            </CxRow>;
          })}
      {said && <CxStatusRow tone="error" label={said} />}
      {pairing ? <SteamLink route="/settings/bluetooth" label={tr('Ajouter une manette', 'Add a controller')} hint={tr('En USB, il suffit de la brancher. Sans fil, l’appairage se fait dans les réglages Bluetooth de Steam.', 'USB controllers just need to be plugged in. Pair wireless ones in Steam’s Bluetooth settings.')} />
        : state === 'none' ? <CxStatusRow tone="info" label={tr('Branchez une manette en USB, ou son récepteur sans fil.', 'Plug in a controller by USB, or its wireless receiver.')}
          description={tr('Pour le Bluetooth, il faut un adaptateur : cette console n’en a pas.', 'Bluetooth needs an adapter: this console doesn’t have one.')} />
          : state === 'stopped' ? <CxStatusRow tone="info" label={tr('Branchez une manette en USB, ou son récepteur sans fil.', 'Plug in a controller by USB, or its wireless receiver.')}
            description={tr('Le Bluetooth de la console est arrêté : une manette ne peut pas s’y connecter sans récepteur.', 'Bluetooth isn’t running on this console, so a controller can’t connect without its receiver.')} />
            : null}
    </PanelSection>
    {typeof off.value === 'number' && wireless && <PanelSection title={tr('Réglages', 'Settings')}>
      <DropdownItem label={tr('Éteindre les manettes sans fil après', 'Turn wireless controllers off after')} description={off.said || tr('Une manette sans fil laissée de côté s’éteint seule.', 'An idle wireless controller turns itself off.')}
        rgOptions={(offValues.includes(off.value as any) ? offValues : [...offValues, off.value]).map((v) => ({ data: v, label: v === 9999 ? tr('Jamais', 'Never') : minutes(v) }))}
        selectedOption={off.value} onChange={(o: any) => void off.set(Number(o.data))} />
    </PanelSection>}
    {(pairing || (bt && bt.error)) && <PanelSection title="Bluetooth">
      {bt?.error ? <CxStatusRow tone="info" label={tr('Le Bluetooth n’a pas répondu.', 'Bluetooth did not answer.')} />
        : <>
          <CxStatusRow tone={bt.powered ? 'ok' : 'info'} label={bt.powered
            ? tr(`Bluetooth activé · ${bt.devices.length} appareil${bt.devices.length > 1 ? 's' : ''} associé${bt.devices.length > 1 ? 's' : ''}`, `Bluetooth on · ${bt.devices.length} paired device${bt.devices.length === 1 ? '' : 's'}`)
            : tr('Bluetooth désactivé', 'Bluetooth off')} description={bt.powered ? undefined : tr('Il s’active dans les réglages Bluetooth de Steam.', 'Turn it on in Steam’s Bluetooth settings.')} />
          {bt.devices.map((x: any) => <CxRow key={x.id} label={<span data-cx-private="">{x.name || tr('Appareil', 'Device')}</span>}
            description={x.kind === 'controller' ? tr('Manette', 'Controller') : x.kind === 'audio' ? tr('Casque ou enceinte', 'Headset or speaker') : x.kind === 'input' ? tr('Clavier ou souris', 'Keyboard or mouse') : undefined}>
            <span style={{ display: 'flex', gap: cxSpace('s') }}>
              <CxChip tone={x.connected ? 'ok' : undefined}>{x.connected ? tr('Connecté', 'Connected') : tr('Pas connecté', 'Not connected')}</CxChip>
              {x.battery !== null && x.battery !== undefined && <CxChip tone={x.battery < LOW_BATTERY ? 'warn' : undefined}>{tr(`Pile ${cxFmt.percent(x.battery)}`, `Battery ${cxFmt.percent(x.battery)}`)}</CxChip>}
            </span>
          </CxRow>)}
        </>}
    </PanelSection>}
    <SteamLinks links={[{ route: '/settings/controller', label: tr('Réglages des manettes de Steam', 'Steam’s controller settings'), hint: tr('Ordre des joueurs, Steam Input, paramètres avancés.', 'Player order, Steam Input, advanced settings.') },
      ...(pairing ? [{ route: '/settings/bluetooth', label: tr('Réglages Bluetooth de Steam', 'Steam’s Bluetooth settings'), hint: tr('Appairer, oublier, activer.', 'Pair, forget or turn on devices.') }] : [])]} />
  </>;
}

// ---- Alimentation et repos -------------------------------------------------------------------------------------------------

export const SAVER_KEY = 'system_idle_screensaver_ac_sec';
export const SLEEP_KEYS = ['system_idle_suspend_ac_sec', 'system_idle_suspend_battery_sec'] as const;
const delayWords = (s: number) => (s <= 0 ? tr('Jamais', 'Never') : s < 3600 ? `${Math.round(s / 60)}${NBSP}min` : `${Math.round(s / 360) / 10}${NBSP}h`.replace('.', french ? ',' : '.'));

export function PowerSteamRows() {
  const lease = idleLease();
  const [saver, setSaver] = useState<number | null>(() => lease.playerValue(SAVER_KEY));
  const [held, setHeld] = useState(() => lease.holders().length > 0);
  const [saverSaid, setSaverSaid] = useState<string | null>(null);
  const sleepAc = useClientSetting<number>(SLEEP_KEYS[0]);
  const sleepBat = useClientSetting<number>(SLEEP_KEYS[1]);
  const chooseSaver = async (v: number) => {
    if (!allowedWrite(SAVER_KEY, v)) { setSaverSaid(NOT_WRITTEN()); return; }
    setSaver(v); setSaverSaid(null);
    const r = lease.setPlayer(SAVER_KEY, v);
    if (!r) { setSaverSaid(NOT_WRITTEN()); setSaver(lease.playerValue(SAVER_KEY)); return; }
    if (r === 'written') {
      await new Promise((res) => setTimeout(res, 1000));
      const now = lease.playerValue(SAVER_KEY);
      setSaver(now);
      if (now !== v) setSaverSaid(NOT_KEPT());
    }
    setHeld(lease.holders().length > 0);
  };
  // the mains key only, as Steam's page on mains shows it (a BC-250 has no battery: its battery key, even at 15 min, does
  // nothing); the battery's too when the console has one
  const battery = S.hasBattery();
  const sleeping = (typeof sleepAc.value === 'number' && sleepAc.value > 0) || (battery && typeof sleepBat.value === 'number' && sleepBat.value > 0);
  const values = [...SCREENSAVER_VALUES] as number[];
  return <>
    {saver !== null && <PanelSection title={tr('Écran de veille', 'Screen saver')}>
      <DropdownItem label={tr('Démarrer l’écran de veille après', 'Start the screen saver after')}
        description={saverSaid || (held ? tr('Repoussé en ce moment par une vidéo ou la télécommande. Votre choix s’appliquera dès qu’elles auront fini.', 'Delayed right now by a video or the remote. Your choice applies once they’re done.') : undefined)}
        rgOptions={(values.includes(saver) ? values : [...values, saver].sort((a, b) => a - b)).map((v) => ({ data: v, label: delayWords(v) }))}
        selectedOption={saver} onChange={(o: any) => void chooseSaver(Number(o.data))} />
      <SteamLink route="/settings/customization" label={tr('Réglages de personnalisation de Steam', 'Steam’s customization settings')} hint={tr('L’économiseur d’écran et la vidéo de démarrage.', 'The screen saver and the startup movie.')} />
    </PanelSection>}
    {typeof sleepAc.value === 'number' && <PanelSection title={tr('Veille du système', 'System sleep')}>
      {sleeping ? <>
        <CxStatusRow tone="warn" label={tr(`La veille est réglée sur ${delayWords(Math.max(Number(sleepAc.value) || 0, battery ? Number(sleepBat.value) || 0 : 0))} : la console risque de ne pas se réveiller.`, `Sleep is set to ${delayWords(Math.max(Number(sleepAc.value) || 0, battery ? Number(sleepBat.value) || 0 : 0))}: the console may not wake up.`)}
          description={sleepAc.said || sleepBat.said || tr('Le Repos remplace la veille : écran noir, jeu en pause, extinction après quelques heures.', 'Rest replaces sleep: the screen goes black, the game is paused, and the console turns off after a few hours.')} />
        <ButtonItem onClick={() => { if (Number(sleepAc.value) > 0) void sleepAc.set(0); if (battery && Number(sleepBat.value) > 0) void sleepBat.set(0); }}>{tr('Couper la veille', 'Turn sleep off')}</ButtonItem>
      </> : <CxStatusRow tone="ok" label={tr('La veille reste coupée : cette console ne sait pas en sortir. Le Repos la remplace.', 'Sleep stays off because this console can’t wake from it. Rest takes its place.')} />}
    </PanelSection>}
  </>;
}

// ---- Connexions --------------------------------------------------------------------------------------------------------------

export function NetworkRows() {
  const [n, setN] = useState<S.NetworkState | null>(() => S.network());
  const [busy, setBusy] = useState(false);
  if (!n) return null;
  const tone: CxTone = n.internet && n.steam ? 'ok' : n.network ? 'warn' : 'error';
  const how = n.wired === null ? '' : n.wired ? tr('Câble', 'Wired') : 'Wi-Fi';
  const label = !n.network ? tr('Pas de réseau', 'No network')
    : [how, n.internet ? 'Internet' : tr('pas d’Internet', 'no Internet'), n.steam ? 'Steam' : tr('Steam injoignable', 'Steam unreachable')].filter(Boolean).join(' · ');
  const again = () => { if (busy || !S.recheckNetwork()) return; setBusy(true); setTimeout(() => { setN(S.network()); setBusy(false); }, 3000); };
  const flipWifi = async (on: boolean) => {
    if (!on && n.wired === false) {
      if (!(await confirmDestructive({ title: tr('Couper le Wi-Fi ?', 'Turn Wi-Fi off?'), loss: [tr('La console perd le réseau.', 'The console loses the network.')], confirm: tr('Couper', 'Turn off') }))) return;
    }
    if (S.setWifi(on)) setTimeout(() => setN(S.network()), 800);
  };
  return <PanelSection title={tr('État', 'Status')}>
    <CxStatusRow tone={busy ? 'busy' : tone} label={busy ? tr('Vérification…', 'Checking…') : label} />
    <ButtonItem onClick={again} legend={{ ok: tr('Revérifier', 'Check again') }}>{tr('Revérifier la connexion', 'Check the connection again')}</ButtonItem>
    {n.wifiDevice && <ToggleField label="Wi-Fi" description={tr('Le réseau se choisit dans les réglages Internet de Steam.', 'Choose a network in Steam’s Internet settings.')} checked={n.wifiOn} onChange={(v: boolean) => void flipWifi(v)} />}
  </PanelSection>;
}

// ---- Mises à jour --------------------------------------------------------------------------------------------------------

export function SteamUpdateRows() {
  const [u, setU] = useState<S.SteamUpdate | null>(() => S.steamUpdate());
  const [asked, setAsked] = useState(false);
  const timers = useRef<any[]>([]);
  useEffect(() => () => { timers.current.forEach((t) => clearTimeout(t)); }, []);
  if (!u) return null;
  const words = u.state === 'ready' ? tr('Mise à jour de Steam prête : elle s’installera au prochain redémarrage de Steam.', 'A Steam update is ready. It installs the next time Steam restarts.')
    : u.state === 'available' ? tr('Mise à jour de Steam disponible.', 'Steam update available.')
      : u.state === 'busy' ? tr('Steam cherche ou télécharge sa mise à jour…', 'Steam is checking or downloading its update…')
        : tr('Steam est à jour.', 'Steam is up to date.');
  const check = () => {
    if (!S.checkSteamUpdates()) return;
    setAsked(true);
    timers.current = [2000, 5000, 10000, 20000].map((ms) => setTimeout(() => setU(S.steamUpdate()), ms));
  };
  return <PanelSection title="Steam">
    <CxStatusRow tone={u.state === 'current' ? 'ok' : u.state === 'busy' ? 'busy' : 'info'} label={words}
      description={u.checked ? tr(`Dernière recherche : ${cxFmt.date(u.checked * 1000)}.`, `Last checked: ${cxFmt.date(u.checked * 1000)}.`) : undefined} />
    <ButtonItem onClick={check} description={asked ? tr('Recherche demandée.', 'Checking…') : tr('L’installer redémarre Steam : cela se fait dans les réglages système de Steam.', 'Installing it restarts Steam, so do that from Steam’s system settings.')}>
      {tr('Rechercher les mises à jour de Steam', 'Check for Steam updates')}</ButtonItem>
  </PanelSection>;
}

// ---- Système -----------------------------------------------------------------------------------------------------------------

const LANGUAGES: Record<string, string> = { french: 'Français', english: 'English', german: 'Deutsch', spanish: 'Español', italian: 'Italiano', portuguese: 'Português', brazilian: 'Português (Brasil)', japanese: '日本語' };

/** The plugins of the console and their versions (« À propos » is the one place where their names are written). */
export const CONSOLE_PLUGINS = ['NovaHome', 'ConsoleDeck', 'MediaDeck', 'GameDeck', 'ROMDeck', 'DeckLink', 'SplitDeck', 'SkullKey'];
export function consolePlugins(loader: any = (globalThis as any).DeckyPluginLoader): { name: string; version: string }[] {
  try {
    const list: any[] = Array.isArray(loader?.plugins) ? loader.plugins : [];
    return CONSOLE_PLUGINS.map((name) => list.find((p) => p?.name === name)).filter(Boolean).map((p: any) => ({ name: String(p.name), version: String(p.version || '') }));
  } catch { return []; }
}

export function SystemBody() {
  const [info, setInfo] = useState<S.SystemInfo | null | undefined>(undefined);
  const [lt, setLt] = useState<{ language: string; timeZone: string } | null>(null);
  useEffect(() => {
    let over = false;
    void S.systemInfo().then((x) => { if (!over) setInfo(x); });
    void S.languageAndTime().then((x) => { if (!over) setLt(x); });
    return () => { over = true; };
  }, []);
  const decky = (() => { try { const l = (globalThis as any).DeckyPluginLoader; const v = l?.deckyState?._versionInfo?.current ?? l?.version; return typeof v === 'string' ? v.replace(/^v/, '') : ''; } catch { return ''; } })();
  const plugins = consolePlugins();
  const line = (label: string, value: ReactNode) => <CxRow key={label} label={label} description={value} />;
  const found = Object.values(internalsStatus()), none = found.filter((f) => f.via === 'none').length;
  return <>
    <PanelSection title={tr('Langue et heure', 'Language and time')}>
      {line(tr('Langue', 'Language'), lt?.language ? `${LANGUAGES[lt.language] || lt.language} · ${tr('les plugins de la console suivent cette langue', 'the console’s plugins use this language too')}` : '…')}
      {lt?.timeZone ? line(tr('Fuseau horaire', 'Time zone'), lt.timeZone) : null}
      {line(tr('Format de l’heure', 'Time format'), twelveHours() ? tr('12 heures', '12 hours') : tr('24 heures', '24 hours'))}
      <SteamLink route="/settings/system" label={tr('Réglages système de Steam', 'Steam’s system settings')} hint={tr('Pour changer la langue, le fuseau horaire ou le format de l’heure.', 'Change the language, time zone or time format there.')} />
    </PanelSection>
    <PanelSection title={tr('À propos de la console', 'About this console')}>
      <ConsoleNameRow />
      {info === undefined ? <CxStatusRow tone="busy" label={tr('Chargement…', 'Loading…')} /> : info === null ? <CxStatusRow tone="info" label={tr('Steam n’a pas donné les informations du système.', 'Steam returned no system information.')} /> : <>
        {/* the system said without its distribution (named in the technical details only) */}
        {info.os && line(tr('Système', 'System'), 'Linux')}
        {info.cpu && line(tr('Processeur', 'Processor'), info.cpu)}
        {info.gpu && line(tr('Carte graphique', 'Graphics'), info.gpu)}
        {info.memoryMb ? line(tr('Mémoire', 'Memory'), cxFmt.bytes(info.memoryMb * 1024 * 1024)) : null}
        {info.steamVersion && line('Steam', info.steamVersion)}
      </>}
      {decky && line('Decky Loader', decky)}
      {plugins.length > 0 && line(tr('Plugins de la console', 'Console plugins'), plugins.map((p) => `${p.name} ${p.version}`.trim()).join(' · '))}
    </PanelSection>
    <PanelSection>
      <CxMore title={tr('Détails techniques', 'Technical details')}>
        {info?.os ? line(tr('Distribution', 'Distribution'), info.os) : null}
        {info?.kernel ? line(tr('Noyau', 'Kernel'), info.kernel) : null}
        {info?.bios ? line('BIOS', info.bios) : null}
        {info?.steamBuild ? line(tr('Build de Steam', 'Steam build'), info.steamBuild) : null}
        {line(tr('Client de Steam', 'Steam client'), clientKind() === 'esm' ? tr('nouveau (modules ES)', 'new (ES modules)') : clientKind() === 'webpack' ? tr('ancien (webpack)', 'old (webpack)') : tr('inconnu', 'unknown'))}
        {line(tr('Accès aux internes de Steam', 'Steam internals found'), tr(`${found.length - none} trouvés sur ${found.length}`, `${found.length - none} of ${found.length}`))}
      </CxMore>
    </PanelSection>
  </>;
}

// ---- Notifications, Apparence ------------------------------------------------------------------------------------------------

export function SteamNotificationRows() {
  return <PanelSection title={tr('Notifications de Steam', 'Steam’s notifications')}>
    <SettingToggle k="disable_toasts_in_game" invert label={tr('Pendant un jeu', 'During a game')} description={tr('Les notifications de Steam (amis, succès, téléchargements) par-dessus un jeu.', 'Show Steam notifications (friends, achievements, downloads) over a game.')} />
    <SettingToggle k="play_sound_on_toast" label={tr('Avec un son', 'With a sound')} description={tr('Le son de Steam quand une de ses notifications paraît.', 'Play Steam’s sound when a notification appears.')} />
    <SteamLink route="/settings/notifications" label={tr('Réglages de notifications de Steam', 'Steam’s notification settings')} hint={tr('Amis, e-mails, liste de souhaits.', 'Friends, email, wishlist.')} />
  </PanelSection>;
}

/** Steam's interface scale, read (changing it reshapes the whole interface: Steam's page). */
export function SteamScaleRows() {
  const s = S.windowSettings();
  const scale = typeof s?.flCurrentDisplayScaleFactor === 'number' ? Math.round(s.flCurrentDisplayScaleFactor * 100) : null;
  return <PanelSection title="Steam">
    {scale !== null && <CxRow label={tr('Échelle de l’interface de Steam', 'Steam’s interface scale')}
      description={s?.bDisplayIsUsingAutoScale ? tr(`Automatique (${cxFmt.percent(scale)})`, `Automatic (${cxFmt.percent(scale)})`) : cxFmt.percent(scale)} />}
    <SteamLink route="/settings/accessibility" label={tr('Réglages d’accessibilité de Steam', 'Steam’s accessibility settings')} hint={tr('Échelle, contraste, filtre de couleur.', 'Scale, contrast, color filter.')} />
  </PanelSection>;
}

/** « Animations réduites », one switch for the console and Steam: Steam's own key
 * follows the console's choice. */
export async function followReducedMotion(on: boolean): Promise<boolean> {
  return (await writeSetting('accessibility_reduce_motion', !!on, IO)).ok;
}
