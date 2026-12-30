/* « Mode de ce jeu »: a profile of BC-250 Performance per game, active while the game runs; the one of before at its end.
 * BC-250 Performance (plugin `bc250-power`, by mix3d) keeps its profiles and applies them to the GPU governor; ConsoleDeck
 * only makes one of its own profiles active, by the same call its panel makes (`set_active_profile`), and only an id it
 * has just read from its list (`list_profiles`). It never creates, edits or applies a profile itself.
 *  - a game starts (Steam's app lifetime) and has a mode: the note {game, profile before, profile applied} is written
 *    first (backend, gamemode.py), then the profile is made active. Already active and nothing noted: nothing to do.
 *    No active profile before: nothing is switched (it could not be given back).
 *  - the game stops: the profile of before is made active again, unless the player chose another one by hand meanwhile
 *    (the active profile is no longer the one applied): that choice is left. The note goes either way.
 *  - at load: a note whose game no longer runs (Decky reloaded, a reboot during a game) is settled the same way; a game
 *    already running with a mode gets it.
 *  - a mode chosen or set to « Aucun » from the panel while that game runs takes effect at once.
 * Every step goes through one queue: a start, a stop and a choice never cross. Nothing here imports Steam or Decky: Node
 * runs this file as it is in the tests. */
export type Profile = { id: string; name: string };
export type Profiles = { profiles: Profile[]; active: string };
export type Note = { appid: number; before: string; applied: string };

const ID_MAX = 64;
/** A profile id as text (BC-250 Performance makes them from the time in ms), printable, at most 64 characters, else ''. */
export function profileId(v: any): string {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  const s = String(v).trim();
  return s && s.length <= ID_MAX && !/[\u0000-\u001f\u007f]/.test(s) ? s : '';
}
export function appIdOf(v: any): number {
  const s = String(v ?? '').trim();
  if (!/^\d{1,10}$/.test(s)) return 0;
  const n = Number(s);
  return n > 0 && n <= 0xFFFFFFFF ? n : 0;
}

/** The answer of `list_profiles`, or null when it cannot be trusted (no answer, a damaged file of theirs). */
export function cleanProfiles(r: any): Profiles | null {
  if (!r || typeof r !== 'object' || r.corrupt === true || !Array.isArray(r.profiles)) return null;
  const profiles: Profile[] = [];
  for (const p of r.profiles) {
    const id = profileId(p?.id);
    if (!id || profiles.some((q) => q.id === id)) continue;
    const name = String(p?.name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60);
    profiles.push({ id, name: name || id });
  }
  const active = profileId(r.active_id);
  return { profiles, active: profiles.some((p) => p.id === active) ? active : '' };
}

export function cleanNote(n: any): Note | null {
  const appid = appIdOf(n?.appid), before = profileId(n?.before), applied = profileId(n?.applied);
  return appid && before && applied ? { appid, before, applied } : null;
}

export const has = (list: Profiles, id: string) => !!id && list.profiles.some((p) => p.id === id);
export const nameOf = (list: Profiles | null, id: string) => list?.profiles.find((p) => p.id === id)?.name || '';

/** The mode chosen for a game ('' : « Aucun »). */
export function modeOf(settings: any, appid: number): string {
  const m = settings?.game_modes;
  return m && typeof m === 'object' ? profileId(m[String(appid)]) : '';
}
/** What to save for a choice: the whole map (the backend merges settings key by key); '' takes the game out. */
export function modePatch(settings: any, appid: number, id: string): { game_modes: Record<string, string> } {
  const m: Record<string, string> = { ...(settings?.game_modes && typeof settings.game_modes === 'object' ? settings.game_modes : {}) };
  const pid = profileId(id);
  if (pid) m[String(appid)] = pid; else delete m[String(appid)];
  return { game_modes: m };
}

export type StartPlan = { kind: 'none'; why: 'no-mode' | 'missing' | 'no-before' | 'already' } | { kind: 'switch' | 'note'; note: Note };
/** A game with `mode` starts (or its mode is chosen while it runs). `note`: one left by an earlier game, whose profile of
 * before is kept (the one the player had before any game). */
