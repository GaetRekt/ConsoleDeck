/* The page « Son » of « Paramètres de la console ».
 * One place for the sound, where the card « Son » used to open Steam's page only:
 *  - « Sortie »: the output in use and what the TV says it plays (a TV that only takes stereo PCM folds or loses 5.1 and
 *    7.1, so the page warns when the output is set to more channels than that), then Steam's own page;
 *  - « Haut-parleurs »: the speaker test (cards.tsx);
 *  - « Sons »: the rule of the console's notifications (silence for what informs, a short sound for an action or an error,
 *    the ring for a call — ui/console.tsx cxToast), then the plugins that make the sounds, under French names: the
 *    interface's sounds (Audio Loader, its pack and volume shown), one sound per notification (Decky Sound Toasts), the
 *    music of the games' pages (Game Theme Music), the volume per application (Mixer), the equalizer (DeckyEQ). Their
 *    panels open in the quick access menu: they keep their own settings (Audio Loader reads its own at its start only).
 *  - « Sons de la console »: the console's own pack for Audio Loader, carried by ConsoleDeck
 *    (soundpack.py): one row installs it, brings it up to date or selects it, and Audio Loader plays it at once
 *    (consoleSounds.ts).
 * Read once when the page opens (sound.py); nothing runs while it is closed. */
import { useEffect, useState } from 'react';
import { Focusable } from '@decky/ui';
import { CxSliderRow } from './hubSlider';
import { callable } from '@decky/api';
import { tr } from './i18n';
import { OnPage } from './shown';
import { SpeakerSection } from './cards';
import { openPluginPanel } from './appearance';
import { ButtonItem, CxStatusRow, PanelSection, PanelSectionRow } from './ui/dual';
import { CxRow, CxStatus, cxFmt, cxPageWidth } from './ui/console';
import { SettingsPage } from './ui/settingsPage';
import { setPrefs, usePrefs } from './prefs';
import { PACK_NAME, activePack, playPackNow, setSoundVolume, soundVolume } from './consoleSounds';
import { gainOf } from './soundVolume';
import { soundToastsFollow } from './soundToastsVolume';
import { trialToast } from './compactToast';
import { toastIcon } from './prefs';
import { FaTv } from 'react-icons/fa';
import type { CxLevel } from './ui/console';
import { InterfaceSoundRows, MonoRow, OutputRows, SteamLinks } from './hubPages';
import { outputWords } from './audioWords';
export { outputWords };

export const SOUND_ROUTE = '/consoledeck/sound';
const soundOverview = callable<[], any>('sound_overview');
const saveSettings = callable<[any], any>('save_settings');
const soundsStatus = callable<[], any>('console_sounds_status');
const soundsInstall = callable<[], any>('console_sounds_install');

/** The plugins of the sound, by their name in Decky, and what the page calls them. */
export const SOUND_PLUGINS: { plugin: string; title: [string, string]; hint: [string, string] }[] = [
  { plugin: 'Audio Loader', title: ['Sons de l’interface', 'Interface sounds'], hint: ['Le jeu de sons des menus et leur volume.', 'The sound pack of the menus, and its volume.'] },
  { plugin: 'Decky Sound Toasts', title: ['Sons par notification', 'Sounds per notification'], hint: ['Un son pour chaque genre de notification de Steam. Son volume suit « Volume des sons de l’interface ».', 'One sound for each kind of Steam notification. Its volume follows “Interface sound volume”.'] },
  { plugin: 'Game Theme Music', title: ['Musique des fiches', 'Game page music'], hint: ['La musique jouée sur la page d’un jeu.', 'Music played on a game’s page.'] },
  { plugin: 'Mixer', title: ['Volume par application', 'Volume per application'], hint: ['Le volume de chaque jeu ou application, à part.', 'A separate volume for each game or app.'] },
  { plugin: 'DeckyEQ', title: ['Égaliseur', 'Equalizer'], hint: ['Graves, médiums et aigus de la sortie.', 'Bass, mids and treble of the output.'] },
];

const loaded = (name: string) => { try { return !!(window as any).DeckyPluginLoader?.hasPlugin?.(name); } catch { return false; } };

/**A compressed format of the TV in clear — « Dolby Digital 5.1 », not « AC-3 (6) ». */
/** The ALSA name of a format (its ELD: « AC-3 », « E-AC-3/DD+ (Dolby Digital Plus) », « MLP », « DTS-HD »…) as a TV's box
 * calls it; the most specific first. */
