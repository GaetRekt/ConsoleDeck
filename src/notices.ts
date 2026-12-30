/* ConsoleDeck's notifications, one way for all (updates, achievements): shown at once, or — « Ne pas déranger pendant
 * un jeu » (setting `quiet_in_game`, on by default) — held while a game runs and
 * shown when it ends. Each one is written to the small history of the panel (the last 20, kept by the backend), held
 * or not. Everything it needs is handed in: Node runs this file in the tests.
 * The console's one queue (ui/novaNotify.ts). MediaDeck, NovaHome and GameDeck hand theirs to ConsoleDeck,
 * which puts them here with its own: one rule over a game for the whole console. `urgent` (a call ringing, a failure)
 * shows over a game even when quiet. At the end of a game, past SHOWN_AFTER_GAME held ones, the newest show and one more
 * names where the others came from — all of them are in the history.
 * « A game » is any moment the screen belongs to something else —
 * a game, or MediaDeck playing full screen (`playing`, under « Ne pas déranger »); and some moments hold every
 * non-urgent note whatever that setting says (`resting`: the rest, the first two minutes after Steam started), shown
 * when they end with the same summary. */
export type NoteKind = 'update' | 'achievement' | 'complete' | 'almost' | 'disk' | 'other';
/** `route`, the screen it is about (Stockage, the updates, a game's achievements): its toast and its line
 * in the history open it. */
/** `tray: false`, a toast of Decky or of another plugin (deckyToasts.ts): shown and kept in the history, never left in
 * Steam's tray as well. */
/** `historyOnly`, a note only written in the history — never drawn, never held,
 * no sound, nothing in Steam's tray (Decky Toolkit's « remote input »: a remote session at work, not news for the user). */
/** `offer`, the words of an offer of a new version as its sender wrote them (« ROMDeck
 * v0.10.0-alpha.476 disponible »): never shown — the title says « Consoles : nouvelle version disponible » (offerWords) —
 * kept so that the line still leaves once that version is installed (outdatedNote). */
export type Note = { title: string; body: string; kind: NoteKind; source?: string; urgent?: boolean; key?: string;
  logo?: unknown; image?: string; onClick?: () => void; route?: string; level?: NoteLevel; tray?: boolean; historyOnly?: boolean; offer?: string; restate?: boolean;
  /** Another plugin's note with a key (noteFromNova, a person's message excepted): the same key again replaces it — its toast
   * leaves no second entry in Steam's tray once the first was drawn there, its line of the history is restated (REPLACE_MS). */
  replace?: boolean };
/** (ui/charter.ts): how much a notification matters, which decides its sound — never its place. */
export type NoteLevel = 'info' | 'action' | 'error' | 'call';
/** The level of ConsoleDeck's own notes when they do not say it: a full disk asks for something (a short sound); updates
 * done at night, achievements' milestones (Steam already played its sound) and the rest are information (silent). */
