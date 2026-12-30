/*« Faire de la place », the part Node runs in the tests: GameDeck's library turned into what the backend lists,
 * the words of a save's state, and how long ago a game was started. Nothing here deletes anything: the uninstall is
 * Steam's own wizard or GameDeck's `uninstall_game` (cards.tsx). */

export type GameDeckRow = { id: string; title: string; size: number; dir: string; last_played: number; installed_at: number; appid: number;
  /**Its entry in GameDeck's catalogue ('' when it has none): GameDeck's question about its saves goes by it. */
  catalog?: string;
  /**Where its saves may be — GameDeck's own Wine prefix, and the ids of Steam's prefixes (compatdata) it may run in. */
  prefix?: string; ids?: number[] };

const num = (v: any) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
/** An epoch in seconds, from seconds, milliseconds or an ISO date. */
export function epoch(v: any): number {
  if (typeof v === 'string' && v && !/^\d+$/.test(v)) { const t = Date.parse(v); return Number.isFinite(t) ? Math.floor(t / 1000) : 0; }
  const n = num(v);
  return n > 1e12 ? Math.floor(n / 1000) : n;
}

/** GameDeck's library (its `get_library`) as the backend takes it: the games it installed itself, never a native Steam game
 * it only links (Steam lists that one), nor one whose files are offline. `played(appid)`: the last time Steam started its
 * shortcut (appStore), 0 when unknown. `byName(title)`: the id of Steam's one shortcut of that name, 0 when none or several —
 * for a game GameDeck keeps no `steam_appid` for though its shortcut is in Steam (otherwise drawn
 * as a letter on the page Stockage, without its page in the library). */
export function gameDeckRows(library: any, played: (appid: number) => number, byName: (title: string) => number = () => 0): GameDeckRow[] {
  const out: GameDeckRow[] = [];
  for (const g of Array.isArray(library) ? library : []) {
    if (!g || typeof g !== 'object' || g.steam_native_link || g.offline || g.presence === 'offline') continue;
    const id = String(g.id || ''), title = String(g.display_title || g.title || '');
    if (!id || !title) continue;
    const shortcut = num(g.steam_appid) || num(byName(title));
    // the shortcut GameDeck adopted keeps its first prefix (« adopted-steam-3626785983 »: 007 First Light's saves are there)
    const adopted = /^adopted-steam-(\d+)$/.exec(id);
    const ids = [...new Set([shortcut, num(byName(title)), adopted ? num(adopted[1]) : 0].filter(Boolean))];
    // the last time any of its shortcuts was played — 007 First Light, played from the shortcut GameDeck
    // adopted, said « Jamais lancé » by its newer one
    out.push({ id, title, size: num(g.installed_size || g.size), dir: String(g.install_dir || ''),
      last_played: Math.max(0, ...ids.map((n) => epoch(played(n)))), installed_at: epoch(g.installed_at || g.added_at || g.created_at), appid: shortcut,
      prefix: typeof g.prefix === 'string' ? g.prefix : '', ids, catalog: typeof g.catalog_id === 'string' ? g.catalog_id : '' });
  }
  return out;
}

export type Words = (fr: string, en: string) => string;
export type SaveTone = 'ok' | 'warn' | 'info';

/** The line about a game's saves: [tone, text]. `save`: the backend's {cloud, ludusavi}, or null while not yet read. */
export function saveLine(save: any, tr: Words): [SaveTone, string] {
  if (!save) return ['info', tr('Sauvegardes : vérification…', 'Saves: checking…')];
  const cloud = save.cloud?.state, lu = save.ludusavi?.state;
  const parts: string[] = [];
  if (cloud === 'yes') parts.push(tr('Cloud Steam', 'Steam Cloud'));
  const ludusavi: Record<string, string> = {
    saved: tr('Copie locale à jour', 'Local copy up to date'), changed: tr('Copie locale : partie changée depuis', 'Local copy: save changed since'),
    new: tr('Copie locale : jamais faite', 'Local copy: never made'), none: tr('Copie locale : aucune partie trouvée', 'Local copy: no save found'),
    ignored: tr('Copie locale : jeu exclu', 'Local copy: game left out'), missing: tr('Copie locale : outil absent', 'Local copy: tool not installed'),
    later: tr('Copie locale : après le jeu', 'Local copy: after the game'), unknown: tr('Copie locale : inconnue', 'Local copy: unknown'),
  };
  // saves Ludusavi does not see (an emulated Steam client's, `loose`) — never « aucune sauvegarde »
  const uncovered = Number(save.loose) > 0 && !['saved', 'changed', 'new', 'later'].includes(lu);
  if (uncovered) parts.push(tr('Copie locale : dossier non couvert', 'Local copy: folder not covered'));
  else if (lu) parts.push(ludusavi[lu] || ludusavi.unknown);
  const safe = cloud === 'yes' || lu === 'saved';
  const tone: SaveTone = safe ? 'ok' : uncovered || lu === 'changed' || lu === 'new' ? 'warn' : 'info';
  return [tone, parts.length ? parts.join(' · ') : tr('Sauvegardes : inconnu', 'Saves: unknown')];
}

