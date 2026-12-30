/* « Mode de ce jeu »: the panel's section and Decky's side of gameModeWatch.ts (the decisions are there).
 * BC-250 Performance is called as Decky calls any plugin's backend for its own frontend: the loader's route
 * `loader/call_plugin_method` (plugin name, method, arguments), the one behind @decky/api's `callable` — read in Decky
 * Loader 3 on a BC-250; @decky/api offers no call to another plugin. Only `list_profiles` (read) and
 * `set_active_profile` (the call of its own profile menu) are used. Without that plugin loaded, or when it does not answer
 * within 8 s, nothing happens and the section is not shown.
 * The section shows in the panel while a game runs, or over a game's page (the quick access menu opened from it). */
import { useEffect, useState } from 'react';
import { DropdownItem, PanelSection, PanelSectionRow } from '@decky/ui';
import { mainWindow, steamUIStore } from './ui/steamInternals';
import { callable, useQuickAccessVisible } from '@decky/api';
import { colon, tr } from './i18n';
import { runningIds } from './game';
import { CxStatusRow } from './ui/console';
import { appIdOf, cleanNote, cleanRestNote, cleanProfiles, gameModes, modeOf, modePatch, nameOf, type Note, type Profiles } from './gameModeWatch';

export const BC250 = 'BC-250 Performance';     // its name in Decky (its plugin.json), as gamemode.py says it
const CALL_MS = 8000;
const SETTLE_MS = 4000;                          // at load: Steam's list of running apps is read after this

const noteGet = callable<[], any>('game_mode_note');
const notePut = callable<[any], any>('game_mode_note_put');
const noteClear = callable<[], any>('game_mode_note_clear');

const log = (...a: any[]) => { try { console.log('[ConsoleDeck] game mode', ...a); } catch { /* no console */ } };
const within = <T,>(p: Promise<T>, ms = CALL_MS) => new Promise<T>((ok, ko) => {
  const t = setTimeout(() => ko(new Error('no answer')), ms);
  p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); ko(e); });
});

/** Whether BC-250 Performance is loaded in Decky. */
export function bc250Loaded(): boolean {
  try { return !!(window as any).DeckyPluginLoader?.hasPlugin?.(BC250); } catch { return false; }
}
async function callBc250(method: string, ...args: any[]): Promise<any> {
  const backend = (window as any).DeckyBackend;
  if (!bc250Loaded() || typeof backend?.call !== 'function') throw new Error('BC-250 Performance is not loaded');
  return within(backend.call('loader/call_plugin_method', BC250, method, ...args));
}
export async function bc250Profiles(): Promise<Profiles | null> {
  try { return cleanProfiles(await callBc250('list_profiles')); } catch (e) { log('list', String((e as any)?.message || e)); return null; }
}
/**Why the last switch failed, in a few words (BC-250 Performance's own when it gives one). */
let lastError = '';
async function activate(id: string): Promise<boolean> {
  try {
    const r = await callBc250('set_active_profile', id);
    if (r?.ok === true) { lastError = ''; return true; }
    lastError = String(r?.error || r?.message || '').slice(0, 160);
    log('set refused', id, lastError);
    return false;
  } catch (e) { lastError = String((e as any)?.message || e).slice(0, 160); log('set', lastError); return false; }
}

/** A refused switch: the last one (shown in the panel), and who to tell (index.tsx: the console's notifications). */
export type ModeFailure = { step: 'start' | 'end'; appid: number; profile: string; error: string; at: number };
let failure: ModeFailure | null = null;
let tellFailure: (f: ModeFailure) => void = () => undefined;
export const onModeFailure = (cb: (f: ModeFailure) => void) => { tellFailure = cb; return () => { tellFailure = () => undefined; }; };
/** The words of a refused switch: [title, body]. */
export function modeFailureWords(f: Pick<ModeFailure, 'step' | 'profile' | 'error'>, profile: string, game: string): [string, string] {
  const what = f.step === 'start'
    ? tr(`Le mode « ${profile} » n’a pas été pris${game ? ` pour ${game}` : ''}.`, `The mode “${profile}” was not applied${game ? ` for ${game}` : ''}.`)
    : tr(`Le mode d’avant (« ${profile} ») n’a pas été rendu.`, `The previous mode (“${profile}”) was not restored.`);
  return [tr('Mode de ce jeu', 'This game’s mode'), `${what} ${tr('BC-250 Performance l’a refusé', 'BC-250 Performance refused it')}${f.error ? ` (${f.error})` : ''}.`];
}
async function readNote(): Promise<Note | null> { const r = await noteGet(); return cleanNote(r?.note); }

let settingsNow: () => any = () => ({});
// the profile of before a rest, kept in the frontend's storage (a reload during a rest still gives it back)
const REST_KEY = 'consoledeck-rest-profile';
const restNote = {
  read: () => { try { return cleanRestNote(JSON.parse(localStorage.getItem(REST_KEY) || 'null')); } catch { return null; } },
  write: (n: any) => { try { if (n) localStorage.setItem(REST_KEY, JSON.stringify(n)); else localStorage.removeItem(REST_KEY); } catch { /* kept in mind only */ } },
};
const engine = gameModes({
  settings: () => settingsNow(),
  list: bc250Profiles,
  activate,
  readNote,
  putNote: async (n) => (await notePut(n).catch(() => null))?.ok === true,
  clearNote: async () => { await noteClear().catch(() => undefined); },
  running: runningIds,
  log,
  failed: (f) => { failure = { ...f, error: lastError, at: Date.now() }; try { tellFailure(failure); } catch { /* the panel shows it */ } },
  restNote,
});

/**The rest and BC-250 Performance's « Repos » — taken a few seconds after the rest begins (its game is
 * frozen by then: rest.py's settle), given back at the wake; only while « Consommation réduite » is on. */
