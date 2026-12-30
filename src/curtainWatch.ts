/*When the launch curtain opens and when it goes. Steam tells, and this file decides (src/curtain.tsx feeds it):
 *  - SteamClient.Apps.RegisterForGameActionStart: Play was pressed (action « LaunchApp »): the curtain opens, unless the
 *    setting is off, the game is in the list of games without a curtain, or a game already runs (never over a game);
 *  - SteamClient.System.UI.RegisterForFocusChangeEvents: the window in front (gamescope's focus: app id, window id,
 *    executable). A window of the game that stays in front `stableMs` (1 s) closes it: the game is there. A window that
 *    is not the game's (a launcher, Proton's or the anti-cheat's helpers, another app) that stays in front `foreignMs`
 *    (5 s) closes it too: it may wait for a click. Steam's own interface in front waits;
 *  - RegisterForGameActionTaskChange / UserRequest / ShowError: the launch failed: it goes at once; Steam may ask the
 *    player something (EULA, launch options, cloud conflict…): it goes unless the launch goes on within 1.2 s (Steam
 *    passes through such stages without a dialog) — never left over something that asks for an action;
 *  - the game stopped, B on a controller (the backend reads it: a launcher may hold the controller), or `maxMs` (20 s).
 * The curtain stays at least `minMs` (1.5 s) when it goes by itself (the game or another window in front): a game that
 * comes in 3 s does not make it blink (seen with DDNet on a BC-250); B, a question of Steam, a failure or the game
 * stopping close it at once. Without focus events (an older Steam), the task « Completed » counts as the game's window.
 * Everything is handed in:
 * Node runs this file as it is in the tests. */
export const STEAM_UI = 769;               // gamescope's app id of Steam's own interface
export const STABLE_MS = 1000;
export const MIN_MS = 1500;
export const FOREIGN_MS = 5000;
export const COMPLETED_MS = 1500;
// A sign that Steam may wait for the player closes the curtain only if the launch does not go on within this time: a launch by
// RunGame can tell such a sign within its first second although no dialog is shown. A real question stops the launch; a stage Steam only passes through does not.
export const REQUEST_MS = 1200;

export type Focus = { appid?: number; windowid?: number; strExeName?: string } | null | undefined;
export type Why = 'window' | 'button' | 'timeout' | 'foreign' | 'request' | 'error' | 'stopped' | 'replaced' | 'off';

/** An app id as Steam gives it: a number, a string, or a 64-bit game id of a non-Steam game (its app id is the high half). */
export function appIdOf(v: any): number {
  const s = String(v ?? '').trim();
  if (!/^\d{1,20}$/.test(s)) return 0;
  if (s.length > 10) { try { return Number(BigInt(s) >> BigInt(32)); } catch { return 0; } }
  const n = Number(s);
  return n > 0 && n <= 0xFFFFFFFF ? n : 0;
}

export const isLaunch = (action: any) => /launch/i.test(String(action || ''));

// Windows that are not the game itself, by their executable: launchers, installers of redistributables, crash reporters,
// anti-cheat services, Proton's and Wine's own windows.
export const HELPER_EXE = /launcher|bootstrap|setup|install|redist|dxsetup|directx|dotnet|unins|crash|report|easyanticheat|eac_|battleye|beservice|start_protected|explorer\.exe|^steam\.exe$|steamerrorreporter|winedevice|services\.exe|rundll32|conhost|^cmd\.exe$|upc\.exe|ubisoft|uplay|eadesktop|eabackground|origin\.exe|rockstar|socialclub|battle\.net|epicgames|paradox|iscriptevaluator|xalia|pressure-vessel|proton/i;

export function kindOf(f: Focus, appid: number): 'steam' | 'game' | 'other' {
  const id = Number(f?.appid || 0), exe = String(f?.strExeName || '');
  if (!id || id === STEAM_UI || /^steamwebhelper|^steam$/i.test(exe)) return 'steam';
  return id === appid && !HELPER_EXE.test(exe) ? 'game' : 'other';
}

/** A task of the launch that waits for the player (Steam then shows a dialog: the curtain must not cover it). */
export const needsPlayer = (task: any) => /^Show|Eula|Prompt|Conflict|Dialog|Warning|UserRequest|Password|CDKey|Choose|Select/i.test(String(task || ''));
export const failed = (task: any) => /^(Failed|Cancel+ed|Error)/i.test(String(task || ''));

/** What a sign of a launch does, and why not (said in Steam's console: « [ConsoleDeck] curtain »). Two signs come:
 * `action` (Play pressed: Steam's game action, the earliest) and `start` (Steam says the app's process started — the
 * same launch when the first was missed, as RunGame from another page may be). `lastAt`: when this app last had a
 * curtain in this launch (launchBook forgets it when the game ends); `currentApp`: the app whose curtain shows. A game already launched is never covered: at `action`, the app is
 * in Steam's list of running apps (Play is « Resume » then); another game running is never covered either. */
