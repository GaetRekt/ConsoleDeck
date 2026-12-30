/* Fallback for Steam's new client: the console's sounds
 * played by ConsoleDeck when Audio Loader no longer can. Audio Loader 1.6.1 takes `args[0].slice(8)` of Steam's
 * PlayAudioURL as the sound's name, which supposes « /sounds/x.wav »; the new client passes absolute URLs
 * (`new URL('sounds/x.wav', import.meta.url).href`), so the pack's mappings and ignore no longer apply.
 *
 * Here: Steam's playback of its interface sounds (steamInternals.uiAudio().m_AudioPlaybackManager, on both clients) has its
 * PlayAudioURL wrapped on its prototype; a URL whose path ends in /sounds/<file> (Steam's sounds) or
 * /public/sounds/webui/<file> (the chat's) is played from /sounds_custom/<the pack>/ when the pack says so — `ignore` first,
 * then `mappings` (one of its files at random), then the same file name when the pack has it — else as it came.
 * PlayNavSound goes through PlayAudioURL: one patch covers navigation, toasts and chat.
 *
 * OFF by default (`console_sounds_own`), never while Audio Loader plays a pack; `stop()` puts Steam's function back (or
 * leaves ours as a pass-through when another patch was put over it since). No import: Node runs it as it is. */

export type SoundPack = { name?: string; files: string[]; mappings: Record<string, string[]>; ignore: string[] };

const ORIGIN = 'https://steamloopback.host';

/** The name of a sound Steam asks for, from its URL ('' when it is not one of Steam's sounds). */
export function soundName(url: unknown): string {
  if (typeof url !== 'string' || !url) return '';
  let path = '';
  try { path = new URL(url, ORIGIN + '/').pathname; } catch { return ''; }
  if (/\/sounds_custom\//.test(path)) return '';
  const m = /(?:^|\/)(?:public\/sounds\/webui|sounds)\/([^/]+)$/.exec(path);
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

/** The URL to play instead of `url` with `pack` ('' pack name: 'BC250 Console'), or `url` itself. `pick` chooses among mappings. */
export function packSoundURL(url: string, pack: SoundPack | null, pick: (n: number) => number = (n) => Math.floor(Math.random() * n)): string {
  if (!pack) return url;
  const name = soundName(url);
  if (!name) return url;
  if ((pack.ignore || []).includes(name)) return url;
  const folder = `/sounds_custom/${encodeURIComponent(pack.name || 'BC250 Console')}/`;
  let file = '';
  const mapped = pack.mappings?.[name];
  if (Array.isArray(mapped) && mapped.length) file = mapped[Math.max(0, Math.min(mapped.length - 1, pick(mapped.length)))];
  else if ((pack.files || []).includes(name)) file = name;
  if (!file) return url;
  let origin = '';
  try { const u = new URL(url, ORIGIN + '/'); origin = u.origin === ORIGIN && /^https?:/i.test(url) ? ORIGIN : ''; } catch { origin = ''; }
  return `${origin}${folder}${encodeURIComponent(file)}`;
}

/** Whether Audio Loader plays a pack now (its frontend's `activeSound`, as consoleSounds.activePack reads it). */
export const audioLoaderPlays = (active: string) => !!active && active !== 'Default';

export type SoundsHandle = { stop: () => void; patched: boolean };
const MARK = Symbol.for('ConsoleDeck.consoleSoundsPatch');

/** Wraps `playback`'s PlayAudioURL (on its prototype) so that the console's files play. `on()` is read at each sound: off, the
 * URL passes untouched. Null when there is no playback to patch. */
export function patchSteamSounds(playback: any, pack: SoundPack, on: () => boolean = () => true): SoundsHandle | null {
  let proto: any = null;
  try { proto = playback ? Object.getPrototypeOf(playback) : null; } catch { proto = null; }
  const target = proto && typeof proto.PlayAudioURL === 'function' ? proto : (playback && typeof playback.PlayAudioURL === 'function' ? playback : null);
  if (!target) return null;
  try { target[MARK]?.stop?.(); } catch { /* a former load's: let through */ }
  const original = target.PlayAudioURL;
  let active = true;
  const wrapped = function (this: any, url: any, ...rest: any[]) {
    let next = url;
    if (active) { try { if (on()) next = packSoundURL(url, pack); } catch { next = url; } }
    return original.call(this, next, ...rest);
  };
  try { (wrapped as any).toString = () => String(original); } catch { /* cosmetic */ }
  target.PlayAudioURL = wrapped;
  const handle: SoundsHandle = {
    patched: true,
    stop() {
      if (!active) return;
      active = false;
      if (target.PlayAudioURL === wrapped) target.PlayAudioURL = original;
      if (target[MARK] === handle) delete target[MARK];
    },
  };
  target[MARK] = handle;
  return handle;
}