const REST_PROFILE_DELAY_MS = 5000;
let restTimer: any = null;
export function restChanged(on: boolean) {
  clearTimeout(restTimer);
  restTimer = null;
  if (on) {
    if (settingsNow()?.rest_low_power === false) return;
    restTimer = setTimeout(() => { restTimer = null; void engine.rested(); }, REST_PROFILE_DELAY_MS);
  } else void engine.woke();
}
/** The mode of `appid` was just saved: at once when that game runs. */
export const modeChosen = (appid: number) => engine.chosen(appid);

/** Once, when the plugin loads: Steam's starts and stops of apps; then, after a moment, a note left behind is settled. */
export function startGameModes(settings: () => any, client: any = (globalThis as any).SteamClient, resting: () => boolean = () => false): () => void {
  settingsNow = settings;
  let handle: any = null;
  try {
    handle = client?.GameSessions?.RegisterForAppLifetimeNotifications?.((n: any) => {
      const appid = Number(n?.unAppID);
      if (!(appid > 0)) return;
      if (n?.bRunning) void engine.started(appid); else void engine.stopped(appid);
    }) || null;
  } catch { handle = null; }
  // a rest's profile left behind by a reload while resting: given back once the console is awake
  const timer = setTimeout(() => { void engine.settle(); if (!resting()) void engine.woke(); }, SETTLE_MS);
  return () => { clearTimeout(timer); clearTimeout(restTimer); try { handle?.unregister?.(); } catch { /* gone */ } };
}

// ---- the panel's section ----------------------------------------------------------------------------------------------
declare const appStore: any;
/** The game the panel speaks of: the one running, else the one whose page is shown under the quick access menu. */
export function currentGame(): number {
  const running = runningIds();
  if (running?.length) {
    const main = Number(steamUIStore()?.MainRunningApp?.appid || 0);
    return running.includes(main) ? main : running[0];
  }
  try {
    const path = String(mainWindow()?.m_history?.location?.pathname || '');
    const m = /^\/library\/app\/(\d+)/.exec(path);
    return m ? appIdOf(m[1]) : 0;
  } catch { return 0; }
}
export const gameName = (appid: number) => { try { return String(appStore?.GetAppOverviewByAppID?.(appid)?.display_name || ''); } catch { return ''; } };

type Seen = { appid: number; list: Profiles; note: Note | null; running: boolean };

export function GameModeSection({ set, change }: { set: any; change: (patch: any) => Promise<void> }) {
  const visible = useQuickAccessVisible();
  const [seen, setSeen] = useState<Seen | null>(null);
  const [busy, setBusy] = useState(false);
  const read = async (alive: () => boolean = () => true) => {
    const appid = currentGame();
    if (!appid) { if (alive()) setSeen(null); return; }
    const list = await bc250Profiles();
    const note = list ? await readNote().catch(() => null) : null;
    if (alive()) setSeen(list ? { appid, list, note, running: (runningIds() || []).includes(appid) } : null);
  };
  useEffect(() => {
    if (!visible) return;
    let on = true;
    void read(() => on);
    return () => { on = false; };
  }, [visible]);
  if (!seen) return null;
  const { appid, list, note, running } = seen;
  const mode = modeOf(set, appid), missing = !!mode && !list.profiles.some((p) => p.id === mode);
  const options = [{ data: '', label: tr('Aucun', 'None') },
    ...list.profiles.map((p) => ({ data: p.id, label: p.name })),
    ...(missing ? [{ data: mode, label: tr('Mode supprimé', 'Deleted mode') }] : [])];
  const active = nameOf(list, list.active) || tr('aucun', 'none');
  const mine = note && note.appid === appid ? note : null;
  const back = mine ? nameOf(list, mine.before) : '';
  const pick = async (id: string) => {
    if (busy || id === mode) return;
    setBusy(true);
    try {
      await change(modePatch(set, appid, id));
      await modeChosen(appid);
    } finally { setBusy(false); void read(); }
  };
  const name = gameName(appid);
  return <PanelSection title={tr('Mode de ce jeu', 'This game’s mode')}>
    {/* never disabled while saving: a disabled control loses the focus to the menu's tabs (seen on a BC-250) */}
    <PanelSectionRow><DropdownItem label={name || tr('Ce jeu', 'This game')}
      description={tr('Profil de BC-250 Performance pris au lancement. «\u00a0Aucun\u00a0»\u00a0: rien ne change.',
        'BC-250 Performance profile applied at launch. “None”: nothing changes.')}
      rgOptions={options} selectedOption={mode} onChange={(o: any) => { void pick(String(o?.data ?? '')); }} /></PanelSectionRow>
    <CxStatusRow tone={running && mode && list.active === mode ? 'ok' : 'info'} label={`${tr('Mode actif', 'Active mode')}${colon}${active}`}
      description={back ? tr(`${back} revient quand le jeu se ferme.`, `${back} comes back when the game closes.`)
        : mode && !running && !missing ? tr('Ce mode sera pris au prochain lancement.', 'This mode is taken at the next launch.') : undefined} />
    {failure && failure.appid === appid && <CxStatusRow tone="error" label={tr('Le dernier changement de mode a échoué.', 'The last change of mode failed.')}
      description={modeFailureWords(failure, nameOf(list, failure.profile) || failure.profile, '')[1]} />}
    {missing && <CxStatusRow tone="warn" label={tr('Le mode choisi n’existe plus.', 'The chosen mode no longer exists.')}
      description={tr('Il a été supprimé dans BC-250 Performance : rien ne change au lancement. En choisir un autre.', 'It was deleted in BC-250 Performance: nothing changes at launch. Choose another one.')} />}
  </PanelSection>;
}