export function planStart(appid: number, mode: string, list: Profiles, note: Note | null): StartPlan {
  if (!mode) return { kind: 'none', why: 'no-mode' };
  if (!has(list, mode)) return { kind: 'none', why: 'missing' };        // deleted in BC-250 Performance since
  const before = note ? note.before : list.active;
  if (!before) return { kind: 'none', why: 'no-before' };
  if (!note && list.active === mode) return { kind: 'none', why: 'already' };
  return { kind: list.active === mode ? 'note' : 'switch', note: { appid, before, applied: mode } };
}

export type EndPlan = { kind: 'none' | 'clear'; why: string } | { kind: 'restore'; to: string };
/** The game of `note` ended: give the profile of before back, unless the player changed it by hand meanwhile. */
export function planEnd(list: Profiles, note: Note | null): EndPlan {
  if (!note) return { kind: 'none', why: 'no-note' };
  if (!has(list, note.before)) return { kind: 'clear', why: 'before-gone' };
  if (note.before === note.applied || list.active === note.before) return { kind: 'clear', why: 'already-back' };
  if (list.active !== note.applied) return { kind: 'clear', why: 'changed-by-hand' };
  return { kind: 'restore', to: note.before };
}

/**The rest's own profile — BC-250 Performance's « Repos » (its id `bc250-repos`, else a profile named
 * « Repos » or « Rest »); '' when it has none. */
export type RestNote = { before: string; applied: string };
export function restProfile(list: Profiles): string {
  const byId = list.profiles.find((p) => p.id === 'bc250-repos');
  if (byId) return byId.id;
  const byName = list.profiles.find((p) => /^(repos|rest)$/i.test(p.name.trim()));
  return byName ? byName.id : '';
}
/** The name of that profile as BC-250 Performance shows it (« Repos »); '' when it has none. */
export function restProfileName(list: Profiles | null): string {
  if (!list) return '';
  const id = restProfile(list);
  return id ? (list.profiles.find((p) => p.id === id)?.name.trim() || '') : '';
}
/**What « Consommation réduite » does, in words — with BC-250 Performance's rest profile when it is there
 * (`profile`, its name: taken during the rest, the profile of before given back at the wake), else without it. */
export function lowPowerHint(profile: string, tr: (fr: string, en: string) => string): string {
  const name = String(profile || '').trim().slice(0, 40);
  if (!name) return tr('Graphique au plus bas et processeur en économie pendant le repos ; tout est rendu au réveil.',
    'Graphics at their lowest and the processor saving power while resting. Everything is restored when the console wakes.');
  // « BC-250 » never broken at its hyphen (a word joiner after it: « BC- » then « 250 » on the next line, seen on the TV)
  return tr(`Graphique au plus bas, processeur en économie et profil « ${name} » de BC-\u2060250 Performance pendant le repos ; au réveil, tout est rendu, le profil d’avant compris.`,
    `Graphics at their lowest, the processor saving power and BC-\u2060250 Performance’s “${name}” profile while resting. Everything is restored when the console wakes, your profile included.`);
}
export function cleanRestNote(n: any): RestNote | null {
  const before = profileId(n?.before), applied = profileId(n?.applied);
  return before && applied ? { before, applied } : null;
}

export type Deps = {
  settings: () => any;
  list: () => Promise<Profiles | null>;           // null: BC-250 Performance absent or not answering
  activate: (id: string) => Promise<boolean>;
  readNote: () => Promise<Note | null>;
  putNote: (n: Note) => Promise<boolean>;
  clearNote: () => Promise<void>;
  running: () => number[] | null;                 // Steam's running apps (null: unknown)
  log?: (...a: any[]) => void;
  /**BC-250 Performance refused a profile — said to the player, not only logged. */
  failed?: (f: { step: 'start' | 'end'; appid: number; profile: string }) => void;
  /**Where the profile of before a rest is kept (the frontend's storage), so that a reload of the plugin
   * during a rest still gives it back. Absent: the rest changes no profile. */
  restNote?: { read: () => RestNote | null; write: (n: RestNote | null) => void };
};