/** « Pas lancé depuis 5 mois », « Jamais lancé ». */
export function sinceLine(lastPlayed: number, now: number, tr: Words): string {
  if (!lastPlayed) return tr('Jamais lancé', 'Never started');
  const months = Math.max(1, Math.floor((now - lastPlayed) / (30.44 * 86400)));
  if (months >= 24) { const y = Math.floor(months / 12); return tr(`Pas lancé depuis ${y} ans`, `Not started for ${y} years`); }
  return tr(`Pas lancé depuis ${months} mois`, `Not started for ${months} month${months > 1 ? 's' : ''}`);
}

/**One game of the list « Les plus gros jeux » of the page Stockage, Steam's or GameDeck's. `appid`: its page
 * in the library (a GameDeck game: its Steam shortcut, 0 when it has none). */
export type BigGame = { key: string; kind: 'steam' | 'gamedeck'; name: string; size: number; appid: number; id?: string; prefix?: string; ids?: number[]; catalog?: string };

/** Steam's biggest games (the backend's `games`) and GameDeck's (gameDeckRows) in one list, the biggest first: the games
 * GameDeck installed are often the ones that fill the disk, and Steam's own list did not show them. */
export function biggestGames(steam: any, gamedeck: GameDeckRow[], limit = 12): BigGame[] {
  const out: BigGame[] = [];
  for (const g of Array.isArray(steam) ? steam : []) {
    const appid = num(g?.appid), size = num(g?.size);
    if (appid && size) out.push({ key: `steam:${appid}`, kind: 'steam', name: String(g.name || appid), size, appid });
  }
  for (const g of gamedeck || []) if (g.size) out.push({ key: `gamedeck:${g.id}`, kind: 'gamedeck', name: g.title, size: g.size, appid: g.appid, id: g.id, prefix: g.prefix, ids: g.ids, catalog: g.catalog });
  return out.sort((a, b) => b.size - a.size || a.name.localeCompare(b.name)).slice(0, limit);
}

// ----: the state of a game's saves on the page Stockage ---------------------------------------------

