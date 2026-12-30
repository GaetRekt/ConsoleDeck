/* Trials of the console's other plugins: their notes are never news for the player.
 *
 * A plugin puts a mark on Steam's window while a trial runs (an installation tried and removed, a video played to check
 * the player, a room opened between two consoles, a game fetched to check the library): `globalThis.<Plugin>Trial` —
 * GameDeckTrial, MediaDeckTrial, DeckLinkTrial, ROMDeckTrial, SplitDeckTrial. The plugin says nothing itself during it; the
 * console must not say it for it either — through its queue, its history, its voice on the saves, a sound or a wake of
 * the screen. A note is a trial's (trialNote) when:
 *  - its sender's mark is set (GameDeck's or MediaDeck's own notes);
 *  - a mark is set and the note is about achievements (a game launched during the trial);
 *  - a mark is set, or was seen less than TRIAL_AFTER_MS ago, and the note is about the saves — the copy of the saves the
 *    console makes after an installation comes once the trial is over (« Sauvegardes copiées · 1 jeu de plus à l'abri »).
 * Apart from the sender's own notes during its mark, a failure (level `error`, urgent) is said.
 * Everything else (a disk filling up, a system update, a friend's message) is said as usual. The marks are only read:
 * nothing here sets or clears them. No import of React: Node runs this file in the tests.
 *
 * Two kinds of mark: « keep nothing » and « do not wake » are not the same wish. A trial of an
 * invitation between two consoles is made to see the wake itself — the rest ended, Steam's screen saver lifted and held
 * off, the toast — and must still leave nothing behind. So:
 *  - the mark set to anything (`true`, as before): the sender's notes are neither shown, sounded, kept nor woken;
 *  - the mark set to the word 'wake' (`globalThis.DeckLinkTrial = 'wake'`, TRIAL_WAKE): the sender's own notes take the
 *    real path — shown, sounded as their level says, the screen woken as for a real one — but nothing is KEPT: no line in
 *    the history, no entry in Steam's tray, no action remembered for a line (keepNothing). The achievements and the saves
 *    of the trial stay silent under both kinds. */
import { natureOf, type Note } from './notices';

export const TRIAL_MARKS: Record<string, string> = { GameDeck: 'GameDeckTrial', MediaDeck: 'MediaDeckTrial', DeckLink: 'DeckLinkTrial',
  ROMDeck: 'ROMDeckTrial', SplitDeck: 'SplitDeckTrial' };
/** How long after the last mark was seen a copy of the saves still counts as the trial's. */
export const TRIAL_AFTER_MS = 30 * 60_000;
/** How often the marks are looked at (two property reads). */
export const TRIAL_LOOK_MS = 5_000;

/** The value of a mark that asks for the real path of the wake, nothing kept. */
export const TRIAL_WAKE = 'wake';

const marked = (scope: any, mark: string) => { try { return !!scope?.[mark]; } catch { return false; } };
const wakeMarked = (scope: any, mark: string) => { try { return scope?.[mark] === TRIAL_WAKE; } catch { return false; } };

/** The marks set now, by their sender's name (« GameDeck », « DeckLink »…). */
export function trialsNow(scope: any = globalThis): string[] {
  return Object.keys(TRIAL_MARKS).filter((source) => marked(scope, TRIAL_MARKS[source]));
}

/** trialNote: left out entirely (not shown, not sounded, not kept, no wake); keepNothing: shown and woken as a real one,
 * never kept (the sender's own note under a 'wake' mark). */
export type TrialWatch = { trialNote: (n: Note) => boolean; keepNothing: (n: Note) => boolean; recent: () => boolean; stop: () => void };

type Deps = { scope?: any; now?: () => number; every?: (fn: () => void, ms: number) => () => void };

export function startTrialWatch(d: Deps = {}): TrialWatch {
  const scope = d.scope ?? globalThis, now = d.now ?? (() => Date.now());
  let seen = 0;
  const look = () => { if (trialsNow(scope).length) seen = now(); };
  look();
  const every = d.every ?? ((fn, ms) => { const t = setInterval(fn, ms); return () => clearInterval(t); });
  const stop = every(look, TRIAL_LOOK_MS);
  const recent = () => { look(); return seen > 0 && now() - seen < TRIAL_AFTER_MS; };
  return {
    recent,
    keepNothing(n: Note): boolean {
      const source = String(n?.source || '').trim();
      return !!TRIAL_MARKS[source] && wakeMarked(scope, TRIAL_MARKS[source]);
    },
    trialNote(n: Note): boolean {
      const source = String(n?.source || '').trim();
      if (TRIAL_MARKS[source] && marked(scope, TRIAL_MARKS[source])) return !wakeMarked(scope, TRIAL_MARKS[source]);
      if (n.level === 'error' || n.urgent) return false;
      const nature = natureOf(n);
      if (nature === 'achievements') return trialsNow(scope).length > 0;
      return nature === 'saves' && recent();
    },
    stop() { try { stop(); } catch { /* gone */ } },
  };
}

/** Why no sound may play now, '' when one may: 'trial' while any plugin's mark is set, 'quiet' while the console's queue
 * holds what is not urgent (`open` false: the quiet hours, the rest, the start, a game under « Ne pas déranger »). The
 * sound of an achievement follows it — ConsoleDeck's own for a game without Steam, and GameDeck's, which reads it under
 * QUIET_KEY before playing its own (a success had sounded at night and during a trial). */
export function quietNow(open: () => boolean, scope: any = globalThis): '' | 'quiet' | 'trial' {
  if (trialsNow(scope).length) return 'trial';
  try { return open() ? '' : 'quiet'; } catch { return 'quiet'; }
}
/** Where the console publishes quietNow for the other plugins: `globalThis[Symbol.for('consoledeck.quietNow')]()`. */
export const QUIET_KEY = 'consoledeck.quietNow';