export function levelOf(n: Pick<Note, 'kind' | 'level' | 'urgent'>): NoteLevel {
  if (n.level === 'info' || n.level === 'action' || n.level === 'error' || n.level === 'call') return n.level;
  if (n.kind === 'disk') return 'action';
  return n.urgent ? 'action' : 'info';
}
export type NoticeDeps = {
  /** Draws the toast; `urgent`: even over a game. False when it could not (a game runs). */
  show: (n: Note, urgent: boolean) => boolean;
  /** Keeps it in the history. */
  record: (n: Note, held: boolean) => void;
  /** « Ne pas déranger pendant un jeu ». */
  quiet: () => boolean;
  /** Whether a game runs now (game.ts). */
  playing: () => boolean;
  /** Called with false when the game ends (game.ts); returns what stops it. */
  onGame: (cb: (running: boolean) => void) => () => void;
  /** Whether a moment holds every non-urgent note, whatever « Ne pas déranger » says: '' when none, else its name
   * ('rest', 'start'), handed to `summary`. `onGame` is also called with false when such a moment ends. */
  resting?: () => string;
  /** The words of the summary of those not shown one by one at the end of a game (i18n); `why`: the moment that held them. */
  summary?: (count: number, sources: string[], why?: string) => { title: string; body: string };
  /** The quiet hours — milliseconds until they end, 0 outside them (or when they are off). Every
   * non-urgent note waits for their end, messages too; an urgent one (a call ringing, a failure) still shows — an invitation excepted, which waits (waitsTheNight). */
  night?: () => number;
  /** Calls `fn` after `ms` (setTimeout on the console, a stand-in in the tests); returns what cancels it. */
  later?: (fn: () => void, ms: number) => () => void;
  /** What the summary calls a sender (placeOf): a place or a nature, never a plugin's name. */
  place?: (n: Note) => string;
  /** True for a note that no longer says something true when it comes (outdatedNote): an offer
   * of a version already installed, a disabled plugin's failed load. Such a note is neither shown nor kept. */
  outdated?: (n: Note) => boolean;
  /** The console's language. With it, every offer of a new version — another plugin's through the
   * console's queue, Decky's, a toast of a plugin — is said without its number (offerWords) before it is shown or kept. */
  tr?: Words;
  /** True for a note that comes from a trial (trial.ts trialNote: a plugin's trial mark is set, or a copy of the saves
   * right after one). Such a note is neither shown, sounded nor kept. */
  trial?: (n: Note) => boolean;
  /** True for a trial's note that takes the real path — shown, sounded, the screen woken — and leaves nothing behind
   * (trial.ts keepNothing: the sender's mark set to 'wake'): never kept in the history nor left in Steam's tray. */
  keepNothing?: (n: Note) => boolean;
  /** Wakes the screen for a note that calls the player (wakesScreen: a call, an invitation): ends ConsoleDeck's rest and
   * closes Steam's screen saver. Never for a trial's note nor a line of the history alone. */
  wake?: (n: Note) => void;
  /** Whether Steam's screen saver covers the screen now (steamWake.ts saverShown). A note that calls the player
   * (wakesScreen) is then held as during the rest, the saver lifted (`wake`), and shown once it is gone — never drawn under it. */
  saver?: () => boolean;
  /** The time in milliseconds (Date.now on the console, a stand-in in the tests). */
  now?: () => number;
};
/** Who sent a note, as the history keeps it (the merging of lines, the sender's page): its `source`, ConsoleDeck's own
 * notes having none. Never shown as it is: placeOf says it on the screen. */
export const sourceOf = (n: Pick<Note, 'source'>) => String(n.source || '').trim() || 'ConsoleDeck';

/** A person's message — Matrix's (NovaHome hands it with the key `matrix:<room>`) — is treated as Steam's own: Steam
 * shows a friend's message over a game, so does the console; the rest and the start hold it like any other note. */
export const isMessage = (n: Pick<Note, 'key'>) => /^matrix:/.test(String(n.key || ''));

/** A room ready to join (key `room:<id>`, « Salon prêt : le code est sur la fiche de votre ami »): the player asked
 * for it and is waiting in the game for its code, so it is never held by a game nor by the quiet hours. */
export const isRoom = (n: Pick<Note, 'key'>) => /^room:/.test(String(n.key || ''));

/** The notes that go over a game as Steam's messages do: a person's message, a room ready to join. */
export const overGame = (n: Pick<Note, 'key'>) => isMessage(n) || isRoom(n);

/** An invitation to play (key `invite:<…>`, DeckLink's « … vous invite à … »): a person waits for the player now. */
export const isInvite = (n: Pick<Note, 'key'>) => /^invite:/.test(String(n.key || ''));

/** What wakes the screen when it comes — ConsoleDeck's rest and Steam's screen saver, the way a person in front of the
 * console would: a call ringing (level `call`, a message at that level excepted) and an invitation to play. A call wakes
 * at any hour (it rings); an invitation waits for the end of the quiet hours like any other note (`night`) — whatever
 * level its sender gives it (DeckLink sends its invitations at the `call` level: 24/12, an invitation at 00 h 56 had lit
 * the screen and rung). */
export function wakesScreen(n: Pick<Note, 'key' | 'level' | 'kind' | 'urgent'>, night = false): boolean {
  if (isMessage(n)) return false;
  if (isInvite(n)) return !night;
  return levelOf(n) === 'call';
}