const CODINGS: [RegExp, string][] = [[/E-AC-?3|DD\+|EAC3/i, 'Dolby Digital Plus'], [/MLP|TRUEHD/i, 'Dolby TrueHD'], [/AC-?3/i, 'Dolby Digital'],
  [/DTS-?HD/i, 'DTS-HD'], [/DTS/i, 'DTS'], [/ONE[- ]?BIT|DSD/i, 'SACD'], [/WMA/i, 'WMA Pro'], [/AAC/i, 'AAC'], [/MP3/i, 'MP3'], [/MPEG/i, 'MPEG']];
export const channelWords = (n: number) => (n >= 8 ? '7.1' : n >= 6 ? '5.1' : n === 2 ? tr('stéréo', 'stereo') : tr(`${n} canaux`, `${n} channels`));
export function codingWords(f: { coding: string; channels: number }): string {
  const raw = String(f.coding || '');
  const name = CODINGS.find(([re]) => re.test(raw))?.[1] || raw.replace(/\s*\(.*\)\s*$/, '');
  return f.channels > 0 ? `${name} ${channelWords(f.channels)}` : name;
}

/** « Stéréo PCM · son compressé : Dolby Digital 5.1, DTS 7.1 » from the TV's ELD. */
export function tvWords(s: { monitor?: string; pcm_channels: number; formats: { coding: string; channels: number }[] }): string {
  const pcm = s.pcm_channels === 2 ? tr('stéréo PCM', 'PCM stereo') : s.pcm_channels > 2 ? tr(`PCM ${s.pcm_channels} canaux`, `PCM ${s.pcm_channels} channels`) : tr('PCM', 'PCM');
  const packed = [...new Set(s.formats.filter((f) => f.coding.toUpperCase() !== 'LPCM').map(codingWords))];
  return [pcm, packed.length ? tr(`son compressé : ${packed.join(', ')}`, `compressed sound: ${packed.join(', ')}`) : ''].filter(Boolean).join(' · ');
}

/** « Sons de la console »: the console's pack, absent, older, not chosen, or in place and playing. */
function ConsoleSounds({ onDone }: { onDone: () => void }) {
  const [st, setSt] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ tone: 'warn' | 'error'; text: string } | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let over = false;
    void soundsStatus().then((r) => { if (!over) setSt(r?.ok ? r : { ok: false }); }).catch(() => { if (!over) setSt({ ok: false }); });
    return () => { over = true; };
  }, [round]);
  const run = async () => {
    if (busy) return;
    setBusy(true); setSaid(null);
    const r = await soundsInstall().catch(() => null);
    if (!r?.ok) setSaid({ tone: 'error', text: tr('Les sons de la console n’ont pas pu être installés.', 'The console’s sounds could not be installed.') });
    else if (!(await playPackNow())) setSaid({ tone: 'warn', text: tr('Les sons de la console sont posés : le chargeur de sons les jouera à son prochain démarrage.', 'The console’s sounds are installed. The sound loader will play them after it restarts.') });
    setBusy(false); setRound((n) => n + 1); onDone();
  };
  if (!st) return <CxStatusRow tone="busy" label={tr('Lecture des sons de la console…', 'Reading the console’s sounds…')} />;
  if (st.ok === false) return <CxStatusRow tone="error" label={tr('Les sons de la console n’ont pas pu être lus.', 'The console’s sounds could not be read.')} />;
  const playing = activePack();
  const chosen = st.selected && (!playing || playing === PACK_NAME);
  const done = st.state === 'current' && chosen;
  const about = tr('Les sons de la console, faits des deux notes de sa vidéo de démarrage : mi puis si.', 'The console’s own sounds, built from the two notes of its startup video: E, then B.');
  return <>
    {said && <CxStatusRow tone={said.tone} label={said.text} />}
    {/* one row, the same element before and after: the focus stays on it once the pack is in place (A then does nothing) */}
    <CxRow label={done ? <CxStatus tone="ok" label={tr('Sons de la console en place', 'Console sounds installed')} />
      : st.state === 'absent' ? tr('Installer les sons de la console', 'Install the console’s sounds')
        : st.state === 'old' ? tr('Mettre à jour les sons de la console', 'Update the console’s sounds')
          : tr('Choisir les sons de la console', 'Choose the console’s sounds')}
      description={busy ? tr('Installation…', 'Installing…') : !done && !st.loader ? tr('Le chargeur de sons manque : les sons attendront son installation.', 'The sound loader isn’t installed. The sounds will be used once it is.') : about}
      onActivate={() => { if (!done) void run(); }} legend={done || busy ? { ok: '' } : undefined} />
  </>;
}

