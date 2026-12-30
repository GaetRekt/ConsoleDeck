/* Waking Steam for the web remote. What this file can do alone is limited: in Steam's client the only « idle » call is
 * `ResetIdleState` (the « Away » state of the friends list,
 * kept for that), and nothing of Steam's closes its screen saver — `ForceScreensaver` starts it. So this file now only
 * says whether the screen saver shows; the backend then types Shift on its virtual keyboard (vkeyboard.py), the one input
 * that closes it, and remoteIdle.ts keeps it from starting while the remote is used.
 * Steam starts its screen saver
 * after « system_idle_screensaver_ac_sec » without a controller input, and the remote's presses did not count — they go
 * through Steam's interface, not through a controller. Every command of the remote now wakes Steam first, as a press of a
 * real controller does: when the screen saver shows, that first command closes it and does nothing else.
 *
 * Steam documents no call for this. What its own modules offer is looked for once, by name, among the exports of Steam's
 * webpack modules (and the methods of the objects they export):
 *  - an « idle » reset: `ResetIdleState` (found in a module of Steam's client), or a function named like
 *    `ResetIdleTimer`, `ResetInactivity…`, `…UserActivity`, `NoteActivity` — called with no argument;
 *  - the screen saver service (the one exporting `GetLocalScreensavers` and `ForceScreensaver`, as Decky Animations finds
 *    it): its methods named `Stop…`, `Dismiss…`, `Exit…`, `Hide…`, `Close…`, `End…Screensaver`, called with an empty
 *    message, as Steam's services are;
 *  - whether the screen saver shows: Steam's class names whose key holds « Screensaver », drawn and visible in one of
 *    Steam's windows, or a window of Steam whose name or title holds it.
 * When the screen saver shows, a mouse move is also sent to its window (Steam's screen saver goes away on any input).
 * What was found is told in the panel (Télécommande › Réglages), so that it can be checked on the console. The scan
 * (`scanExports`) runs as it is in the tests (Node). */

export type Found = { resets: string[]; dismiss: string[]; service: boolean };
type Callable = { name: string; call: () => unknown };

export const RESET = /^(ResetIdleState|ResetIdle(Timer|Time|Timeout)?|ResetInactivity(Timer|Time)?|(Note|Report|On|Signal)?UserActivity|NoteActivity|NoteUserInput)$/;
export const DISMISS = /^(Stop|Dismiss|Exit|Hide|Close|End|Cancel)Screensaver$/;

function names(o: any): string[] {
  const out = new Set<string>();
  try { for (const k of Object.keys(o)) out.add(k); } catch { /* unreadable */ }
  try {
    const proto = Object.getPrototypeOf(o);
    if (proto && proto !== Object.prototype && proto !== Function.prototype)
      for (const k of Object.getOwnPropertyNames(proto)) if (k !== 'constructor') out.add(k);
  } catch { /* no prototype */ }
  return Array.from(out);
}
const fn = (o: any, k: string) => { try { return typeof o?.[k] === 'function'; } catch { return false; } };

/** The calls found among the exports of Steam's modules (each module: an object of exports). */
export function scanExports(modules: Iterable<any>): { resets: Callable[]; dismiss: Callable[]; service: boolean } {
  const resets: Callable[] = [], dismiss: Callable[] = [];
  let service = false;
  const seen = new Set<any>();
  for (const mod of modules) {
    if (!mod || typeof mod !== 'object') continue;
    let exports: any[] = [];
    try { exports = Object.values(mod); } catch { continue; }
    for (const e of [mod, ...exports]) {
      if (!e || (typeof e !== 'object' && typeof e !== 'function') || seen.has(e)) continue;
      seen.add(e);
      if (typeof e === 'object') {
        for (const k of names(e)) {
          if (RESET.test(k) && fn(e, k) && !resets.some((r) => r.name === k)) resets.push({ name: k, call: () => e[k]() });
        }
        if (fn(e, 'GetLocalScreensavers') && fn(e, 'ForceScreensaver')) {
          service = true;
          for (const k of names(e)) if (DISMISS.test(k) && fn(e, k)) dismiss.push({ name: k, call: () => e[k]({}) });
        }
      }
    }
    // a module that exports a reset as a plain function: by its export name
    try {
      for (const [k, v] of Object.entries(mod)) if (typeof v === 'function' && RESET.test(k) && !resets.some((r) => r.name === k))
        resets.push({ name: k, call: () => (v as any)() });
    } catch { /* unreadable */ }
  }
  return { resets: resets.slice(0, 4), dismiss: dismiss.slice(0, 4), service };
}

/** `service`: Steam's service of its screen saver, found on both clients (steamInternals.screensaverService): the new client
 * closes its screen saver with `ForceScreensaver({ enabled: false })` (read in its package). */
type Deps = { modules: () => Iterable<any>; classes: () => string[]; documents: () => Document[]; popupNames: () => string[]; service?: () => any; active?: () => boolean };
let cache: ReturnType<typeof scanExports> | null = null;

