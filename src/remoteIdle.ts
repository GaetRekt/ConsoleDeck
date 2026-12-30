// Steam's screen saver kept from starting while the web remote is being used. The remote's presses go through Steam's interface, which Steam's idle delay does not count: after
// « Démarrer l'écran de veille après » (5 min) the screen saver came over what the phone was driving. Steam's two delays
// (AC and battery) are set to 0 — « Désactivé » — through Steam's own writer of its settings (one key, one value,
// serialized then `SteamClient.Settings.SetSetting`).
// the console's one lease of those delays (steamIdleLease.ts) — ConsoleDeck installs it at
// load for itself and for MediaDeck; the remote is one holder, 'remote', renewed by each command and gone 3 minutes after
// the last one, when the remote is turned off, or when the plugin unloads. The delays come back only when the last holder
// leaves (a film of MediaDeck keeps them off after the remote is put down).
import { clientSettingWriter, clientSettings } from './ui/steamInternals';
import { DELAYS, LEASE_SYMBOL, installLease, type Saved, type SteamIdleLease } from './steamIdleLease';

export { DELAYS, giveBack, plan } from './steamIdleLease';
export const RELEASE_AFTER_MS = 3 * 60 * 1000;
export const REMOTE = 'remote';

// Steam's writer of its settings and the settings themselves, on both clients (steamInternals: the export on the old one, the
// module's scope under Decky 4; settingsStore.m_ClientSettings, a global of both).
function write(key: string, value: number): boolean {
  const writer = clientSettingWriter();
  if (!writer) return false;
  try { writer(key, value); return true; } catch { return false; }
}

function current(): Saved | null {
  try {
    const s = clientSettings();
    if (!s) return null;
    const out: Saved = {};
    for (const k of DELAYS) if (typeof s[k] === 'number') out[k] = s[k];
    return out;
  } catch { return null; }
}

let lease: SteamIdleLease | null = null;
/** The console's lease: the one this load installed, installed on first use. */
function theLease(): SteamIdleLease {
  if (lease && (globalThis as any)[LEASE_SYMBOL] === lease) return lease;
  lease = installLease({ current, write, storage: () => { try { return localStorage; } catch { return null; } } });
  return lease;
}

/** At load: the lease installed for the whole console (MediaDeck finds it), the former keys merged. */
export function startSteamIdleLease(): SteamIdleLease { lease = null; return theLease(); }

/** A command of the remote: the delays held until `after` ms after the last one. Returns whether they are held. */
export function noteRemoteUse(after = RELEASE_AFTER_MS): boolean {
  return theLease().hold(REMOTE, after);
}

/** The remote put down (turned off, the plugin unloading): its holding ends; the delays come back if nobody else holds them. */
export function releaseSteamIdle(): void {
  theLease().release(REMOTE);
}

/** The hub « Paramètres »: the screen saver's delay as the player chose it, and the way to change it
 * without breaking a holding (steamIdleLease.setPlayer). */
export function idleLease(): SteamIdleLease { return theLease(); }