/** An invitation during the quiet hours: not drawn, not sounded, the screen left asleep — it waits in the queue (and is
 * in the history at once) until the quiet hours end, even when its sender calls it urgent. A call keeps its ring. */
export const waitsTheNight = (n: Pick<Note, 'key'>, night: boolean) => night && isInvite(n);

/** A person's message sounds as Steam's own message does — never the ring of a call. NovaHome
 * hands a Matrix message at the `call` level when Steam's « play a sound for a message » is on (its matrix/policy.ts):
 * Steam's message plays the console's message sound (Sound Toasts, Audio Loader's pack), the console's queue played the ring
 * (1,45 s, louder). Here a message at the `call` level is drawn silent and given `message`: the queue plays the message
 * sound beside it (compactToast.tsx). A call (no `matrix:` key, urgent) keeps its ring; a message at `info` stays silent. */
export function soundOf(n: Pick<Note, 'kind' | 'level' | 'urgent' | 'key'>): { level: NoteLevel; message: boolean } {
  const level = levelOf(n);
  if (isMessage(n) && level === 'call') return { level: 'info', message: true };
  return { level, message: false };
}

type Words = (fr: string, en: string) => string;
/** The places the console's plugins send from: on the screen a place or a nature, a plugin's name only in « À propos »
 * (the design charter's lexicon). Read after the nature (natureOf). */
const PLACES: Record<string, [string, string]> = {
  NovaHome: ['Accueil', 'Home'], MediaDeck: ['Vidéos et directs', 'Videos & live'], GameDeck: ['Catalogue', 'Catalog'],
  // « Consoles », as the main menu and the dock call ROMDeck's place
  ROMDeck: ['Consoles', 'Consoles'], DeckLink: ['Salons', 'Rooms'], SplitDeck: ['Jeu à plusieurs', 'Play together'],
  'Decky Toolkit': ['Outils', 'Tools'], 'Free Loader': ['Jeux gratuits', 'Free games'],
};
/** What a note is about, whoever sent it: an update, the saves, the storage, achievements, friends — '' when it says none
 * of these, its sender then naming the place. */
export type Nature = 'update' | 'saves' | 'disk' | 'achievements' | 'friends' | '';
/** « Version 0.32.0 disponible », « Version 1.2 available », « Decky v3.3.2 est disponible »: a new version, in words. */
const VERSION_NEWS = /\bv(?:ersion\s+)?v?\d+(?:\.\d+)+(?:-[\w.]+)?\s+(?:est\s+|is\s+)?(?:disponible|available)\b/i;
/** The titles NovaHome gives what its friends' page tells (friendsPage.tsx tell: an invitation sent, a message not sent). */
const FRIENDS_TITLE = /^(?:amis|friends)$/i;
/** The nature of a note is read BEFORE its sender: an update is « Mises à jour » whoever sends it (NovaHome's own
 * « Version 0.32.0 disponible » included), and only a friend's message (Matrix, or what the friends' page tells) is
 * « Amis » — never another of NovaHome's notes (« Masqué de l'accueil », an error of its guard). */
export function natureOf(n: Pick<Note, 'source' | 'kind' | 'key' | 'route' | 'title' | 'body'> & { offer?: string }): Nature {
  const source = String(n.source || '').trim(), key = String(n.key || ''), route = String(n.route || '');
  if (n.kind === 'update' || !!n.offer || key.startsWith('update:') || route === '/consoledeck/updates'
    || VERSION_NEWS.test(String(n.title || '')) || VERSION_NEWS.test(String(n.body || ''))) return 'update';
  if (key === 'saves' || key.startsWith('saves') || route === '/consoledeck/restore') return 'saves';
  if (n.kind === 'disk' || route === '/consoledeck/storage') return 'disk';
  if (n.kind === 'achievement' || n.kind === 'complete' || n.kind === 'almost' || /\/achievements$/.test(route)) return 'achievements';
  if (isMessage(n) || key.startsWith('friends:') || (source === 'NovaHome' && FRIENDS_TITLE.test(String(n.title || '').trim()))) return 'friends';
  return '';
}
const NATURES: Record<Exclude<Nature, ''>, [string, string]> = {
  update: ['Mises à jour', 'Updates'], saves: ['Sauvegardes', 'Saves'], disk: ['Stockage', 'Storage'],
  achievements: ['Succès', 'Achievements'], friends: ['Amis', 'Friends'],
};
/** What the history and the summaries show as a note's sender — what it is about first
 * (natureOf: « Mises à jour », « Sauvegardes », « Stockage », « Succès », « Amis »), else where it comes from (« Accueil »,
 * « Catalogue », « Salons »…), never « ConsoleDeck » nor another of the console's plugins. A plugin the console does not
 * know keeps its own name (Decky, a third party). */
