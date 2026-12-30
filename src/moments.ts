/* The moments the screen belongs to something else, for the notifications and the
 * maintenance. No import: Node runs this file in the tests.
 *  - a film: MediaDeck playing full screen (`MediaDeckNowPlaying.get()` with `mini === false`) holds the non-urgent notes
 *    like a game, under « Ne pas déranger pendant un jeu »; a pause of more than two hours no longer counts;
 *  - busy, not urgent: a MediaDeck session, even paused or in its corner, holds back the automatic install and the reboot of
 *    maintenance (the backend asks with a `busy` event) — never the rest; past two hours of pause, it holds nothing;
 *  - the start: nothing that only informs in the first two minutes after Steam started (its JavaScript context, which a
 *    reload of the plugin does not reset);
 *  - the end of each of these (and of the rest, told by `changed()`) lets the held notes out, as the end of a game does.
 * Nothing runs by itself but one timer to the end of the start's two minutes, and MediaDeck's own event while loaded. */
export const PAUSE_CAP_MS = 2 * 60 * 60 * 1000;
export const START_QUIET_MS = 2 * 60 * 1000;
export const FILM_EVENT = 'mediadeck-now-playing';

type NowPlaying = { playing?: boolean; mini?: boolean; paused?: boolean; pausedSince?: number } | null;
type Words = (fr: string, en: string) => string;

function nowPlaying(scope: any): NowPlaying {
  try { const face = scope?.MediaDeckNowPlaying; const g = typeof face?.get === 'function' ? face.get() : null; return g && typeof g === 'object' ? g : null; } catch { return null; }
}

/** A pause of more than two hours (MediaDeck says since when); without the field (an older MediaDeck), never. */
const pausedLong = (g: NonNullable<NowPlaying>, now: number) => !!g.paused && Number(g.pausedSince) > 0 && now - Number(g.pausedSince) > PAUSE_CAP_MS;

/** MediaDeck plays full screen: the notifications wait as during a game. */
export function filmFullScreen(scope: any = globalThis, now = Date.now()): boolean {
  const g = nowPlaying(scope);
  return !!g && g.playing !== false && g.mini === false && !pausedLong(g, now);
}

/** What keeps the console busy without being urgent, for the backend's install and reboot: 'mediadeck' or ''. */
export function busyFor(scope: any = globalThis, now = Date.now()): string {
  const g = nowPlaying(scope);
  return g && g.playing !== false && !pausedLong(g, now) ? 'mediadeck' : '';
}

/** MediaDeck's event (sent at each change of what plays): `cb(film)` when « full screen » changes. Returns what stops it. */
export function onFilmChange(cb: (film: boolean) => void, scope: any = globalThis): () => void {
  let was = filmFullScreen(scope);
  const on = () => { const now = filmFullScreen(scope); if (now !== was) { was = now; try { cb(now); } catch { /* a listener never breaks MediaDeck */ } } };
  try { scope.addEventListener?.(FILM_EVENT, on); } catch { return () => undefined; }
  return () => { try { scope.removeEventListener?.(FILM_EVENT, on); } catch { /* gone */ } };
}

/** How long Steam's JavaScript context has run (ms): the time since Steam started, a reload of the plugin aside. */
export function sinceSteamStarted(perf: any = (globalThis as any).performance, now = Date.now()): number {
  const origin = Number(perf?.timeOrigin);
  return origin > 0 ? Math.max(0, now - origin) : Number.POSITIVE_INFINITY;
}

type Listener = (running: boolean) => void;
/** One place that says when a moment that held notes ends (a game, a film, the rest, the start): `on(cb)` is the
 * `onGame` of notices.ts. `starting()`: still in the start's two minutes. */