/** What a notification sounds like, each heard here as it sounds on the console — the tool of a listening session in
 * front of the TV: the level's sound (ui/charter.ts cxSoundOf), a person's message its own sound (messageSound.ts), and
 * ConsoleDeck's own compact view above the buttons — never a notification of Steam, so nothing is left in its tray, and
 * never kept in the history. An information is silent: the line above the buttons says so, never a button that plays
 * nothing. From the quietest to the loudest. */
export type Listened = CxLevel | 'message';
export const LISTEN: { level: Listened; name: [string, string]; listen: [string, string]; rule: [string, string] }[] = [
  { level: 'message', name: ['Message', 'Message'], listen: ['Écouter un message', 'Play a message sound'], rule: ['Le son d’un message d’ami, le même que celui de Steam.', 'A friend’s message, the same sound as Steam’s.'] },
  { level: 'action', name: ['Action', 'Action'], listen: ['Écouter une action', 'Play an action sound'], rule: ['Un son court : une installation terminée, un disque à libérer.', 'A short sound: an install has finished, a disk needs space.'] },
  { level: 'error', name: ['Erreur', 'Error'], listen: ['Écouter une erreur', 'Play an error sound'], rule: ['Un son court et grave : ce qui était demandé a échoué.', 'A short, low sound: something you asked for failed.'] },
  { level: 'call', name: ['Appel', 'Call'], listen: ['Écouter un appel', 'Play a call sound'], rule: ['La sonnerie : quelqu’un appelle. Une invitation la sonne aussi, sauf pendant les heures calmes : elle attend le matin.', 'The ringtone: someone is calling. An invitation rings too, except during the quiet hours: it waits for the morning.'] },
];
export function listen(level: Listened) {
  const l = LISTEN.find((x) => x.level === level);
  if (!l) return false;
  const message = level === 'message';
  return trialToast({ title: tr(l.name[0], l.name[1]), body: tr(l.rule[0], l.rule[1]), icon: toastIcon(FaTv), level: message ? 'info' : level as CxLevel, ...(message ? { message: true } : {}) });
}

/** « 100 % » as every percentage of the page (cxFmt.percent: a thin no-break space in French, none in English): Steam's
 * slider writes the value, then this. */
export const PERCENT_SUFFIX = cxFmt.percent(0).replace(/^\d+/, '');
/** The volume of the interface's sounds, here (the hub's slider row, hubSlider.tsx): one slider for the console's sounds,
 * whoever plays them (soundVolume.ts) — kept by ConsoleDeck (`console_volume`) and given to Audio Loader when it runs (heard
 * at once); shown with Audio Loader's own volume while it runs, ConsoleDeck's otherwise. */
export function VolumeRow({ set, change }: { set: any; change: (patch: any) => Promise<unknown> | unknown }) {
  const [v, setV] = useState<number>(() => soundVolume() ?? gainOf(set?.console_volume ?? 100));
  const [said, setSaid] = useState(false);
  // the hub's own slider row — ◀ ▶ set the volume and never leave the row (Steam's SliderField in a
  // full-screen page let ◀ go to the rail)
  return <CxSliderRow label={tr('Volume des sons de l’interface', 'Interface sound volume')}
    // no line of help under it, unless the loader did not keep the setting
    description={said ? tr('Le chargeur de sons n’a pas gardé ce réglage.', 'The sound loader did not keep this setting.') : undefined}
    value={Math.round(v * 100)} min={0} max={100} step={5} format={(n) => cxFmt.percent(n)}
    onChange={(n: number) => {
      setV(n / 100);
      void Promise.resolve(change({ console_volume: n })).catch(() => undefined);
      soundToastsFollow(n);    // Sound Toasts' sounds under the same slider (soundToastsVolume.ts)
      if (soundVolume() !== null) void setSoundVolume(n / 100).then((ok) => setSaid(!ok)); else setSaid(false);
    }} />;
}

const layoutWords = (l: string) => (l === 'stereo' ? tr('stéréo', 'stereo') : l === 'mono' ? 'mono' : l === '5.1' || l === '7.1' ? l : tr(`${l} canaux`, `${l} channels`));