export function placeOf(n: Pick<Note, 'source' | 'kind' | 'key' | 'route' | 'title' | 'body'> & { offer?: string }, tr: Words): string {
  const nature = natureOf(n);
  if (nature) { const w = NATURES[nature]; return tr(w[0], w[1]); }
  const source = String(n.source || '').trim(), route = String(n.route || '');
  // a plugin that says nothing but its news gives « Updates available: 2 » as its name: what it is about, in the console's language
  if (/^updates? available\b/i.test(source)) return tr(NATURES.update[0], NATURES.update[1]);
  if (source && source !== 'ConsoleDeck') { const p = PLACES[source]; return p ? tr(p[0], p[1]) : source; }
  if (route === '/consoledeck/vpn') return 'VPN';
  if (route === '/consoledeck/power') return tr('Alimentation', 'Power');
  if (route === '/consoledeck/connections') return tr('Connexions', 'Connections');
  return tr('Console', 'Console');
}
/** A note handed to the console's queue by another plugin (ui/novaNotify.ts): the sender's name kept as it gave it.
 * `route`: the sender's screen, A on its line in the history. Another plugin's offer of a new version is news that
 * expires: it is shown and kept in the console's history — which drops it once the version is installed (outdatedNote) —
 * and never left in Steam's tray, where nothing would take it out. */
export function noteFromNova(n: { source?: string; title: string; body?: string; subtext?: string; urgent?: boolean; level?: NoteLevel; key?: string;
  logo?: unknown; image?: string; onClick?: () => void }, route?: string): Note {
  const body = secondLine(n.body, n.subtext);
  const offer = !!offerIn(`${n.title || ''} · ${body}`);
  return { title: n.title, body, kind: 'other', source: n.source, urgent: n.urgent, level: n.level, key: n.key,
    logo: n.logo, image: n.image, onClick: n.onClick, route, ...(offer ? { tray: false } : {}),
    ...(n.key && !isMessage(n) ? { replace: true } : {}) };
}

/** The second line of a note: its body, and its `subtext` (DeckLink's « Menu d'accès rapide, Notifications : ouvrir
 * l'invitation ») when it says something else — alone when the body is empty, after it otherwise. */
export const SUBTEXT_MAX = 240;
export function secondLine(body: unknown, subtext: unknown): string {
  const clean = (v: unknown) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  const b = clean(body), sub = clean(subtext).slice(0, SUBTEXT_MAX);
  if (!sub || b === sub || b.endsWith(sub)) return b;
  return (b ? `${b} · ${sub}` : sub).slice(0, SUBTEXT_MAX);
}

/** A note as the console's host receives it from a sender, before ui/novaNotify.ts cleans it (that shared file keeps the
 * fields of its first form): a `subtext` is folded into the body there, so that it reaches the toast and the history. */
export function withSubtext<T>(n: T): T {
  try {
    const x: any = n;
    if (!x || typeof x !== 'object' || x.subtext == null || x.subtext === '') return n;
    const { subtext, ...rest } = x;
    return { ...rest, body: secondLine(x.body, subtext) } as T;
  } catch { return n; }
}

/** The console's host (ui/novaNotify.ts, under Symbol.for('nova.notify') on `scope`) folds a sender's `subtext` into the
 * body before its shared cleaning drops it. Only ConsoleDeck's own host, once; false when there is none. */
export function foldSubtext(scope: any = globalThis): boolean {
  try {
    const host = scope?.[Symbol.for('nova.notify')];
    if (!host || host.owner !== 'ConsoleDeck' || typeof host.send !== 'function' || host.send.folds) return false;
    const inner = host.send;
    const send = (n: any) => inner(withSubtext(n));
    (send as any).folds = true;
    host.send = send;
    return true;
  } catch { return false; }
}

