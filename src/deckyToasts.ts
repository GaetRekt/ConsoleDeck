/* The toasts of Decky itself and of the other plugins (often in English, with their own sound, at any hour) through the console's one queue
 * (notices.ts): held during a game, the rest and the start like ConsoleDeck's own, their level deciding the sound (a
 * plugin's news is information: silent), Decky's own words in the console's language, kept in the history.
 *
 * How: while ConsoleDeck is loaded, Decky's one toaster (DeckyPluginLoader.toaster, the one every plugin's
 * `toaster.toast` reaches, through @decky/api or the older serverAPI) is given a `toast` of its own instance. A toast drawn
 * by the charter (cxToast: the queue's own drawing, or MediaDeck's and NovaHome's when they draw themselves) carries
 * CX_TOAST_MARK and goes to Decky's toaster as before; any other becomes a note of the queue. What it returns keeps Decky's
 * form ({ data, dismiss }), its `dismiss` touching nothing of Steam's tray — Decky's own removes the NEWEST group of the
 * tray, not this one. A toast whose words cannot be read (a component of Decky not known
 * here) is left to Decky as before. Stopped, Decky's toaster is as it was (or, when another plugin wrapped it since, ours
 * passes everything through).
 *
 * While Steam's update is held (steam.cfg's BootStrapperInhibitAll — Decky 4 only runs on the new
 * client), Decky's own state is shown without its pending updates: no « Decky v4.0.0 » in Decky's settings (its button
 * stays « Rechercher des mises à jour », greyed: no press of A can start the update), no update of the held plugins, and so
 * no orange badge on Decky's tab of the Quick Access menu; their toasts are not shown. The real values are kept here and
 * given back to Decky when the hold ends or ConsoleDeck goes. Everything is handed in: Node runs this file in the tests.
 *
 * Such a toast, once the queue shows it, is on the screen and in ConsoleDeck's
 * history — Decky's toaster also left it in Steam's tray, a second time (one « Decky Toolkit » every few minutes there).
 * The note says `tray: false`; the queue draws it inside `withoutSteamTray`, where the charter's toast reaching Decky's
 * toaster is handed to Steam's store of notifications as Decky does it (same data, so Decky's own renderer draws it), but
 * with no `fnTray`: Steam shows the toast and keeps nothing in its tray (its ProcessNotification adds to the tray only
 * through `fnTray`, read on a BC-250 on both Deckys' toasters). Nothing already in the tray is read, moved or removed.
 * Without Steam's store (another client), the toast goes to Decky as before. */
import type { Note, NoteKind, NoteLevel } from './notices';

/** The key a toast drawn by the charter carries (ui/console.tsx, cxToast — the same word): it goes to Decky's toaster
 * untouched. Written here too so that Node runs this file alone. */
export const CX_TOAST_MARK = 'cxCharter';
type Tr = (fr: string, en: string) => string;

/** The words of a toast's title or body: a string, or what a React element holds as text (Decky's TranslationHelper has
 * none: '' — known keys are read by `deckyKey`). */
export function plainText(x: any, depth = 0): string {
  if (x == null || typeof x === 'boolean' || depth > 8) return '';
  if (typeof x === 'string' || typeof x === 'number') return String(x);
  if (Array.isArray(x)) return x.map((y) => plainText(y, depth + 1)).join('');
  if (typeof x === 'object' && x.props) {
    if (x.props.transText) return '';
    return plainText(x.props.children, depth + 1);
  }
  return '';
}
/** Decky's own words (a TranslationHelper element): its key and arguments, anywhere in the element. */
export function deckyKey(x: any, depth = 0): { key: string; args: Record<string, any> } | null {
  if (x == null || typeof x !== 'object' || depth > 8) return null;
  if (Array.isArray(x)) { for (const y of x) { const k = deckyKey(y, depth + 1); if (k) return k; } return null; }
  const p = x.props;
  if (!p) return null;
  if (typeof p.transText === 'string') return { key: p.transText, args: p.i18nArgs && typeof p.i18nArgs === 'object' ? p.i18nArgs : {} };
  return deckyKey(p.children, depth + 1);
}