export function startQuiet(deps: { onGame: (cb: Listener) => () => void; onFilm: (cb: (film: boolean) => void) => () => void; since?: () => number;
  setTimer?: (f: () => void, ms: number) => any; clearTimer?: (t: any) => void }) {
  const listeners = new Set<Listener>();
  const tell = (running: boolean) => { for (const cb of [...listeners]) { try { cb(running); } catch { /* the others still hear */ } } };
  const since = deps.since || (() => sinceSteamStarted());
  const setT = deps.setTimer || ((f, ms) => setTimeout(f, ms)), clearT = deps.clearTimer || ((t) => clearTimeout(t));
  const left = START_QUIET_MS - since();
  let quiet = left > 0;
  const timer = quiet ? setT(() => { quiet = false; tell(false); }, left + 50) : 0;
  const offGame = deps.onGame((running) => tell(running));
  const offFilm = deps.onFilm((film) => tell(film));
  return {
    on(cb: Listener) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    starting: () => quiet,
    /** The rest (or another moment told from outside) ended. */
    changed: () => tell(false),
    stop() { if (timer) clearT(timer); offGame(); offFilm(); listeners.clear(); },
  };
}

// ---- the words of the reboot of maintenance -------------------------------------------------------------------------

/** « Redémarrage dans 1 min » (a press puts it off), its last 10 s, and « reporté » after a press. null: nothing to say. */
export function rebootSoonWords(e: any, tr: Words): [string, string] | null {
  if (e?.postponed) return [tr('Redémarrage reporté', 'Restart put off'), tr('Il aura lieu au prochain repos de la console.', 'It will happen the next time the console rests.')];
  const s = Number(e?.seconds) || 0;
  if (s <= 0) return null;
  const left = s >= 60 ? tr(`${Math.round(s / 60)} min`, `${Math.round(s / 60)} min`) : `${s} s`;
  return [tr(`Redémarrage dans ${left}`, `Restarting in ${left}`),
    tr('Pour terminer la mise à jour. Un appui sur la manette ou sur cette notification le reporte.', 'To finish the update. Touch the controller or this notification to put it off.')];
}

/** « Redémarrée à 4 h 12 pour terminer la mise à jour du système ». `clock`: the console's time format (i18n.clock).
 * No package's name (« (glibc) » means nothing to a player), the kernel included. */
export function rebootedWords(e: any, clock: (d: Date) => string, tr: Words): [string, string] {
  const at = Number(e?.at) > 0 ? clock(new Date(Number(e.at) * 1000)) : '';
  return [tr('Console redémarrée', 'Console restarted'),
    tr(`Redémarrée${at ? ` à ${at}` : ''} pour terminer la mise à jour du système.`, `Restarted${at ? ` at ${at}` : ''} to finish the system update.`)];
}

/** « La console s'est éteinte sans prévenir à 20:14 » — a start after the previous run ended without a clean shutdown
 * (a power cut, a freeze, a button held down). `at`: the last minute that run was seen alive (0 when unknown); the day is
 * said when it was not today. `clock`: the console's time format; `now` for the tests. */
export function uncleanStopWords(e: any, clock: (d: Date) => string, tr: Words, now: Date = new Date()): [string, string] {
  const at = Number(e?.at) > 0 ? new Date(Number(e.at) * 1000) : null;
  const sameDay = !!at && at.toDateString() === now.toDateString();
  const yesterday = !!at && new Date(now.getTime() - 86_400_000).toDateString() === at.toDateString();
  const day = !at || sameDay ? '' : yesterday ? tr('hier ', 'yesterday ')
    : tr(`le ${at.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })} `, `on ${at.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })} `);
  const when = at ? tr(` ${day}à ${clock(at)}`, ` ${day}at ${clock(at)}`) : '';
  return [tr('Arrêt inattendu', 'Unexpected shutdown'),
    tr(`La console s’est éteinte sans prévenir${when}. Si cela se répète, vérifiez son alimentation.`,
      `The console turned off without warning${when}. If this happens again, check its power supply.`)];
}

/** A switch-off after a long rest, or the return to sleep after the night's upkeep, refused by the system (a program held
 * it: `by`, the name logind gave, '' when none). The console stayed on: said, never kept silent. */
export function powerRefusedWords(e: any, tr: Words): [string, string] {
  const by = typeof e?.by === 'string' ? e.by.trim().slice(0, 60) : '';
  const who = by ? tr(`le programme « ${by} »`, `the program “${by}”`) : tr('un programme en cours', 'a running program');
  return e?.what === 'sleep'
    ? [tr('Mise en veille refusée', 'Sleep refused'),
      tr(`Après l’entretien, la console devait se remettre en veille, mais ${who} l’en a empêchée. Elle est restée allumée.`,
        `After its upkeep, the console was due to go back to sleep, but ${who} prevented it. It stayed on.`)]
    : [tr('Extinction refusée', 'Switch-off refused'),
      tr(`Après le repos, la console devait s’éteindre, mais ${who} l’en a empêchée. Elle est restée allumée.`,
        `After its rest, the console was due to switch off, but ${who} prevented it. It stayed on.`)];
}