/** A path into a plugin's own settings, « Paramètres › À propos » / « Settings › About ». */
export const ABOUT_PATH = /(?:paramètres|réglages|settings)\s*[›>]\s*(?:à\s+propos|about)\b/i;
/** The words before a version that only say « a version » (« Version », « La mise à jour », « Update »): no name in them. */
const NO_NAME = /^(?:la\s+)?(?:nouvelle\s+)?(?:mise\s+à\s+jour|version|update|new\s+version|the\s+update)$/i;
/** An offer of a new version in words without its number — « Consoles : nouvelle version disponible », the sender said
 * by its place (« Salons », « Decky », a plugin the console does not know by its name); the body keeps what it says to do,
 * without the version, and without a path into the sender's own settings (« Paramètres › À propos ») that would read as
 * a rubric of the console's hub, which has none of that name: A on the line opens the sender's page. `offer` keeps the
 * sender's words (outdatedNote). null: no offer. */
export function offerWords(n: Pick<Note, 'title' | 'body' | 'source'> & { offer?: string }, tr: Words): { title: string; body: string; offer: string } | null {
  if (n.offer) return null;                          // already said in words
  const raw = `${n.title || ''} · ${n.body || ''}`;
  const found = offerIn(raw);
  if (!found) return null;
  const source = String(n.source || '').trim();
  const place = PLACES[source];
  // the name the words give before the version (« La mise à jour DeckyHub v3.6.1 est disponible »), when the sender is not
  // one of the console's places (Decky tells the others' offers)
  const named = found.before.split(/[·:|]/).pop()!.trim().replace(/^(?:la\s+mise\s+à\s+jour|the\s+update|update|mise\s+à\s+jour)\s+/i, '').trim();
  const who = place ? tr(place[0], place[1])
    : named && !NO_NAME.test(named) && named.length <= 40 ? named
    : source && source !== 'ConsoleDeck' ? source : tr('La console', 'The console');
  const strip = (t: string) => {
    const m = offerIn(t);
    if (!m) return t.trim();
    // the sentence that carries the version goes, the rest stays
    return t.split(/(?<=[.!?])\s+|\s+·\s+/).filter((part) => !offerIn(part)).join(' · ').trim();
  };
  const unpathed = (t: string) => t.split(/(?<=[.!?])\s+|\s+·\s+/).filter((part) => !ABOUT_PATH.test(part)).join(' · ').trim();
  const body = unpathed(strip(String(n.body || '')));
  return { title: tr(`${who}\u00a0: nouvelle version disponible`, `${who}: new version available`), body, offer: raw.slice(0, 200) };
}

/** One line per plugin for its offers: a toast's own key holds its words, version included, so each version made a new
 * line. The sender's key when it chose one. */
export const offerKey = (key: string | undefined, title: string) => (key && !key.startsWith('toast:') ? key : `offer:${title}`.slice(0, 120));

/** A game whose update the user turned down: the Catalog's « Mise à jour disponible · <game> · … » is neither shown nor kept, and
 * nothing here ever starts that update (ConsoleDeck never asks the Catalog for one). `declined`: the titles of those games
 * (the setting `declined_updates`). The other games' offers are said as before. */
const GAME_UPDATE = /^(?:mise à jour disponible|update available)$/i;
export function declinedGame(n: Pick<Note, 'title' | 'body' | 'source'>, declined: readonly string[] | null | undefined): boolean {
  if (!n || String(n.source || '').trim() !== 'GameDeck' || !GAME_UPDATE.test(String(n.title || '').trim())) return false;
  const game = plainName(String(n.body || '').split(' · ')[0]);
  return !!game && (declined || []).some((d) => plainName(d) === game);
}
export const MAX_HELD = 30;
export const SHOWN_AFTER_GAME = 3;
/** How long the same key of another plugin replaces its former note (its tray entry, its line of the history): DeckLink's
 * reminder of an invitation comes when the screen is seen again, minutes or hours later, under the key of the reception. */
