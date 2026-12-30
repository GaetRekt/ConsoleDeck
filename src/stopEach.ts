/* The interface's unload: every step runs, whatever the ones before gave. Steam may have changed under one of them; left
 * there, the routes, the timers and the queue the other plugins send their notifications to would outlive ConsoleDeck. */
export function stopEach(steps: (() => unknown)[], failed: (error: unknown) => void = (e) => console.warn('[ConsoleDeck] unload:', e)): void {
  for (const step of steps) { try { step(); } catch (e) { try { failed(e); } catch { /* the next one all the same */ } } }
}