/** The four directions of the D-pad (▲ ▼ ◀ ▶) as Steam numbers them in its messages of the controllers. */
export const DPAD: readonly number[] = [20, 21, 22, 23];

/** Steam's own word on its screen saver, on the new client: its service tells each change (NotifyActiveStateChanged) and the
 * state when asked (GetActiveState). The only sign for a screen saver of the player's own (config/uioverrides), drawn outside
 * Steam's windows. `active()` is false until Steam has answered once, and on a client without the service.
 * `input` (SteamClient.Input): while the screen saver shows, and only then, the D-pad ends it too. Steam closes it on its
 * buttons, LB and RB, but takes a direction and does nothing with it (its own list, read in its package): the player who
 * pressed the D-pad saw a console that no longer answered. The sticks are left aside: one that drifts would never let it show. */
export function watchSaver(service: () => any, input?: () => any): { active: () => boolean; stop: () => void } {
  let on = false, handle: any = null, over = false, presses: any = null;
  const turn = (now: boolean) => {
    on = now;
    if (on && !presses) {
      try {
        presses = input?.()?.RegisterForControllerInputMessages?.((_pad: number, button: number, down: boolean) => {
          if (!on || down !== true || !DPAD.includes(button)) return;
          try { void Promise.resolve(service()?.ForceScreensaver?.({ enabled: false })).catch(() => undefined); } catch { /* its buttons still close it */ }
        }) || null;
      } catch { presses = null; }
    } else if (!on && presses) {
      try { presses.unregister?.(); } catch { /* gone with Steam */ }
      presses = null;
    }
  };
  const read = (m: any): boolean => { try { return m?.Body?.()?.active?.() === true; } catch { return false; } };
  const listen = () => {
    if (handle || over) return;
    try {
      const svc = service();
      if (typeof svc?.RegisterForNotifyActiveStateChanged !== 'function') return;
      let told = false;
      handle = svc.RegisterForNotifyActiveStateChanged((m: any) => { told = true; if (!over) turn(read(m)); return 1; }) || null;
      if (handle && typeof svc.GetActiveState === 'function')
        void Promise.resolve(svc.GetActiveState({})).then((r: any) => { if (!told && !over) turn(read(r)); }).catch(() => undefined);
    } catch { /* asked again at the next look */ }
  };
  listen();
  return {
    active() { listen(); return on; },
    stop() { over = true; turn(false); try { handle?.unregister?.(); } catch { /* gone with Steam */ } handle = null; },
  };
}

/** Whether Steam's screen saver is on screen now. */
export function saverShown(deps: Deps): Document | null {
  try { if (deps.active?.()) return deps.documents()[0] || null; } catch { /* the windows below */ }
  try { if (deps.popupNames().some((n) => /screensaver/i.test(n))) return deps.documents().find((d) => /screensaver/i.test(d.title)) || deps.documents()[0] || null; } catch { /* below */ }
  const classes = deps.classes();
  for (const doc of deps.documents()) {
    try {
      if (/screensaver/i.test(doc.title)) return doc;
      for (const c of classes) {
        const el = doc.querySelector(`.${c}`) as HTMLElement | null;
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 200 && r.height > 200) return doc;
      }
    } catch { /* closed window */ }
  }
  return null;
}

/** Wakes Steam: resets its idle state; when the screen saver shows, closes it. True when it showed (the command that woke
 * it is then not to be done). */
export function wakeSteam(deps: Deps): boolean {
  if (!cache) { try { cache = scanExports(deps.modules()); } catch { cache = { resets: [], dismiss: [], service: false }; } }
  for (const r of cache.resets) { try { r.call(); } catch { /* not this one */ } }
  const doc = saverShown(deps);
  if (!doc) return false;
  for (const d of cache.dismiss) { try { d.call(); } catch { /* not this one */ } }
  try { const svc = deps.service?.(); if (typeof svc?.ForceScreensaver === 'function') void Promise.resolve(svc.ForceScreensaver({ enabled: false })).catch(() => undefined); } catch { /* the key below */ }
  try {
    const view: any = doc.defaultView;
    for (const type of ['pointermove', 'mousemove']) {
      const Ev = type === 'pointermove' ? (view?.PointerEvent || view?.MouseEvent) : view?.MouseEvent;
      if (Ev) (doc.body || doc.documentElement).dispatchEvent(new Ev(type, { bubbles: true, clientX: 1, clientY: 1 }));
    }
  } catch { /* the calls above were the way */ }
  return true;
}

/** What was found, for the panel. */
export function wakeFound(deps: Deps): Found {
  if (!cache) { try { cache = scanExports(deps.modules()); } catch { cache = { resets: [], dismiss: [], service: false }; } }
  let service = cache.service;
  try { service = service || !!deps.service?.(); } catch { /* as scanned */ }
  return { resets: cache.resets.map((r) => r.name), dismiss: cache.dismiss.map((d) => d.name), service };
}