export const REPLACE_MS = 24 * 3600_000;
/** How often a note that calls the player, held while Steam's screen saver covers the screen, looks whether it is gone: every
 * SAVER_LOOK_MS for the first SAVER_FAST_LOOKS looks, then every SAVER_SLOW_MS (two reads of Steam's windows each time). */
export const SAVER_LOOK_MS = 1000;
export const SAVER_FAST_LOOKS = 60;
export const SAVER_SLOW_MS = 5000;

const same = (a: Note, b: Note) => sourceOf(a) === sourceOf(b)
  && (a.key && b.key ? a.key === b.key : a.title === b.title && a.body === b.body);
const fallbackSummary = (count: number, sources: string[]) => ({ title: `+${count}`, body: sources.join(' · ') });

export type Notices = {
  say: (n: Note) => boolean;
  defer: (n: Note) => void;
  rearm: () => void;
  held: () => Note[];
  /** Whether a non-urgent note would show now (no game under « Ne pas déranger », no rest, no start, no quiet hours): a
   * sound that goes with a toast (an achievement's) is only played then — never a sound without its toast. */
  open: () => boolean;
  stop: () => void;
};

export function startNotices(deps: NoticeDeps): Notices {
  let held: Note[] = [], why = '', timer: (() => void) | null = null, saverTimer: (() => void) | null = null;
  const night = () => { try { return Math.max(0, Number(deps.night?.() ?? 0) || 0); } catch { return 0; } };
  const clockNow = () => { try { return Number(deps.now?.() ?? Date.now()) || 0; } catch { return Date.now(); } };
  const saverOn = () => { try { return deps.saver?.() === true; } catch { return false; } };
  /** A note that calls the player (wakesScreen) is never drawn under Steam's screen saver. */
  const underSaver = (n: Note) => wakesScreen(n, night() > 0) && saverOn();
  /** The keys of other plugins' notes said lately (REPLACE_MS): the same key again restates its line. */
  const said = new Map<string, number>();
  const idOf = (n: Note) => JSON.stringify([sourceOf(n), String(n.key || '')]);
  const replaced = (n: Note): Note => {
    if (!n.replace || !n.key) return n;
    const id = idOf(n), t = clockNow(), before = said.get(id);
    for (const [k, at] of said) if (t - at >= REPLACE_MS) said.delete(k);
    said.set(id, t);
    while (said.size > 100) said.delete(said.keys().next().value as string);
    return before !== undefined && t - before < REPLACE_MS ? { ...n, restate: true } : n;
  };
  /** What holds a non-urgent note now: '' when nothing does, else the moment ('rest', 'start', 'night', 'game'). A message
   * or a room ready to join is held neither by a game nor by the quiet hours (overGame) — Steam shows a friend's message at
   * night too; the rest and the start still hold them. */
  const busy = (n?: Note) => {
    const r = deps.resting?.() || '';
    if (r) return r;
    if (n && overGame(n)) return '';
    if (night() > 0) return 'night';
    return deps.quiet() && deps.playing() ? 'game' : '';
  };
  const hold = (n: Note) => { held = [...held.filter((x) => !same(x, n)), n].slice(-MAX_HELD); };
  /** The quiet hours end: what they held is let out then (unless a game, the rest… still holds it). */
  const wake = () => {
    if (timer || !deps.later) return;
    const ms = night();
    if (!(ms > 0)) return;
    try { timer = deps.later(() => { timer = null; release(); }, Math.min(ms + 1000, 12 * 3600 * 1000)); } catch { timer = null; }
  };
  /** Looks whether Steam's screen saver is gone, then lets out what it held (the saver lifted by `wake`, or the player's press). */
  const watchSaver = () => {
    if (saverTimer || !deps.later) return;
    let looks = 0;
    const look = () => {
      looks++;
      try {
        saverTimer = deps.later!(() => { saverTimer = null; if (saverOn()) look(); else release(); }, looks <= SAVER_FAST_LOOKS ? SAVER_LOOK_MS : SAVER_SLOW_MS);
      } catch { saverTimer = null; }
    };
    look();
  };
  const release = () => {
    if (!held.length) return;
    const now = busy();
    if (now && now !== 'game' && now !== 'night') return;
    if (now === 'night') wake();
    // a game still running, or the quiet hours: only the messages they do not hold go out now (one rule with Steam's);
    // a note that calls the player waits for Steam's screen saver to go
    const free = now ? held.filter(overGame) : held;
    const out = free.filter((n) => !underSaver(n));
    if (out.length < free.length) watchSaver();
    if (!out.length) return;
    held = held.filter((n) => !out.includes(n));
    const reason = why; if (!held.length) why = '';
    const one = out.slice(-SHOWN_AFTER_GAME), rest = out.slice(0, -SHOWN_AFTER_GAME);
    for (const n of one) { try { if (!deps.show(n, false)) hold(n); } catch { /* a toast is never worth an error */ } }
    if (!rest.length) return;
    const sources = Array.from(new Set(rest.map((n) => { try { return deps.place ? deps.place(n) : sourceOf(n); } catch { return sourceOf(n); } })));
    const words = (deps.summary || fallbackSummary)(rest.length, sources, reason);
    try { if (!deps.show({ ...words, kind: 'other', source: 'ConsoleDeck' }, false)) for (const n of rest) hold(n); } catch { /* the history has them */ }
  };
  const off = deps.onGame((running) => {
    if (running && !held.some(overGame)) return;
    release();
  });
  return {
    say(n: Note) {
      if (deps.tr) { try { const w = offerWords(n, deps.tr); if (w) n = { ...n, ...w, key: offerKey(n.key, w.title) }; } catch { /* said as it came */ } }
      try { if (deps.outdated?.(n)) return false; } catch { /* judged true: said as before */ }
      try { if (deps.trial?.(n)) return false; } catch { /* not a trial's: said as before */ }
      let keep = true;
      try { keep = !deps.keepNothing?.(n); } catch { keep = true; }
      // a trial that keeps nothing: no entry in Steam's tray, no line restated, no line written
      if (!keep) n = { ...n, tray: false, replace: false };
      n = replaced(n);
      if (n.historyOnly) {
        if (keep) { try { deps.record(n, false); } catch { /* the history is a convenience */ } }
        return false;
      }
      const quiet = deps.quiet(), moment = busy(n), saver = underSaver(n);
      const urgent = !!n.urgent && !waitsTheNight(n, night() > 0);
      let shown = false;
      if ((urgent || !moment) && !saver) { try { shown = deps.show(n, !quiet || !!n.urgent || overGame(n)); } catch { shown = false; } }
      if (!shown) { hold(n); if (!why) why = moment || (saver ? 'saver' : 'game'); if (moment === 'night') wake(); if (saver) watchSaver(); }
      if (keep) { try { deps.record(n, !shown); } catch { /* the history is a convenience */ } }
      // a call or an invitation held by the rest comes out when the rest ends: the wake ends it
      if (deps.wake && wakesScreen(n, night() > 0)) { try { deps.wake(n); } catch { /* the note is said all the same */ } }
      return shown;     // the reboot's countdown is only kept going once it is on screen
    },
    defer: hold,
    /** The quiet settings changed (« Heures calmes », their hours, « Ne pas déranger pendant un jeu »): what nothing holds
     * any more comes out now, and the night's timer is set again from the new hours. */
    rearm() { try { timer?.(); } catch { /* gone */ } timer = null; release(); if (held.length && night() > 0) wake(); },
    held: () => held.map((n) => ({ ...n })),
    open: () => { try { return !busy(); } catch { return false; } },
    stop() { off(); held = []; try { timer?.(); } catch { /* gone */ } timer = null; try { saverTimer?.(); } catch { /* gone */ } saverTimer = null; },
  };
}