export const DEDUPE_MS = 60000;
export type LaunchSign = { settings: any; appid: number; source: 'action' | 'start'; running: number[] | null; currentApp: number; lastAt: number; now: number };
export function launchDecision(o: LaunchSign): 'open' | 'no-app' | 'off' | 'skipped' | 'shown' | 'seen' | 'running' | 'other-game' {
  if (!o.appid) return 'no-app';
  if (o.settings?.curtain_enabled !== true) return 'off';
  if (Array.isArray(o.settings.curtain_skip) && o.settings.curtain_skip.map(Number).includes(o.appid)) return 'skipped';
  if (o.currentApp === o.appid) return 'shown';
  if (o.source === 'start' && o.now - o.lastAt < DEDUPE_MS) return 'seen';
  if (o.source === 'action' && o.running?.includes(o.appid)) return 'running';
  if (o.running?.some((id) => id !== o.appid)) return 'other-game';
  return 'open';
}

/** The launches under way, app by app: the two signs of one launch (its game action, then its process starting) give
 * one curtain, and the game's end forgets it — a game started again after it closed (a crash, a restart) gets its own
 * (a fixed 60 s window would give none to a game started again 20 s after its end). */
export function launchBook() {
  const lastAt = new Map<number, number>();
  return {
    decide(o: Omit<LaunchSign, 'lastAt'>) {
      const why = launchDecision({ ...o, lastAt: lastAt.get(o.appid) || 0 });
      if (why === 'open') lastAt.set(o.appid, o.now);
      return why;
    },
    stopped(appid: number) { lastAt.delete(Number(appid)); },
  };
}

export type WatchDeps = {
  appid: number; maxMs: number; stableMs?: number; foreignMs?: number; minMs?: number; now?: () => number;
  later: (ms: number, fn: () => void) => any; cancel: (t: any) => void; close: (why: Why, detail: string) => void;
};
export type Watch = {
  focus: (f: Focus) => void; task: (...names: any[]) => void; request: (detail?: string) => void; error: (detail?: string) => void;
  stopped: (appid: number) => void; button: (detail?: string) => void; close: (why: Why, detail?: string) => void; closed: () => boolean;
};

export function watchCurtain(d: WatchDeps): Watch {
  const stableMs = d.stableMs ?? STABLE_MS, foreignMs = d.foreignMs ?? FOREIGN_MS, minMs = d.minMs ?? MIN_MS;
  const now = d.now ?? (() => Date.now()), opened = now();
  let done = false, focusSeen = false;
  let stable: any = null, foreign: any = null, held: any = null, asked: any = null, stableWin = -1, foreignWin = -1;
  const drop = (t: any) => { if (t !== null) d.cancel(t); return null; };
  const max = d.later(d.maxMs, () => close('timeout'));
  function close(why: Why, detail = '') {
    if (done) return;
    const left = opened + minMs - now();
    if ((why === 'window' || why === 'foreign') && left > 0) {     // shown long enough not to blink
      if (held === null) held = d.later(left, () => { held = null; close(why, detail); });
      return;
    }
    done = true;
    d.cancel(max); stable = drop(stable); foreign = drop(foreign); held = drop(held); asked = drop(asked);
    d.close(why, detail);
  }
  // Steam may wait for the player: the curtain goes unless the launch goes on (another stage, a window) within REQUEST_MS.
  const ask = (detail: string) => { if (!done && asked === null) asked = d.later(REQUEST_MS, () => { asked = null; close('request', detail); }); };
  const goesOn = () => { asked = drop(asked); };
  return {
    focus(f) {
      if (done) return;
      focusSeen = true;
      const kind = kindOf(f, d.appid), win = Number(f?.windowid || 0);
      if (kind === 'steam') { stable = drop(stable); foreign = drop(foreign); stableWin = foreignWin = -1; return; }
      goesOn();                                                   // a window of its own: the launch went on
      if (kind === 'game') {
        foreign = drop(foreign); foreignWin = -1;
        if (stable === null || stableWin !== win) { stable = drop(stable); stableWin = win; stable = d.later(stableMs, () => close('window')); }
        return;
      }
      stable = drop(stable); stableWin = -1;
      if (foreign === null || foreignWin !== win) { foreign = drop(foreign); foreignWin = win; foreign = d.later(foreignMs, () => close('foreign')); }
    },
    task(...names) {
      if (done) return;
      const said = names.map((n) => String(n ?? '')).filter(Boolean), detail = `task:${said.join('/')}`;
      if (said.some(failed)) { close('error', detail); return; }
      const passed = said.some((n) => /^Completed$/i.test(n));
      if (said.some(needsPlayer) && !passed) { ask(detail); return; }   // « ShowEula / Completed »: a stage passed through
      goesOn();
      if (passed && !said.some(needsPlayer) && !focusSeen && stable === null) stable = d.later(COMPLETED_MS, () => close('window', 'task:Completed'));
    },
    request(detail = '') { ask(`user:${detail}`); },
    error(detail = '') { close('error', `error:${detail}`); },
    stopped(appid) { if (appid === d.appid) close('stopped'); },
    button(detail = 'controller') { close('button', detail); },
    close,
    closed: () => done,
  };
}
