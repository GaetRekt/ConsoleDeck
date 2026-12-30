/*One slider for the volume of the console's sounds — « Volume des sons de l’interface » of
 * the page Son, ConsoleDeck's setting `console_volume` (percent, 100 by default) — whoever plays them:
 *  - Audio Loader, when it runs: its own volume is set (its gain sits on Steam's playback of interface sounds, so it covers
 *    the menus, the toasts and the charter's level sounds);
 *  - without Audio Loader (before it starts, after the switch of Steam, or never installed): ConsoleDeck puts the same kind
 *    of gain on Steam's playback itself (its GetActiveDestination gives a gain node joined to Steam's destination), only
 *    while Audio Loader is not loaded — never two gains at once;
 *  - a GameDeck achievement's sound (soundOf in achievements.ts) goes through Steam's playback too, under the same gain.
 * Before the slider is moved, the page shows Audio Loader's volume when it runs. Nothing runs by itself: the wrapper reads
 * the setting at each sound. Everything is handed in: Node runs this file in the tests. */

/** The volume as a gain (0 to 1) from the setting (percent). */
export const gainOf = (percent: unknown): number => {
  const n = Number(percent);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : 1;
};

export type UiGainDeps = {
  /** Steam's playback of its interface sounds (uiAudio().m_AudioPlaybackManager), or null. */
  manager: () => any;
  /** The volume now (0 to 1). */
  volume: () => number;
  /** Whether Audio Loader is loaded (its own gain is then the one). */
  audioLoader: () => boolean;
  /** A gain node on `context`, joined to `destination` (Web Audio; a stand-in in the tests). */
  gain?: (context: any, value: number, destination: any) => any;
};

const webGain = (context: any, value: number, destination: any) => {
  const g = new (globalThis as any).GainNode(context, { gain: value });
  g.connect(destination);
  return g;
};

/** ConsoleDeck's gain on Steam's playback while Audio Loader is not loaded; what it gives back takes it away. */
export function startUiGain(deps: UiGainDeps): () => void {
  let m: any = null;
  try { m = deps.manager(); } catch { m = null; }
  const proto = m ? Object.getPrototypeOf(m) : null;
  if (!proto || typeof proto.GetActiveDestination !== 'function') return () => undefined;
  const before = proto.GetActiveDestination;
  let on = true;
  const make = deps.gain || webGain;
  const mine = function (this: any, ...args: any[]) {
    const ret = before.apply(this, args);
    let v = 1;
    try { if (!on || deps.audioLoader()) return ret; v = deps.volume(); } catch { return ret; }
    if (!(v < 0.999)) return ret;
    const self = this;
    return Promise.resolve(ret).then((dest: any) => {
      try { return make(self?.context ?? self?.m_Context ?? dest?.context, v, dest); } catch { return dest; }
    });
  };
  try { (mine as any).toString = () => String(before); } catch { /* cosmetic */ }
  proto.GetActiveDestination = mine;
  return () => {
    on = false;
    if (proto.GetActiveDestination === mine) proto.GetActiveDestination = before;   // else left passing through
  };
}