// ---- a line that no longer says something true -------------------------------------------------

/** What is known of Decky now: the plugins installed and their versions (Decky's list), the ones turned off on purpose
 * (Decky 4's disabledPlugins, loader.json's disabled_plugins), how many plugin updates Decky still offers (null: not known
 * yet) and Decky's own version. */
export type DeckyFacts = { installed: Record<string, string>; disabled: string[]; pending?: number | null; loader?: string };

/** Letters and digits only, lower case: « TAB MASTER » and « TabMaster », « Decky-Hub » and « DeckyHub » are one name. */
export const plainName = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const VERSION_PARTS = /^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.]+))?/;
/** Whether the version `have` is `want` or newer (« 0.10.0-alpha.466 » ≥ « 0.10.0-alpha.466 », « 3.6.1 » ≥ « 3.6.1-rc2 »,
 * « 1.10 » > « 1.9 »); false when either cannot be read. */
export function versionAtLeast(have: unknown, want: unknown): boolean {
  const a = VERSION_PARTS.exec(String(have ?? '').trim()), b = VERSION_PARTS.exec(String(want ?? '').trim());
  if (!a || !b) return false;
  const x = a[1].split('.').map(Number), y = b[1].split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  if (!a[2]) return true;                         // a release is newer than its pre-releases
  if (!b[2]) return false;
  const p = a[2].split('.'), q = b[2].split('.');
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return false;
    if (q[i] === undefined) return true;
    if (p[i] === q[i]) continue;
    const m = /^\d+$/.test(p[i]), n = /^\d+$/.test(q[i]);
    if (m && n) return Number(p[i]) > Number(q[i]);
    if (m !== n) return !m;                         // a word comes after a number, as semver says
    return p[i] > q[i];
  }
  return true;
}

