// ONE notification per cycle of the system's updates (planned or available, installing,
// then installed or failed), whether the console installs by itself at rest or not. Every step still goes to the history,
// where a cycle keeps one line (notices.py one_per_cycle); only the toast is decided here.
//  - « Installer au repos » on: nothing waits for the person — « prévues » and « en cours » go to the history alone, the end
//    is the cycle's one toast;
//  - « Installer au repos » off: « N mises à jour disponibles » is the cycle's one toast (the person has something to do);
//    the same cycle's later lines (the daily reminder while they wait, « en cours » once the person started it, « terminée »)
//    go to the history alone. The backend says « disponibles » again once a day while they wait (updates.pending_due): that
//    was one more toast a day.
//  - a failure is always said: something did not go through.
// What was told survives a reload of the plugin (`store`: the browser's storage, a memory when it is not there).
export const CYCLE_KEY = 'consoledeck.updateCycleTold';
export type CycleStep = 'pending' | 'installing' | 'installed' | 'failed';
export interface CycleStore { get(): boolean; set(v: boolean): void }

/** 'toast' (a notification now, and the history) or 'history' (the history alone) for a step of the cycle. */
export function cycleNotice(step: CycleStep, autoInstall: boolean, store: CycleStore): 'toast' | 'history' {
  const told = store.get();
  if (step === 'installed' || step === 'failed') {
    store.set(false);                                   // the cycle ends: the next line starts another one
    return step === 'failed' || !told ? 'toast' : 'history';
  }
  if (autoInstall || told) return 'history';
  store.set(true);
  return 'toast';
}

/** The cycle's memory in the browser's storage (a reload keeps it), in memory when the storage is not there. */
export function cycleStore(storage: () => Storage | null): CycleStore {
  let memory = false;
  return {
    get() { try { const s = storage(); if (s) return s.getItem(CYCLE_KEY) === '1'; } catch { /* no storage */ } return memory; },
    set(v: boolean) { memory = v; try { const s = storage(); if (s) { if (v) s.setItem(CYCLE_KEY, '1'); else s.removeItem(CYCLE_KEY); } } catch { /* memory only */ } },
  };
}