export function gameModes(d: Deps) {
  const log = d.log ?? (() => undefined);
  let chain: Promise<any> = Promise.resolve();
  const queue = <T>(fn: () => Promise<T>): Promise<T | 'failed'> => {
    const p = chain.then(fn).catch((e) => { log('failed', String(e?.message || e)); return 'failed' as const; });
    chain = p;
    return p;
  };

  async function start(appid: number): Promise<string> {
    const mode = modeOf(d.settings(), appid);
    if (!mode) return 'no-mode';
    const list = await d.list();
    if (!list) return 'unavailable';
    const plan = planStart(appid, mode, list, await d.readNote());
    if (plan.kind === 'none') { log('start', appid, plan.why); return plan.why; }
    if (!(await d.putNote(plan.note))) { log('start', appid, 'note not written: nothing switched'); return 'note-failed'; }
    if (plan.kind === 'note') { log('start', appid, 'noted', plan.note.before, '->', plan.note.applied); return 'noted'; }
    const ok = await d.activate(plan.note.applied);
    log('start', appid, ok ? 'switched' : 'switch refused', plan.note.before, '->', plan.note.applied);
    if (!ok) { try { d.failed?.({ step: 'start', appid, profile: plan.note.applied }); } catch { /* told in the log */ } }
    return ok ? 'switched' : 'refused';
  }

  async function finish(note: Note | null): Promise<string> {
    if (!note) return 'no-note';
    const list = await d.list();
    if (!list) return 'unavailable';              // kept: tried again at the next stop or load
    const plan = planEnd(list, note);
    if (plan.kind === 'restore') {
      const ok = await d.activate(plan.to);
      log('end', note.appid, ok ? 'given back' : 'give back refused', plan.to);
      if (!ok) { try { d.failed?.({ step: 'end', appid: note.appid, profile: plan.to }); } catch { /* told in the log */ } }
      await d.clearNote();
      return ok ? 'restored' : 'refused';
    }
    log('end', note.appid, plan.why);
    if (plan.kind === 'clear') await d.clearNote();
    return plan.why;
  }

  return {
    /** Steam says `appid` started. */
    started: (appid: number) => queue(() => start(appid)),
    /** Steam says `appid` stopped. */
    stopped: (appid: number) => queue(async () => {
      const note = await d.readNote();
      if (!note) return 'not-noted';
      if (note.appid === appid) return finish(note);
      const running = d.running();                // a note of another game whose end was missed
      return running && !running.includes(note.appid) ? finish(note) : 'not-noted';
    }),
    /** The mode of `appid` was just saved from the panel: at once when that game runs. */
    chosen: (appid: number) => queue(async () => {
      if (!(d.running() || []).includes(appid)) return 'not-running';
      if (modeOf(d.settings(), appid)) return start(appid);
      const note = await d.readNote();
      return note && note.appid === appid ? finish(note) : 'not-noted';
    }),
    /** At load: a note whose game no longer runs is settled; a game running with a mode gets it. */
    settle: () => queue(async () => {
      const running = d.running();
      if (running === null) return 'unknown';
      const note = await d.readNote();
      const out = note && !running.includes(note.appid) ? await finish(note) : 'kept';
      // a game noted already had its start (and the player may have changed the profile by hand since): left as it is
      for (const id of running) if (!(note && note.appid === id)) await start(id);
      return out;
    }),
    /**The rest began and its game is frozen: BC-250 Performance's « Repos » until the wake; the profile
     * in place (a game's mode included) is noted first, in the same queue as a game's start and stop. */
    rested: () => queue(async () => {
      if (!d.restNote) return 'no-store';
      if (d.restNote.read()) return 'noted';
      const list = await d.list();
      if (!list) return 'unavailable';
      const repos = restProfile(list);
      if (!repos) return 'missing';
      if (!list.active) return 'no-before';
      if (list.active === repos) return 'already';
      d.restNote.write({ before: list.active, applied: repos });
      const ok = await d.activate(repos);
      log('rest', ok ? 'switched' : 'refused', list.active, '->', repos);
      if (!ok) d.restNote.write(null);
      return ok ? 'switched' : 'refused';
    }),
    /** The wake: the profile of before the rest, unless another was chosen meanwhile (that choice is left). */
    woke: () => queue(async () => {
      const note = d.restNote?.read();
      if (!note) return 'not-noted';
      const list = await d.list();
      if (!list) return 'unavailable';              // kept: tried again at the next wake or load
      d.restNote!.write(null);
      if (list.active !== note.applied) { log('wake', 'changed meanwhile: left'); return 'changed-by-hand'; }
      if (!has(list, note.before)) { log('wake', 'profile of before gone'); return 'before-gone'; }
      const ok = await d.activate(note.before);
      log('wake', ok ? 'given back' : 'give back refused', note.before);
      return ok ? 'restored' : 'refused';
    }),
    idle: () => chain.then(() => undefined, () => undefined),
  };
}
