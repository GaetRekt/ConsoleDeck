/* The console's sound pack, carried by ConsoleDeck (py_modules/consoledeck/soundpack.py).
 * The backend puts the pack in ~/homebrew/sounds/BC250 Console and selects it in Audio Loader's config.json; Audio Loader reads
 * that file at its own start only, so its running frontend is told here: its backend lists the packs again (parse_packs,
 * get_sound_packs) and its state takes it as the active pack. Its state is the `globalStateClass` its panel hands
 * to its provider (Audio Loader 1.x, a legacy Decky plugin); without it, the choice waits for Audio Loader's next start. */
export const PACK_NAME = 'BC250 Console';
const LOADER = 'Audio Loader';

function audioLoader(): { state: any; call: (m: string, args?: any) => Promise<any> } | null {
  try {
    const L = (window as any).DeckyPluginLoader;
    const p = (L?.plugins || []).find((x: any) => x?.name === LOADER);
    const state = p?.content?.props?.globalStateClass;
    if (!state || typeof state.setGlobalState !== 'function' || typeof L.createLegacyPluginAPI !== 'function') return null;
    const api = L.createLegacyPluginAPI(LOADER);
    return { state, call: (m: string, args: any = {}) => api.callPluginMethod(m, args) };
  } catch { return null; }
}

/**The volume of the interface's sounds, read where Audio Loader keeps it (0 to 1); null when
 * Audio Loader does not run (the page then shows no slider: Steam's own sounds have no volume of their own). */
export function soundVolume(): number | null {
  try {
    const v = audioLoader()?.state?.getPublicState?.()?.soundVolume;
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null;
  } catch { return null; }
}

/** The configuration Audio Loader writes for itself (its own panel's `set_config`), with a new sound volume. */
export function loaderConfig(pub: any, volume: number) {
  return { selected_pack: String(pub?.activeSound || 'Default'), selected_music: String(pub?.selectedMusic || 'None'),
    sound_volume: Math.round(Math.min(1, Math.max(0, volume)) * 100) / 100,
    music_volume: typeof pub?.musicVolume === 'number' ? pub.musicVolume : 0.5, legacy_enabled: pub?.legacyEnabled === true };
}

/** Sets the sound volume as Audio Loader's own slider does: heard at once (its gain), kept in its state and its file. */
export async function setSoundVolume(volume: number): Promise<boolean> {
  const al = audioLoader();
  if (!al) return false;
  try {
    const pub = al.state.getPublicState?.() || {};
    const v = Math.min(1, Math.max(0, volume));
    const gain = pub.gainNode;
    if (gain?.gain?.setValueAtTime && gain.context) gain.gain.setValueAtTime(v, gain.context.currentTime + 0.01);
    al.state.setGlobalState('soundVolume', v);
    await al.call('set_config', { configObj: loaderConfig(pub, v) });
    return true;
  } catch { return false; }
}

/** Audio Loader plays the console's pack now: true when its running frontend took the pack, false when it waits for its next start. */
export async function playPackNow(): Promise<boolean> {
  const al = audioLoader();
  if (!al) return false;
  try {
    await al.call('parse_packs');
    const packs = await al.call('get_sound_packs');
    if (!packs?.success || !Array.isArray(packs.result) || !packs.result.some((p: any) => p?.name === PACK_NAME)) return false;
    al.state.setGlobalState('soundPacks', packs.result);
    al.state.setGlobalState('activeSound', PACK_NAME);
    return al.state.getPublicState?.()?.activeSound === PACK_NAME;
  } catch { return false; }
}

/** At ConsoleDeck's start: the pack chosen in Audio Loader's file is the one its running frontend plays (soundpack.py may
 * just have moved it to its present name). Asks nothing when it already does. */
export async function followPack(status: () => Promise<any>): Promise<boolean> {
  const playing = activePack();
  if (!playing || playing === PACK_NAME) return false;
  const st = await status();
  return st?.ok === true && st.selected === true && st.state === 'current' ? playPackNow() : false;
}

/** The pack Audio Loader plays at this moment ('' when it is not running). */
export function activePack(): string {
  try { return String(audioLoader()?.state?.getPublicState?.()?.activeSound || ''); } catch { return ''; }
}
