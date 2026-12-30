// the mute kept while the volume moves.
// The mute WANTED is taken once, at the start of the gesture (or the person's own « Sourdine »), never from a reading made in
// the middle of a gesture: with the D-pad held, a reading taken between two writes may be out of date.
// Steam's SetDeviceVolume takes the output's mute
// off, and putting it back after each write left the sound on for 20 to 154 ms per step. While the mute is wanted, the
// volume is now written by the sound server itself (wpctl set-volume on the default node, which keeps the mute): Steam is
// never asked, so the mute is never lifted. Without the mute, Steam's own write as before (its slider and its OSD follow).
// The sound server's writes go one at a time, the newest value waiting while one is under way (never two in flight that
// could land in the wrong order). Should a reading say « not muted » while it is wanted (another program), it is put back.
export const GESTURE_GAP_MS = 600;
/** A reading older than this no longer holds a gesture open (a backend that does not answer). */
export const STUCK_MS = 10_000;

export type MuteReading = { ok: boolean; muted?: boolean | null; volume?: number | null } | null | undefined;

export interface VolumeMuteIO {
  /** Steam's write of the output's volume (0..100); false when Steam refused it. Used only when the mute is not wanted. */
  steamWrite: (v: number) => boolean;
  /** The sound server's write of the volume (0..100: audio_set(v, null), wpctl set-volume, the mute kept); its answer is the
   * server's state after it. */
  serverWrite: (v: number) => Promise<MuteReading>;
  /** The sound server's mute put on or off (audio_set(null, m)); its answer is the server's state after it. */
  muteSet: (m: boolean) => Promise<MuteReading>;
  /** A reading for the row to show. */
  shown: (r: MuteReading) => void;
  /** A write that did not go through (the row says so). */
  failed: () => void;
  now?: () => number;
}

/** `muteNow`: the mute as the row knows it (the last reading shown); read only at the start of a gesture. */
export function volumeMuteKeeper(io: VolumeMuteIO, muteNow: () => boolean | null) {
  const now = io.now || (() => Date.now());
  let wanted: boolean | null = null, last = -Infinity, busy = 0;
  let waiting: number | null = null, flying = false;
  const settle = <T>(p: Promise<T>) => { busy++; return p.finally(() => { busy--; }); };
  /** A state answered by the server: shown; the mute put back when it is wanted and the server says it is not. */
  const answer = (r: MuteReading): Promise<void> | void => {
    if (!r?.ok) { io.failed(); return; }
    io.shown(r);
    if (wanted === true && r.muted === false) {
      return settle(io.muteSet(true)).then((x) => { if (x?.ok) io.shown(x); else io.failed(); }, () => io.failed());
    }
  };
  /** The sound server's writes, one at a time; the newest value asked while one is under way goes after it. */
  const pump = () => {
    if (flying || waiting === null) return;
    const v = waiting;
    waiting = null; flying = true;
    void settle(Promise.resolve().then(() => io.serverWrite(v)))
      .then(answer, () => io.failed())
      .finally(() => { flying = false; pump(); });
  };
  return {
    /** One step of the slider (coalesced): by the sound server while the mute is wanted, else by Steam. */
    write(v: number): boolean {
      const t = now();
      const idle = t - last > GESTURE_GAP_MS && (busy === 0 || t - last > STUCK_MS);
      if (wanted === null || idle) wanted = muteNow() === true;      // the gesture starts: the mute wanted, once
      last = t;
      if (wanted) { waiting = v; pump(); return true; }
      if (!io.steamWrite(v)) { io.failed(); return false; }
      return true;
    },
    /** The person's own « Sourdine »: the mute wanted from now on, and written; the state the server answers is shown. */
    choose(m: boolean): Promise<void> {
      wanted = m; last = now();
      return settle(io.muteSet(m)).then((r) => { if (r?.ok) io.shown(r); else io.failed(); }, () => io.failed());
    },
    wanted: () => wanted,
  };
}