/** Letters and digits only, lower case (notices.ts plainName, written here too so that Node runs this file alone). */
const plainName = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** « TAB MASTER ERROR » as a notification's title and sender (and « Couldn't find resume from
 * suspend registerer », in English, as its words) — another plugin's own error, in its words. The plugin it names, as Decky
 * lists it (« TabMaster »), when its title says « <name> ERROR », « <name>: error », « Erreur <name> »; '' when it does not
 * read as an error of a plugin. */
const ERROR_TITLE = /^(?:(?:error|erreur)\b\s*(?:de|d’|d'|in|of|from)?\s*[:·–-]?\s*(.+?)|(.+?)\s*[:·–-]?\s*\b(?:error|erreur)s?)\s*[!.:]*$/i;
/** « ⛔ Name: Something failed », « ❌ Name: Error », « Name: Unable to … » after a warning sign —
 * another plugin's own error with its name before a colon, marked by such a sign or said with an error word (English). */
const SIGNS = '\u26D4\u274C\u{1F6AB}\u26A0\u2757\u203C';
const SIGNED_ERROR = new RegExp(`^\\s*(?:[${SIGNS}]\\uFE0F?\\s*)?([^:·]{1,48}?)\\s*:\\s*(.+)$`, 'u');
const SIGNED = new RegExp(`^\\s*[${SIGNS}]`, 'u');
const ERROR_WORDS = /\b(?:error|errors|fail(?:ed|ure)?|unknown|unable|cannot|can't|could\s*n[o']t|invalid|missing|not\s+found|conflict|issue|crash(?:ed)?)\b/i;
export function pluginErrorOf(title: unknown, names: string[] = []): string {
  const whole = String(title ?? '').trim();
  const signed = SIGNED_ERROR.exec(whole);
  if (signed && (SIGNED.test(whole) || ERROR_WORDS.test(signed[2])) && /\p{L}/u.test(signed[1])) {
    const said = signed[1].trim();
    // « Ludusavi » is Decky's « Decky Ludusavi »: a listed name that ends with the words said
    const known = names.find((n) => plainName(n) && (plainName(n) === plainName(said) || plainName(n).endsWith(plainName(said))));
    return known || said;
  }
  const m = ERROR_TITLE.exec(whole);
  const said = (m?.[1] || m?.[2] || '').trim();
  if (!said || said.length > 48) return '';
  const known = names.find((n) => plainName(n) && plainName(n) === plainName(said));
  if (known) return known;
  // a name Decky does not list: only « NAME ERROR » all in capitals (a plugin shouting its own name), said as words
  if (whole !== whole.toUpperCase() || !/\p{L}/u.test(said)) return '';
  return said.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}

/** What a toast of Decky or of another plugin becomes in the queue: a note, `null` when it is not to be shown at all (an
 * update of Decky or of a held plugin, during the hold; Decky Toolkit's « remote input »), or 'decky' when its words cannot
 * be read (left to Decky). `names`: the plugins Decky lists (another plugin's error said by its name). */
export function noteOfToast(t: any, held: boolean, tr: Tr, names: string[] = []): Note | null | 'decky' {
  const titleKey = deckyKey(t?.title), bodyKey = deckyKey(t?.body);
  const urgent = t?.critical === true;
  const base = { onClick: typeof t?.onClick === 'function' ? t.onClick : undefined, logo: t?.logo && typeof t.logo === 'object' ? t.logo : undefined, urgent };
  // `tray: false`: shown by the queue and kept in its history, never left in Steam's tray as well
  const note = (title: string, body: string, kind: NoteKind, level: NoteLevel, key: string, source: string): Note =>
    ({ ...base, title, body, kind, level: urgent && level === 'info' ? 'action' : level, key, source, tray: false });
  if (titleKey || bodyKey) {
    const k = bodyKey?.key || titleKey?.key || '', args = { ...(titleKey?.args || {}), ...(bodyKey?.args || {}) };
    if (k === 'decky_update_available') {
      if (held) return null;
      const tag = String(args.tag_name || '').slice(0, 24);
      // said without its number by the queue (notices.ts offerWords), the number kept for outdatedNote
      return note('Decky', tr(`Decky ${tag} est disponible`.replace('  ', ' '), `Decky ${tag} is available`.replace('  ', ' ')), 'update', 'info', 'decky:loader-update', 'Decky');
    }
    if (k === 'plugin_update') {
      if (held) return null;
      const n = Math.max(1, Number(args.count) || 1);
      return note('Decky', tr(`${n} mise${n > 1 ? 's' : ''} à jour de plugins dans Decky`, `${n} plugin update${n > 1 ? 's' : ''} in Decky`), 'update', 'info', 'decky:plugin-updates', 'Decky');
    }
    if (titleKey?.key === 'plugin_load_error.toast') {
      const name = String(args.name || '').slice(0, 60);
      return note(tr('Un plugin n’a pas démarré', 'A plugin did not start'), name || 'Decky', 'other', 'action', `decky:load-error:${name}`, 'Decky');
    }
    if (k === 'decky_unsupported' || k === 'decky_unsupported_body') {
      return note('Decky', tr('Decky ne reconnaît pas cette version de Steam : certains plugins peuvent mal marcher.', 'Decky does not know this version of Steam: some plugins may not work well.'), 'other', 'action', 'decky:unsupported', 'Decky');
    }
    if (!plainText(t?.title).trim() && !plainText(t?.body).trim()) return 'decky';
  }
  const title = plainText(t?.title).trim().slice(0, 80), body = plainText(t?.body).trim().slice(0, 240);
  if (!title && !body) return 'decky';
  // the words of two plugins the console has, in its language (their own are English only)
  const free = /^found (\d+) new free games?!?$/i.exec(body);
  if (free) {
    const n = Number(free[1]) || 1;
    // its source said as what it is about (« Jeux gratuits »), never the plugin's name
    return note(tr('Jeux gratuits', 'Free games'), tr(n > 1 ? `${n} jeux gratuits à récupérer` : 'Un jeu gratuit à récupérer', n > 1 ? `${n} free games to claim` : 'A free game to claim'), 'other', 'info', 'freeloader:found', tr('Jeux gratuits', 'Free games'));
  }
  // Decky Toolkit's « Remote input from … » (a remote tool at work) is not news for the player: nothing on screen, no
  // sound, nothing in Steam's tray, no line in the history. The toast is swallowed here (null). A pairing request (another
  // body) is still shown.
  const remote = /^remote input from (.+)$/i.exec(body);
  if (remote && (!title || /^decky toolkit$/i.test(title))) return null;
  // its pairing request asks the player for something: shown, in the console's words (its code kept)
  if (/^decky toolkit pairing request$/i.test(title)) {
    const code = /\bcode\s+([A-Za-z0-9-]{2,16})\b/.exec(body)?.[1] || '';
    return note(tr('Demande d’association', 'Pairing request'), code
      ? tr(`Un appareil demande à se relier à la console · code ${code}. Menu d’accès rapide › Decky Toolkit pour accepter.`, `A device wants to pair with the console · code ${code}. Quick Access › Decky Toolkit to approve.`)
      : tr('Un appareil demande à se relier à la console. Menu d’accès rapide › Decky Toolkit pour accepter.', 'A device wants to pair with the console. Quick Access › Decky Toolkit to approve.'),
    'other', 'action', 'decky-toolkit:pairing', 'Decky Toolkit');
  }
  // another plugin's error — a neutral line in the console's language, the plugin by its name
  // (as a load that failed is said), its own English words and capitals left out; silent like any plugin's news
  // Decky Ludusavi's own errors in the console's words, under « Sauvegardes » (ludusaviNote); « jeu inconnu » only kept in the history
  const saves = ludusaviNote(title, body, tr);
  if (saves) return { ...note(saves.title, saves.body, 'other', 'info', saves.key, 'Decky Ludusavi'), ...(saves.historyOnly ? { historyOnly: true } : {}) };
  const failed = pluginErrorOf(title, names);
  if (failed) return note(tr('Un plugin a signalé une erreur', 'A plugin reported an error'), failed, 'other', 'info', `decky:plugin-error:${failed}`.slice(0, 120), 'Decky');
  const source = title || 'Decky';
  const said = note(title || 'Decky', body, 'other', 'info', `toast:${source}:${body}`.slice(0, 200), source);
  // another plugin's own English words on a console in French (DeckyHub's « Newer on GitHub than
  // in the Decky Store… » shown at 19 h 32) are not drawn: kept in the history only, where the player can read them; a
  // failure (critical) is still shown
  if (!urgent && tr('fr', 'en') === 'fr' && readsEnglish(`${title} ${body}`)) return { ...said, historyOnly: true };
  return said;
}

/** Whether words read as English rather than French: English words outnumber French ones (two of them, or one among
 * several words), and nothing in them is written the French way (an accent, « l’ », « d’ »). A name alone is not
 * English. Pure. */
const EN_WORDS = new Set(['the', 'is', 'are', 'was', 'were', 'be', 'been', 'has', 'have', 'than', 'then', 'this', 'that', 'with',
  'from', 'for', 'of', 'to', 'in', 'on', 'and', 'or', 'not', 'your', 'you', 'it', 'its', 'an', 'a', 'available', 'update',
  'updated', 'new', 'newer', 'found', 'now', 'please', 'click', 'failed', 'could', 'can', 'will', 'no', 'installed', 'installing',
  'downloaded', 'downloading', 'started', 'done', 'successfully', 'enabled', 'disabled', 'saved', 'loaded', 'error']);
const FR_WORDS = new Set(['le', 'la', 'les', 'des', 'du', 'de', 'un', 'une', 'est', 'sont', 'et', 'ou', 'pas', 'pour', 'dans',
  'sur', 'avec', 'que', 'qui', 'vos', 'votre', 'nouvelle', 'nouveau', 'disponible', 'mise', 'jour', 'plus', 'au', 'aux']);
export function readsEnglish(text: unknown): boolean {
  const s = String(text ?? '').toLowerCase();
  if (/[àâçéèêëîïôûùüÿœ]|\b[ldjnmsc][’']\p{L}/u.test(s)) return false;
  const words = s.split(/[^a-z']+/).filter(Boolean);
  const en = words.filter((w) => EN_WORDS.has(w)).length, fr = words.filter((w) => FR_WORDS.has(w)).length;
  return en > fr && (en >= 2 || words.length >= 2);
}

/** The toasts Decky Ludusavi shows after its own copy at the end of a game (read in its
 * dist: « ⛔ Ludusavi: Unknown Game » + a game's name, « ⛔ Ludusavi: Error », « ⛔ Ludusavi: Plugin Error » + its English
 * message, « Ludusavi: Cloud Conflict », « Ludusavi: Cloud Sync Issue », with a warning sign), in the console's words and under
 * « Sauvegardes » (a key `saves:…`, one line per kind in the history, the newest in place of the one before). « Unknown
 * Game » — a program Ludusavi has no rule for (VacuumTube, a video application): nothing to do, nothing to see — is only
 * kept in the history. The others are shown, silent. Its English message is never repeated. null: not Ludusavi's. */
const LUDUSAVI_TITLE = /^[^\p{L}\p{N}]*ludusavi\s*:\s*(.+?)\s*$/iu;
export function ludusaviNote(title: string, body: string, tr: Tr): { title: string; body: string; key: string; historyOnly?: boolean } | null {
  const m = LUDUSAVI_TITLE.exec(String(title || ''));
  if (!m) return null;
  const what = m[1].toLowerCase().replace(/[^a-z ]/g, '').trim();
  const game = String(body || '').trim().slice(0, 80);
  if (what === 'unknown game') return { title: tr('Sauvegarde non copiée', 'Save not copied'),
    body: game ? tr(`${game}\u00a0: l’outil des copies ne connaît pas ce jeu.`, `${game}: the copy tool does not know this game.`)
      : tr('L’outil des copies ne connaît pas ce jeu.', 'The copy tool does not know this game.'), key: 'saves:ludusavi:unknown', historyOnly: true };
  if (what === 'cloud conflict') return { title: tr('Sauvegardes en ligne en désaccord', 'Online saves out of sync'),
    body: tr('Les fichiers de la console diffèrent de la copie en ligne.', 'The console’s files differ from the online copy.'), key: 'saves:ludusavi:cloud' };
  if (what === 'cloud sync issue') return { title: tr('Sauvegardes en ligne non copiées', 'Online saves not copied'),
    body: tr('La copie en ligne n’a pas pu se faire.', 'The online copy could not be made.'), key: 'saves:ludusavi:cloud' };
  return { title: tr('Copie des sauvegardes non faite', 'Save copy not made'),
    body: tr('L’outil des copies a signalé une erreur à la fin du jeu.', 'The copy tool reported an error at the end of the game.'), key: 'saves:ludusavi:error' };
}

export type DeckyToastDeps = {
  /** window.DeckyPluginLoader (Decky 3 and 4), or null. */
  loader: () => any;
  /** notices.say: the console's queue. */
  say: (n: Note) => boolean;
  /** Whether Steam's update is held now (the last word of the backend). */
  held: () => boolean;
  tr: Tr;
  warn?: (what: string, e: unknown) => void;
  /** window.NotificationStore (both clients), or null: where a toast drawn `withoutSteamTray` goes. */
  store?: () => any;
  /** Steam's ESteamNotificationAction.New (DFL's table; 0 when it does not say). */
  newAction?: () => number;
  /** Whether Decky runs the plugin of this name now (DeckyPluginLoader.plugins). */
  loaded?: (name: string) => boolean;
  /** Calls `fn` after `ms` (setTimeout on the console, a stand-in in the tests); returns what cancels it. */
  later?: (fn: () => void, ms: number) => () => void;
  /** Called with a plugin's name when its failed load was followed by a good one (the history's line goes). */
  recovered?: (name: string) => void;
  /** The names of the plugins Decky lists (another plugin's error said by its name). */
  plugins?: () => string[];
};

/** « Un plugin n'a pas démarré » may come right before a good load of the same plugin (an installation done twice
 * in a row, a load that failed then a good one). Such a toast
 * waits LOAD_GRACE_MS: shown only if the plugin still does not run then; a plugin that runs is no alert at all. */
export const LOAD_GRACE_MS = 30_000;
export const LOAD_ERROR_KEY = 'decky:load-error:';
/** The keys of the stand-in Decky lists for a plugin whose load failed (its plugin-loader.tsx, 3.3.1 and 4.0.0: name,
 * version, an error panel, an exclamation icon, loadType); a plugin that runs carries more (its titleView, onDismount…). */
const FAILED_KEYS = new Set(['name', 'version', 'content', 'icon', 'loadType']);
/** The names of the plugins Decky runs now (DeckyPluginLoader.plugins), without the stand-ins of failed loads. */
export function runningPlugins(list: unknown): string[] {
  return (Array.isArray(list) ? list : []).filter((p: any) => p && typeof p === 'object' && typeof p.name === 'string' && p.name
    && Object.keys(p).some((k) => !FAILED_KEYS.has(k))).map((p: any) => String(p.name));
}

/** Inside it, a toast of the charter (CX_TOAST_MARK) reaching Decky's toaster is shown without a place in Steam's tray. */
let outsideTray = 0;
export function withoutSteamTray<T>(draw: () => T): T {
  outsideTray++;
  try { return draw(); } finally { outsideTray--; }
}

/** What Decky's toaster does with a toast (Decky 3.3.1 and 4.0.0 alike: its defaults, the data its renderer draws), minus
 * the tray: `fnTray` is null, so Steam's ProcessNotification shows the toast and adds nothing to its tray. null when Steam's
 * store is not the one known here (the caller then gives the toast to Decky as before). */
export function toastOutsideTray(t: any, store: any, newAction = 0, warn?: (what: string, e: unknown) => void): { data: any; dismiss(): void } | null {
  if (!store || typeof store.ProcessNotification !== 'function' || typeof store.m_nNextTestNotificationID !== 'number') return null;
  if (t.sound === undefined) t.sound = 6;
  if (t.playSound === undefined) t.playSound = true;
  if (t.showToast === undefined) t.showToast = true;
  if (t.timestamp === undefined) t.timestamp = new Date();
  if (t.showNewIndicator === undefined) t.showNewIndicator = true;
  const duration = t.duration || (t.duration = 5e3);
  const data = { nNotificationID: store.m_nNextTestNotificationID++, bNewIndicator: t.showNewIndicator, rtCreated: Date.now(),
    eType: t.eType || 31, eSource: 1, nToastDurationMS: duration, data: t, decky: true };
  const info = { showToast: t.showToast, sound: t.sound, playSound: t.playSound, eFeature: 0, toastDurationMS: duration, bCritical: t.critical, fnTray: null };
  // once handed, never handed again to Decky: a second toast would be worse than a lost one (Decky itself only logs)
  try { store.ProcessNotification(info, data, newAction); } catch (e) { warn?.('steam', e); }
  return { data: t, dismiss() { /* nothing of Steam's tray to touch: none was made */ } };
}

/** Decky's toaster through the queue; what it gives back puts it as it was. */
export function routeDeckyToasts(deps: DeckyToastDeps): () => void {
  let toaster: any = null;
  try { toaster = deps.loader()?.toaster ?? null; } catch { toaster = null; }
  if (!toaster || typeof toaster.toast !== 'function') return () => undefined;
  const own = Object.prototype.hasOwnProperty.call(toaster, 'toast');
  const before = toaster.toast;
  let on = true;
  const waiting = new Map<string, () => void>();
  const mine = function (this: any, t: any) {
    const pass = () => before.call(this === undefined ? toaster : this, t);
    if (on && outsideTray > 0 && t && typeof t === 'object' && t[CX_TOAST_MARK]) {
      let shown: ReturnType<typeof toastOutsideTray> = null;
      try { shown = toastOutsideTray(t, deps.store?.(), deps.newAction?.() ?? 0, deps.warn); } catch (e) { deps.warn?.('store', e); }
      if (shown) return shown;
    }
    if (!on || !t || typeof t !== 'object' || t[CX_TOAST_MARK] || t.showToast === false) return pass();
    let n: Note | null | 'decky';
    let names: string[] = [];
    try { names = deps.plugins?.() || []; } catch { names = []; }
    try { n = noteOfToast(t, deps.held(), deps.tr, names); } catch (e) { deps.warn?.('toast', e); return pass(); }
    if (n === 'decky') return pass();
    if (n && String(n.key || '').startsWith(LOAD_ERROR_KEY) && deps.later && deps.loaded) {
      const name = String(n.key).slice(LOAD_ERROR_KEY.length), note = n;
      try { waiting.get(name)?.(); } catch { /* gone */ }
      try {
        waiting.set(name, deps.later(() => {
          waiting.delete(name);
          if (!on) return;
          let runs = false;
          try { runs = !!name && deps.loaded!(name); } catch { runs = false; }
          if (runs) { try { deps.recovered?.(name); } catch { /* the history is a convenience */ } return; }
          try { deps.say(note); } catch (e) { deps.warn?.('queue', e); }
        }, LOAD_GRACE_MS));
      } catch (e) { deps.warn?.('later', e); try { deps.say(note); } catch { /* lost */ } }
    } else if (n) { try { deps.say(n); } catch (e) { deps.warn?.('queue', e); } }
    // Decky's form, with a dismiss of its own: nothing of Steam's tray is ever removed from here
    return { data: t, dismiss() { /* the queue keeps its own; Steam's tray is never touched */ } };
  };
  try { toaster.toast = mine; } catch (e) { deps.warn?.('patch', e); return () => undefined; }
  return () => {
    on = false;
    for (const cancel of waiting.values()) { try { cancel(); } catch { /* gone */ } }
    waiting.clear();
    if (toaster.toast !== mine) return;          // another plugin wrapped it since: ours passes everything through
    try { if (own) toaster.toast = before; else delete toaster.toast; } catch { /* left passing through */ }
  };
}

/** Decky's version information as shown during the hold: no remote version, nothing to install (its button greyed). */
export function heldVersionInfo(v: any): any {
  if (!v || typeof v !== 'object') return v;
  return { ...v, remote: undefined, all: undefined, updatable: false };
}

export type DeckyStateMask = { refresh: () => void; stop: () => void };
/** Decky's state (DeckyPluginLoader.deckyState) without its pending updates while `held()`; `refresh` after `held` changed. */
export function maskDeckyUpdates(state: any, held: () => boolean): DeckyStateMask {
  const names = ['setVersionInfo', 'setHasLoaderUpdate', 'setUpdates'] as const;
  if (!state || names.some((k) => typeof state[k] !== 'function') || typeof state.publicState !== 'function') return { refresh: () => undefined, stop: () => undefined };
  const orig: Record<string, (...a: any[]) => any> = {};
  const own: Record<string, boolean> = {};
  for (const k of names) { orig[k] = state[k]; own[k] = Object.prototype.hasOwnProperty.call(state, k); }
  let pub: any = {};
  try { pub = state.publicState() || {}; } catch { pub = {}; }
  const real = { versionInfo: pub.versionInfo ?? null, hasLoaderUpdate: !!pub.hasLoaderUpdate, updates: pub.updates ?? null };
  const shown = () => {
    const h = held();
    return { versionInfo: h ? heldVersionInfo(real.versionInfo) : real.versionInfo, hasLoaderUpdate: h ? false : real.hasLoaderUpdate,
      updates: h && real.updates ? new Map() : real.updates };
  };
  const mine: Record<string, (...a: any[]) => any> = {
    setVersionInfo(v: any) { real.versionInfo = v; return orig.setVersionInfo.call(state, shown().versionInfo); },
    setHasLoaderUpdate(x: any) { real.hasLoaderUpdate = !!x; return orig.setHasLoaderUpdate.call(state, shown().hasLoaderUpdate); },
    setUpdates(u: any) { real.updates = u; return orig.setUpdates.call(state, shown().updates); },
  };
  for (const k of names) state[k] = mine[k];
  const apply = () => {
    const s = shown();
    try { orig.setVersionInfo.call(state, s.versionInfo); orig.setHasLoaderUpdate.call(state, s.hasLoaderUpdate); orig.setUpdates.call(state, s.updates); } catch { /* Decky changed */ }
  };
  apply();
  let stopped = false;
  return {
    refresh: () => { if (!stopped) apply(); },
    stop: () => {
      if (stopped) return;
      stopped = true;
      for (const k of names) if (state[k] === mine[k]) { try { if (own[k]) state[k] = orig[k]; else delete state[k]; } catch { /* left */ } }
      try { orig.setVersionInfo.call(state, real.versionInfo); orig.setHasLoaderUpdate.call(state, real.hasLoaderUpdate); orig.setUpdates.call(state, real.updates); } catch { /* Decky changed */ }
    },
  };
}