/** The home of Steam's game mode, where a start ends. */
export const HOME_PATH = '/library/home';
/** How often the arrival on the home is looked for, and for how long at most. */
export const HOME_EVERY_MS = 2000;
export const HOME_WAIT_MS = 6 * 60 * 60 * 1000;

/** Calls `cb` once the player is on the home (`path()`) and a note would show there now (`open()`: no rest, no start, no
 * game under « Ne pas déranger », no quiet hours) — « Arrêt inattendu » is said there once, not in the middle of a game or
 * under the rest. Gives up after `max` ms (the history keeps the line meanwhile). Returns what stops the wait. */
export function whenHome(cb: () => void, d: { path: () => string; open: () => boolean; later: (fn: () => void, ms: number) => () => void;
  every?: number; max?: number }): () => void {
  const every = d.every ?? HOME_EVERY_MS, max = d.max ?? HOME_WAIT_MS;
  let cancel: (() => void) | null = null, waited = 0, gone = false;
  const look = () => {
    cancel = null;
    if (gone) return;
    let there = false;
    try { there = d.path() === HOME_PATH && d.open(); } catch { there = false; }
    if (there) { gone = true; try { cb(); } catch { /* said or not, the wait ends */ } return; }
    if (waited >= max) { gone = true; return; }
    waited += every;
    cancel = d.later(look, every);
  };
  look();
  return () => { gone = true; try { cancel?.(); } catch { /* gone */ } };
}

/** The level of « Redémarrage dans … »: a short sound at the start of the countdown (`action`, a minute before),
 * silence for its last ten seconds and for « reporté » (the same notification, already heard). */
export function rebootSoonLevel(e: any): 'action' | 'info' {
  return !e?.postponed && (Number(e?.seconds) || 0) > 10 ? 'action' : 'info';
}

/**What a copy of the saves says in the console's queue (the backend's event `saves`,
 * savekeep.tell): `info` (no sound) when games were copied, `error` when Ludusavi failed or the room was missing; null
 * when there is nothing to say. decky-ludusavi's own toasts (in English, with ⛔) are turned off: this is the one voice. */
export function savesCopyWords(e: any, tr: Words): { title: string; body: string; level: 'info' | 'error' } | null {
  if (!e || typeof e !== 'object' || (e.level !== 'info' && e.level !== 'error')) return null;
  const n = (v: any) => Math.max(0, Math.floor(Number(v) || 0));
  const games = (k: number) => tr(`${k} jeu${k > 1 ? 'x' : ''}`, `${k} game${k > 1 ? 's' : ''}`);
  if (e.result === 'space') return { title: tr('Sauvegardes non copiées', 'Saves not copied'),
    body: tr('Le disque n’a plus assez de place pour la copie. Ouvrez Stockage pour en faire.', 'There isn’t enough room on the disk for the copy. Open Storage to free up space.'), level: 'error' };
  if (e.level === 'error') {
    const names: string[] = (Array.isArray(e.failed) ? e.failed : []).map((x: any) => String(x || '').trim()).filter(Boolean).slice(0, 3);
    return { title: tr('Copie des sauvegardes incomplète', 'Save copy incomplete'),
      body: names.length ? tr(`Pas copiées : ${names.join(', ')}. Nouvel essai dans une heure.`, `Not copied: ${names.join(', ')}. Retrying in an hour.`)
        : tr('La copie n’a pas pu se faire. Nouvel essai dans une heure.', 'The copy could not be made. Retrying in an hour.'), level: 'error' };
  }
  if (e.first) return { title: tr('Sauvegardes copiées', 'Saves copied'), body: tr(`Première copie : ${games(n(e.games))}.`, `First copy: ${games(n(e.games))}.`), level: 'info' };
  if (!n(e.copied)) return null;
  return { title: tr('Sauvegardes copiées', 'Saves copied'), body: tr(`${games(n(e.copied))} de plus à l’abri.`, `${games(n(e.copied))} more kept safe.`), level: 'info' };
}