export function SoundPage() {
  const set = usePrefs();
  const [o, setO] = useState<any>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let over = false;
    void soundOverview().then((r) => { if (!over) setO(r?.ok ? r : { ok: false }); }).catch(() => { if (!over) setO({ ok: false }); });
    return () => { over = true; };
  }, [round]);
  const change = async (patch: any) => { const r = await saveSettings(patch).catch(() => null); if (r?.settings) setPrefs(r.settings); };
  const tv = o?.screens?.[0];
  const out = o?.output;
  const al = o?.audio_loader;
  const plugins = SOUND_PLUGINS.filter((p) => loaded(p.plugin));
  return <OnPage.Provider value={true}><SettingsPage title={tr('Audio', 'Audio')}>
    <Focusable flow-children="column" autoFocus style={{ maxWidth: cxPageWidth('settings') }}>
      <PanelSection title={tr('Sortie', 'Output')}>
        {/* The volume, « Sourdine », the output when there are several */}
        <OutputRows />
        {!o ? <CxStatusRow tone="busy" label={tr('Lecture de la sortie audio…', 'Reading the audio output…')} />
          : o.ok === false ? <CxStatusRow tone="error" label={tr('La sortie audio n’a pas pu être lue.', 'The audio output could not be read.')} />
            : <>
              <CxStatusRow tone={o.surround_risk ? 'warn' : 'ok'} label={out ? `${outputWords(out)} · ${layoutWords(out.layout)}` : tr('Sortie inconnue', 'Unknown output')}
                description={o.surround_risk ? tr('La sortie est réglée sur plus de canaux que le téléviseur n’en lit : choisissez la stéréo dans les réglages audio de Steam.', 'The output uses more channels than the TV can play. Choose stereo in Steam’s audio settings.') : undefined} />
              {tv && <CxStatusRow tone="info" label={tr(`Le téléviseur lit : ${tvWords(tv)}`, `The TV supports: ${tvWords(tv)}`)}
                description={tv.pcm_channels === 2 ? tr('Le 5.1 et le 7.1 ne lui arrivent pas tels quels : la console reste en stéréo.', 'This TV doesn’t take 5.1 or 7.1 directly, so the console stays in stereo.') : undefined} />}
            </>}
      </PanelSection>
      <SpeakerSection set={set} change={(p: any) => void change(p)} />
      <PanelSection title={tr('Sons', 'Sounds')}>
        <InterfaceSoundRows />
        <CxStatusRow tone="info" label={tr('Notifications de la console', 'Console notifications')}
          description={tr('Rien ne sonne pour une information (une mise à jour faite la nuit, un ami en ligne). Un son court pour une action à faire ou une erreur, celui de Steam pour un message, une sonnerie pour un appel.', 'Nothing plays for information (an update installed overnight, a friend coming online). A short sound when something needs you or fails, Steam’s own for a message, a ringtone for a call.')} />
        {LISTEN.map((l) => <PanelSectionRow key={l.level}><ButtonItem description={tr(l.rule[0], l.rule[1])}
          onClick={() => listen(l.level)} legend={{ ok: tr('Écouter', 'Listen') }}>{tr(l.listen[0], l.listen[1])}</ButtonItem></PanelSectionRow>)}
        <ConsoleSounds onDone={() => setRound((n) => n + 1)} />
        <VolumeRow set={set} change={change} />
        {plugins.map((p) => <PanelSectionRow key={p.plugin}><ButtonItem description={p.plugin === 'Audio Loader' && al
          ? tr(`${p.hint[0]} En ce moment : ${al.pack || 'aucun'}, volume ${cxFmt.percent(Math.round((al.sound_volume ?? 1) * 100))}.`, `${p.hint[1]} Now: ${al.pack || 'none'}, volume ${cxFmt.percent(Math.round((al.sound_volume ?? 1) * 100))}.`)
          : tr(p.hint[0], p.hint[1])} onClick={() => openPluginPanel(p.plugin)}>{tr(p.title[0], p.title[1])}</ButtonItem></PanelSectionRow>)}
        {!plugins.length && <CxStatusRow tone="info" label={tr('Aucun plugin de sons n’est installé.', 'No sound plugin is installed.')} />}
        <ButtonItem onClick={() => setRound((n) => n + 1)}>{tr('Relire', 'Refresh')}</ButtonItem>
      </PanelSection>
      <MonoRow />
      <SteamLinks links={[{ route: '/settings/audio', label: tr('Réglages audio de Steam', 'Steam’s audio settings'), hint: tr('Micro, disposition des haut-parleurs, réinitialisation.', 'Microphone, speaker layout, reset.') }]} />
    </Focusable>
  </SettingsPage></OnPage.Provider>;
}