/** « ROMDeck v0.10.0-alpha.466 disponible », « La mise à jour DeckyHub v3.6.1 est disponible. », « Version 0.32.0
 * disponible », « Decky v4.0.0 is available »: the version offered and the words just before it; null when the line offers
 * no version. */
const OFFER = /\bv?(\d+(?:\.\d+)+(?:-[0-9A-Za-z.]*[0-9A-Za-z])?)\s+(?:est\s+|is\s+(?:now\s+)?)?(?:disponible|available)\b/i;
export function offerIn(text: unknown): { version: string; before: string } | null {
  const s = String(text ?? '');
  const m = OFFER.exec(s);
  return m ? { version: m[1], before: s.slice(Math.max(0, m.index - 48), m.index) } : null;
}

/** The plugin (or Decky itself, « Decky ») an offer is about: the installed name the words before the version end with,
 * else the update module's name (key `update:<name>:`), else the sender; '' when none is installed. */
export function offerSubject(before: string, n: Pick<Note, 'source' | 'key'>, f: DeckyFacts): string {
  const tail = plainName(before);
  const names = [...Object.keys(f.installed || {}), ...(f.loader ? ['Decky'] : [])].sort((a, b) => plainName(b).length - plainName(a).length);
  const named = names.find((name) => plainName(name) && tail.endsWith(plainName(name)));
  if (named) return named;
  const up = /^update:([^:]+):/.exec(String(n.key || ''))?.[1];
  if (up && f.installed?.[up]) return up;
  const source = String(n.source || '').trim();
  return source && f.installed?.[source] ? source : '';
}

/** Whether a note (or a line of the history) no longer says something true, by these rules only:
 * - an offer of a version that the installed one has reached (« ROMDeck v0.10.0-alpha.466 disponible » once alpha.466 is
 *   installed, « La mise à jour DeckyHub v3.6.1 est disponible. » under DeckyHub 3.6.1, Decky's own);
 * - « N mises à jour de plugins dans Decky » once Decky offers none;
 * - « Un plugin n'a pas démarré · X » for a plugin turned off on purpose (Proton Pulse).
 * Nothing else is ever judged here. */
export function outdatedNote(n: Pick<Note, 'title' | 'body' | 'source' | 'key'> & { offer?: string }, f: DeckyFacts | null | undefined): boolean {
  if (!n || !f) return false;
  const key = String(n.key || '');
  if (key === 'decky:plugin-updates') return f.pending === 0;
  if (key.startsWith('decky:load-error:')) {
    const name = plainName(key.slice('decky:load-error:'.length));
    return !!name && (f.disabled || []).some((d) => plainName(d) === name);
  }
  const offer = offerIn((n as { offer?: string }).offer || `${n.title || ''} · ${n.body || ''}`);
  if (!offer) return false;
  const who = offerSubject(offer.before, n, f);
  const have = who === 'Decky' && !f.installed?.Decky ? f.loader : f.installed?.[who];
  return !!who && !!have && versionAtLeast(have, offer.version);
}