/** A game's name as both Steam and Ludusavi may write it: no accents, no ®™©, no punctuation, lower case. */
export function saveKey(name: string): string {
  return String(name || '').replace(/[®™©]/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Ludusavi's newest copy of a game (`games`: the backend's {Ludusavi's name: epoch}), 0 when it keeps none. */
export function lastSave(name: string, games: Record<string, number> | null | undefined): number {
  const key = saveKey(name);
  if (!key || !games) return 0;
  let best = 0;
  for (const [n, t] of Object.entries(games)) if (saveKey(n) === key && Number(t) > best) best = Number(t);
  return best;
}

/**What is really there for a game without a copy — `found`, the files Ludusavi would copy (null: not asked, a game it
 * does not know); `loose`, the files of an emulated Steam client (« GSE Saves », Goldberg, OnlineFix) in its prefix. */
export type SaveEvidence = { found: number | null; loose: number };
export type SavesOverview = { installed: boolean; games: Record<string, number>; known?: Record<string, string> | null; evidence?: Record<string, SaveEvidence> | null };

/** « Sauvegarde : le 3 décembre » / « Sauvegarde : aucune »; null when Ludusavi is not there (nothing is known then).
 * `date`: the charter's date format (cxFmt.date).
 * `key` — the game's key in `overview.known`, Ludusavi's answer for it ({key: its title, '' when it
 * does not know the game}). A game it knows without a copy has « pas encore de partie » (its folder is watched, nothing
 * found in it yet: copied at the next rest once played); one it does not know is « dossier non couvert » (no copy will
 * ever be made of it). Ludusavi's own title finds the copy of a game named otherwise here (« Call of Duty 2 · CB
 * Launcher » is « Call of Duty 2 » for it).
 * « pas encore de partie » only once the folders were looked at (`overview.evidence`)
 * and nothing was found — 007 First Light, known to Ludusavi by a rule without files, kept three saves in « GSE Saves » and
 * the line said « pas encore de partie ». Files Ludusavi would copy: « pas encore copiée » (the next copy takes them); files
 * of an emulated Steam client it does not take: « dossier non couvert »; not looked at yet (a game running): « à vérifier ». */
export function saveSay(name: string, overview: SavesOverview | null, tr: Words,
  date: (d: Date) => string, key?: string): { tone: SaveTone; text: string } | null {
  if (!overview?.installed) return null;
  const known = key && overview.known && Object.prototype.hasOwnProperty.call(overview.known, key) ? overview.known[key] : undefined;
  const t = Math.max(lastSave(name, overview.games), known ? lastSave(known, overview.games) : 0);
  if (t) return { tone: 'ok', text: tr(`Sauvegarde : le ${date(new Date(t * 1000))}`, `Save: ${date(new Date(t * 1000))}`) };
  const seen = key && overview.evidence && Object.prototype.hasOwnProperty.call(overview.evidence, key) ? overview.evidence[key] : undefined;
  if (known) {
    if (!seen || seen.found === null || seen.found === undefined) return { tone: 'info', text: tr('Sauvegarde : à vérifier', 'Save: to be checked') };
    if (seen.found > 0) return { tone: 'warn', text: tr('Sauvegarde : pas encore copiée', 'Save: not copied yet') };
    if (seen.loose > 0) return { tone: 'warn', text: tr('Sauvegarde : dossier non couvert', 'Save: folder not covered') };
    return { tone: 'info', text: tr('Sauvegarde : pas encore de partie', 'Save: no game saved yet') };
  }
  if (known === '') return { tone: 'warn', text: tr('Sauvegarde : dossier non couvert', 'Save: folder not covered') };
  return { tone: 'warn', text: tr('Sauvegarde : aucune', 'Save: none') };
}

/** The games of the page as the backend asks Ludusavi about them (savecopy.known_titles). */
export function savesWanted(games: BigGame[]): { key: string; name: string; appid: number; steam: boolean; id?: string; prefix?: string; ids?: number[] }[] {
  return (games || []).map((g) => ({ key: g.key, name: g.name, appid: g.appid, steam: g.kind === 'steam',
    ...(g.kind === 'gamedeck' ? { id: g.id || '', prefix: g.prefix || '', ids: g.ids || [] } : {}) }));
}

/** The last copy of the saves (the backend's `keeper`, savekeep.py), in a line: « Dernière copie : le 13 décembre · 37 jeux ».
 * Before the first: when it will be made. */
export function copyLine(k: any, tr: Words, date: (d: Date) => string): { tone: SaveTone; text: string } {
  if (k?.running) return { tone: 'info', text: tr('Copie des sauvegardes en cours…', 'Copying the saves…') };
  const done = Number(k?.done_at) || (k?.result === 'ok' ? Number(k?.at) || 0 : 0) || Number(k?.first) || 0;
  const failed = k?.result === 'failed' || k?.result === 'space';
  if (!done) return failed ? { tone: 'warn', text: k.result === 'space' ? tr('Pas assez de place pour la première copie.', 'Not enough room for the first copy.') : tr('La première copie a échoué.', 'The first copy failed.') }
    : { tone: 'info', text: tr('Première copie au prochain repos de la console.', 'First copy at the console’s next rest.') };
  const games = Number(k?.games) || 0;
  const when = tr(`Dernière copie : le ${date(new Date(done * 1000))}`, `Last copy: ${date(new Date(done * 1000))}`);
  const text = games ? `${when} · ${tr(`${games} jeu${games > 1 ? 'x' : ''}`, `${games} game${games > 1 ? 's' : ''}`)}` : when;
  return failed ? { tone: 'warn', text: `${text} · ${tr('la suivante a échoué', 'the next one failed')}` } : { tone: 'ok', text };
}

const SHORTCUT_TYPE = 1073741824;

/** The id of the one shortcut (non-Steam game) of `apps` whose name is `title`, 0 when there is none or more than one. */
export function shortcutByName(apps: any[], title: string): number {
  const want = String(title || '').trim().toLowerCase();
  if (!want) return 0;
  const found = (Array.isArray(apps) ? apps : []).filter((a) => a?.app_type === SHORTCUT_TYPE && String(a?.display_name || '').trim().toLowerCase() === want);
  return found.length === 1 ? num(found[0].appid) : 0;
}

// ---- and: one voice on the saves -------------------------------------------------

/** What GameDeck knows of a game's saves (its `get_catalog_saves`: the last copy, GameDeck's or Ludusavi's, and the state
 * Ludusavi finds now), said by ConsoleDeck in the console's words — GameDeck passes the information, ConsoleDeck speaks.
 * null when GameDeck says nothing usable (the caller keeps its own line). `date`: the charter's date format. */
export function gameDeckSaveSay(r: any, tr: Words, date: (d: Date) => string): { tone: SaveTone; text: string } | null {
  if (!r || typeof r !== 'object' || r.ok === false) return null;
  const at = Number(r.last_copy?.at) || 0, state = String(r.saves?.state || '');
  if (at) {
    const d = date(new Date(at * 1000));
    return state === 'changed' ? { tone: 'warn', text: tr(`Sauvegarde : copie du ${d}, plus ancienne que les dernières parties`, `Save: copy of ${d}, older than the latest games`) }
      : { tone: 'ok', text: tr(`Sauvegarde : le ${d}`, `Save: ${d}`) };
  }
  if (state === 'pending') return { tone: 'warn', text: tr('Sauvegarde : des parties existent, aucune copie', 'Save: saved games exist, no copy') };
  if (state === 'no-save') return { tone: 'info', text: tr('Sauvegarde : pas encore de partie', 'Save: no game saved yet') };
  if (state === 'not-covered') return { tone: 'warn', text: tr('Sauvegarde : dossier non couvert', 'Save: folder not covered') };
  if (state === 'unavailable') return { tone: 'warn', text: tr('Sauvegarde : outil de copie absent', 'Save: copy tool not installed') };
  return null;
}

/** « de Celeste », « d’Undertale »: French elides « de » before a vowel (seen). A name starting with an
 * « h » keeps « de » (an aspirated h is as common in game titles as a mute one). */
export function deName(name: string): string {
  return /^[aeiouyàâäéèêëîïôöùûüœæ]/i.test(String(name || '').trim()) && !/^y[aeiou]/i.test(String(name || '').trim()) ? `d’${name}` : `de ${name}`;
}

/** Why GameDeck did not uninstall, or did not copy, in words — never its raw error; its « a game runs »
 * (busy_answer: `game_running`, `unidentified` when it cannot tell whether the running game is this one) is said too. */
export function gameDeckRefusal(r: any, name: string, tr: Words): string {
  if (r?.game_running && r?.unidentified) return tr(`Un jeu est en cours, et le Catalogue ne peut pas savoir si c’est ${name} : quitter le jeu en cours, puis désinstaller.`,
    `A game is running, and the Catalog cannot tell whether it is ${name}: quit the running game, then uninstall.`);
  if (r?.game_running) return tr(`${name} est en cours : quitter le jeu, puis désinstaller.`, `${name} is running: quit the game, then uninstall.`);
  if (r?.steam_native) return tr(`${name} est un jeu Steam : sa désinstallation passe par Steam.`, `${name} is a Steam game: Steam uninstalls it.`);
  if (r?.requires_detach) return tr(`Le Catalogue garde les fichiers ${deName(name)}, ajouté depuis un autre dossier : « Ne plus gérer » dans le Catalogue.`,
    `The Catalog keeps the files of ${name}, added from another folder: “Stop managing” in the Catalog.`);
  if (r?.absent) return tr('Le Catalogue ne répond pas : il n’est pas chargé.', 'The Catalog does not answer: it is not loaded.');
  return tr(`Le Catalogue n’a pas pu désinstaller ${name}. Son journal dit pourquoi.`, `The Catalog could not uninstall ${name}. Its log says why.`);
}

/** GameDeck's copy of the saves did not end in time: still running, the game is kept (never uninstalled under it). */
export function copyStillRunning(name: string, tr: Words): string {
  return tr(`La copie des parties ${deName(name)} est encore en cours : ${name} est gardé. Désinstaller une fois la copie finie.`,
    `The copy of ${name}’s saves is still running: ${name} is kept. Uninstall once the copy is done.`);
}

/** What « Copier puis désinstaller » says when the copy did not hold the saves (GameDeck's copy_catalog_saves). */
export function copyRefusal(r: any, tr: Words): string {
  const e = String(r?.error || '');
  if (e === 'unavailable') return tr('L’outil des copies de parties n’est pas installé : aucune copie possible.', 'The tool that copies the saves is not installed: no copy can be made.');
  if (e === 'running') return tr('Un jeu est en cours : la copie attend sa fin.', 'A game is running: the copy waits until it ends.');
  if (e === 'nothing') return tr('Aucune partie trouvée à copier.', 'No save found to copy.');
  return tr('La copie des parties a échoué.', 'Copying the saves failed.');
}
