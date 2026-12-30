/* The sound of a person's message, the one Steam's own message makes on the console —
 * never the ring of a call. Played by Steam's playback of its interface sounds (the one Audio Loader patches): the console's
 * message sound (`console_message.wav`, the file Audio Loader's pack and Sound Toasts give Steam's messages) while Audio
 * Loader is loaded, else Steam's own sound of a message. Nothing of Audio Loader's settings or of the pack is touched.
 * Without Steam's playback, the short sound of a toast (ToastMisc). Everything is handed in to
 * `messageSoundOf`: Node runs it in the tests. */
import { cxPlayLevelSound } from './ui/console';
import { uiAudio } from './ui/steamInternals';

export const PACK_MESSAGE_URL = '/sounds/console_message.wav';
export const STEAM_MESSAGE_URL = '/sounds/ui_steam_message_old_smooth.m4a';
export const SOUND_LOADER = 'Audio Loader';

/** What a message plays: Steam's playback with this address, or the short sound of a toast when the playback is missing. */
export function messageSoundOf(playback: any, soundLoader: boolean): { url: string } | { level: 'action' } {
  if (!playback || typeof playback.PlayAudioURL !== 'function') return { level: 'action' };
  return { url: soundLoader ? PACK_MESSAGE_URL : STEAM_MESSAGE_URL };
}

/** Plays it; never throws. */
export function playMessageSound(): void {
  try {
    const playback = uiAudio()?.m_AudioPlaybackManager;
    const loader = (() => { try { return !!(window as any).DeckyPluginLoader?.hasPlugin?.(SOUND_LOADER); } catch { return false; } })();
    const s = messageSoundOf(playback, loader);
    if ('url' in s) playback.PlayAudioURL(s.url); else cxPlayLevelSound(s.level);
  } catch { /* a sound is never worth an error */ }
}
