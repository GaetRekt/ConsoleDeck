/* steamSettings — ConsoleDeck's own way to Steam's stores of the console's settings, for the hub « Paramètres »
 * Not a shared module: it is built on what ui/steamInternals.ts already gives on
 * both of Steam's clients (Steam's globals first, then `findAnywhere`), and on the calls Steam's own pages make, read in the
 * client's sources:
 *
 *  - sound: `SteamClient.System.Audio.GetDevices()`, `SetDeviceVolume(id, 1 = all outputs, 0..1)`,
 *    `SetDefaultDeviceOverride(id, 1 = output)`, `ClearDefaultDeviceOverride(1)`, `RegisterForDeviceVolumeChanged((id,
 *    channel, volume))`; mono downmix through Steam's audio store (`SetMonoDownmixEnabled`, not a client setting);
 *  - display: `window.SystemDisplayManagerStore` (`GetState()` decoded by Steam, `SetMode(display, mode, rgb_range)`,
 *    `ClearModeOverride(display)`), `settingsStore.settings` (underscan), `window.SystemStoragStore` (night mode);
 *  - controllers: `window.ControllerStore.GetControllers()` (`ucBatteryLevel`, `bBluetooth`, `bWireless`…),
 *    `SteamClient.Input.IdentifyController(index)`;
 *  - network: `window.SystemNetworkStore`; updates: `window.UpdateStore.m_updater`; the system: `GetSystemInfo()`.
 *
 * Every function gives null (or false) when Steam lacks the piece: the hub then hides the line and keeps its link to
 * Steam's own page. Nothing here throws, nothing runs by itself. No import of React: Node runs this file in the tests. */
import { clientSettings, findAnywhere, type Env } from './ui/steamInternals';

const G: any = globalThis as any;
const winOf = (env?: Env): any => { try { return env?.win !== undefined ? env.win : (typeof G.window !== 'undefined' ? G.window : G); } catch { return G; } };
const steam = (env?: Env): any => { try { return winOf(env)?.SteamClient ?? G.SteamClient; } catch { return undefined; } };
const fn = (o: any, k: string) => { try { return typeof o?.[k] === 'function'; } catch { return false; } };
const num = (v: any): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

/** Steam's enum of an audio direction (Af) and of a device's channel (jf), read in its sources. */
export const AUDIO_OUTPUT = 1;
export const AUDIO_ALL_OUTPUT = 1;

// ---- sound ---------------------------------------------------------------------------------------------------------------

/** `desc`: the description of its configuration (« Digital Stereo (HDMI) Output »); `usb`: on the USB bus (Steam's eBus 2). */
export type AudioDevice = { id: number; name: string; desc: string; volume: number | null; hdmi: boolean; usb: boolean; cec: boolean };
export type AudioState = { active: number | null; override: number | null; outputs: AudioDevice[] };

/** Steam's id of « no device » (4294967295) and anything not a device read as null. */
const deviceId = (v: any): number | null => { const n = num(v); return n === null || n < 0 || n >= 4294967295 ? null : n; };

/** The outputs Steam knows, the one in use and the one chosen by hand (null: « Automatique »). */
export async function audioState(env?: Env): Promise<AudioState | null> {
  const a = steam(env)?.System?.Audio;
  if (!fn(a, 'GetDevices')) return null;
  try {
    const r = await a.GetDevices();
    if (!r || !Array.isArray(r.vecDevices)) return null;
    const outputs: AudioDevice[] = r.vecDevices.filter((d: any) => d && d.bHasOutput && !d.bIsController && deviceId(d.id) !== null
      && !/^(filter-chain|virtual)/i.test(String(d.sName || ''))).map((d: any) => ({
      id: Number(d.id), name: String(d.sName || ''), desc: String(d?.currentConfig?.sDescription || ''), volume: num(d.flOutputVolume),
      hdmi: Number(d.eConnectorType) === 1 || /hdmi/i.test(`${d.sName || ''} ${d?.currentConfig?.sDescription || ''}`),
      usb: Number(d.eBus) === 2, cec: d.bSupportsHdmiCec === true,
    }));
    return { active: deviceId(r.activeOutputDeviceId), override: deviceId(r.overrideOutputDeviceId), outputs };
  } catch { return null; }
}

/** The output's volume, 0..1, as Steam's own slider writes it. */
export function setDeviceVolume(id: number, volume: number, env?: Env): boolean {
  const a = steam(env)?.System?.Audio;
  if (!fn(a, 'SetDeviceVolume') || !Number.isFinite(id)) return false;
  const v = Math.min(1, Math.max(0, Number(volume) || 0));
  try { const p = a.SetDeviceVolume(id, AUDIO_ALL_OUTPUT, v); p?.catch?.(() => undefined); return true; } catch { return false; }
}

/** The output chosen by hand (`null`: Steam chooses, « Automatique »). */
export function setOutput(id: number | null, env?: Env): boolean {
  const a = steam(env)?.System?.Audio;
  try {
    if (id === null) { if (!fn(a, 'ClearDefaultDeviceOverride')) return false; a.ClearDefaultDeviceOverride(AUDIO_OUTPUT); return true; }
    if (!fn(a, 'SetDefaultDeviceOverride')) return false;
    a.SetDefaultDeviceOverride(id, AUDIO_OUTPUT);
    return true;
  } catch { return false; }
}

/** A change of a device's volume made elsewhere (the remote, the quick menu, a keyboard): `(id, volume)`. Gives the way to
 * stop listening, or null when Steam offers none. */
export function onVolumeChanged(cb: (id: number, volume: number) => void, env?: Env): (() => void) | null {
  const a = steam(env)?.System?.Audio;
  if (!fn(a, 'RegisterForDeviceVolumeChanged')) return null;
  try {
    const h = a.RegisterForDeviceVolumeChanged((id: any, channel: any, volume: any) => {
      if (Number(channel) !== AUDIO_ALL_OUTPUT) return;
      const v = num(volume), d = deviceId(id);
      if (v !== null && d !== null) { try { cb(d, v); } catch { /* the slider stays */ } }
    });
    return () => { try { h?.unregister?.(); } catch { /* gone with Steam */ } };
  } catch { return null; }
}

/** Steam's audio store (not a global): the instance that carries the mono downmix. */
export function audioStore(env?: Env): any | null {
  return findAnywhere('consoledeck:audioStore', (x: any) => !!x && typeof x === 'object' && 'm_bSupportsMonoDownmix' in x && typeof x.SetMonoDownmixEnabled === 'function', env);
}

/** « Audio mono »: null when Steam's store or the sound server does not offer it. */
export function monoAudio(env?: Env): { on: boolean } | null {
  const s = audioStore(env);
  try { return s && s.m_bSupportsMonoDownmix === true ? { on: s.m_bMonoDownmixEnabled === true } : null; } catch { return null; }
}
export function setMonoAudio(on: boolean, env?: Env): boolean {
  const s = audioStore(env);
  try { if (!s || s.m_bSupportsMonoDownmix !== true) return false; s.SetMonoDownmixEnabled(!!on); return true; } catch { return false; }
}

// ---- display -------------------------------------------------------------------------------------------------------------

export type DisplayModeInfo = { id: number; width: number; height: number; hz: number };
export type DisplayInfo = { id: number; name: string; widthMm: number | null; heightMm: number | null; modes: DisplayModeInfo[]; current: number | null; override: boolean | null; rgbRange: number; hdr: boolean | null; hdrActive: boolean | null };

/** Steam's store of the display manager (gamescope), null when the client has none (a desktop session). */
export function displayStore(env?: Env): any | null {
  try { const s = winOf(env)?.SystemDisplayManagerStore; if (s && fn(s, 'GetState') && fn(s, 'SetMode')) return s; } catch { /* below */ }
  return findAnywhere('consoledeck:displayStore', (x: any) => !!x && typeof x === 'object' && typeof x.GetState === 'function' && typeof x.SetMode === 'function'
    && typeof x.ClearModeOverride === 'function' && typeof x.SetCompatibilityMode === 'function', env);
}

/** The display Steam shows its settings for: the primary one, else the first enabled (Steam's own rule). */
export function pickDisplay(state: any): any | null {
  const all: any[] = Array.isArray(state?.displays) ? state.displays : [];
  return all.find((d) => d?.is_primary === true) || all.find((d) => d?.is_enabled === true) || null;
}

/** The display as the hub shows it, from Steam's decoded state. */
export function readDisplay(state: any): DisplayInfo | null {
  const d = pickDisplay(state);
  if (!d || num(d.id) === null) return null;
  const modes: DisplayModeInfo[] = (Array.isArray(d.modes) ? d.modes : []).map((m: any) => ({ id: Number(m?.id), width: Number(m?.width), height: Number(m?.height), hz: Number(m?.refresh_hz) }))
    .filter((m: DisplayModeInfo) => Number.isFinite(m.id) && m.width > 0 && m.height > 0);
  // the TV's own words are its `description` (« Toshiba America Info Systems Inc 49UHD_LCD_TV »); `name` is gamescope's
  const str = (x: any) => (typeof x === 'string' ? x.trim() : '');
  const name = [d.make, d.model].map(str).filter(Boolean).join(' ') || str(d.description) || (/^gamescope$/i.test(str(d.name)) ? '' : str(d.name));
  return { id: Number(d.id), name, widthMm: num(d.width_mm), heightMm: num(d.height_mm), modes, current: num(d.current_mode_id), override: typeof d.has_mode_override === 'boolean' ? d.has_mode_override : null,
    rgbRange: num(d.rgb_range) ?? 0, hdr: typeof d.is_hdr_capable === 'boolean' ? d.is_hdr_capable : null,
    hdrActive: typeof d.is_hdr_output_active === 'boolean' ? d.is_hdr_output_active : null };
}

export async function displayState(env?: Env): Promise<DisplayInfo | null> {
  const s = displayStore(env);
  if (!s) return null;
  try { return readDisplay(await s.GetState()); } catch { return null; }
}

/** A mode of the display, as Steam's own list writes it. */
export async function setDisplayMode(display: number, mode: number, rgbRange: number, env?: Env): Promise<boolean> {
  const s = displayStore(env);
  if (!s) return false;
  try { await s.SetMode(display, mode, rgbRange); return true; } catch { return false; }
}
/** « Automatique »: Steam chooses the mode again. */
export async function clearDisplayMode(display: number, env?: Env): Promise<boolean> {
  const s = displayStore(env);
  if (!s || !fn(s, 'ClearModeOverride')) return false;
  try { await s.ClearModeOverride(display); return true; } catch { return false; }
}
/** A change of the display made elsewhere (Steam's page, a TV switched): gives the way to stop listening. */
export function onDisplayChanged(cb: () => void, env?: Env): (() => void) | null {
  const dm = steam(env)?.System?.DisplayManager;
  if (!fn(dm, 'RegisterForStateChanges')) return null;
  try { const h = dm.RegisterForStateChanges(() => { try { cb(); } catch { /* stays */ } }); return () => { try { h?.unregister?.(); } catch { /* gone */ } }; } catch { return null; }
}

/** Steam's own settings of the window (underscan, scale), read from `settingsStore.settings`. */
export function windowSettings(env?: Env): any | null {
  try { const s = winOf(env)?.settingsStore?.settings; return s && typeof s === 'object' ? s : null; } catch { return null; }
}
/** « Bords de l'image » (underscan): on or off, and how much (0 none … 1 the most), as Steam keeps it. */
export function underscan(env?: Env): { on: boolean; level: number } | null {
  const s = windowSettings(env), d = steam(env)?.System?.Display;
  if (!s || typeof s.bUnderscanEnabled !== 'boolean' || !fn(d, 'EnableUnderscan') || !fn(d, 'SetUnderscanLevel')) return null;
  return { on: s.bUnderscanEnabled, level: Math.min(1, Math.max(0, num(s.flCurrentUnderscanLevel) ?? 0)) };
}
export function setUnderscan(on: boolean, level: number | null, env?: Env): boolean {
  const d = steam(env)?.System?.Display;
  try {
    if (!fn(d, 'EnableUnderscan')) return false;
    d.EnableUnderscan(!!on);
    if (on && level !== null && fn(d, 'SetUnderscanLevel')) d.SetUnderscanLevel(Math.min(1, Math.max(0, level)));
    return true;
  } catch { return false; }
}

/** Steam's store of the system's settings (its global's name is « SystemStoragStore », sic). */
export function systemSettingsStore(env?: Env): any | null {
  try { const s = winOf(env)?.SystemStoragStore; if (s && typeof s === 'object' && 'msgSettings' in s) return s; } catch { /* none */ }
  return null;
}
/** « Mode nuit »: null when the screen has no colour management (Steam's own condition) or the store is missing. */
export function nightMode(env?: Env): { on: boolean; strength: number } | null {
  const s = systemSettingsStore(env);
  try {
    const m = s?.msgSettings;
    if (!m || m.is_display_colormanagement_available !== true || typeof m.display_nightmode_enabled !== 'boolean' || !fn(s, 'SetNightModeEnabled')) return null;
    return { on: m.display_nightmode_enabled, strength: Math.min(1, Math.max(0, num(m.display_nightmode_tintstrength) ?? 0)) };
  } catch { return null; }
}
export function setNightMode(on: boolean, env?: Env): boolean {
  const s = systemSettingsStore(env);
  try { if (!fn(s, 'SetNightModeEnabled')) return false; s.SetNightModeEnabled(!!on); return true; } catch { return false; }
}
export function setNightStrength(v: number, env?: Env): boolean {
  const s = systemSettingsStore(env);
  try { if (!fn(s, 'SetNightModeTintStrength')) return false; s.SetNightModeTintStrength(Math.min(1, Math.max(0, Number(v) || 0))); return true; } catch { return false; }
}

/** Whether the console runs on a battery (Steam's power store): a BC-250 does not. */
export function hasBattery(env?: Env): boolean {
  try { return winOf(env)?.SystemPowerStore?.m_bHasBattery === true; } catch { return false; }
}

// ---- controllers ---------------------------------------------------------------------------------------------------------

export type Controller = { index: number; type: number; typeName: string; name: string; link: 'usb' | 'bluetooth' | 'wireless'; battery: number | null; charging: boolean; rumble: boolean;
  /** Steam's vendor and product numbers (0 when it gives none), to tell a controller made by a program (bluetooth.pads). */
  vendor: number; product: number };
/** Steam's capability bits (ATTRIBCAP_RUMBLE, ATTRIBCAP_EMULATED_RUMBLE), read in its sources. */
export const RUMBLE_BITS = (BigInt(1) << BigInt(14)) | (BigInt(1) << BigInt(21));

export function controllerStore(env?: Env): any | null {
  try { const s = winOf(env)?.ControllerStore; if (s && fn(s, 'GetControllers')) return s; } catch { /* none */ }
  return null;
}

/** Whether the controller can rumble (Steam shows « Identifier » only then). Steam's capabilities are a bigint; a store
 * that gives none is taken as able (the A on the line then simply does nothing visible). */
export function canRumble(c: any, rumbleBits: bigint = RUMBLE_BITS): boolean {
  try {
    const caps = c?.unCapabilities;
    if (typeof caps === 'bigint') return (caps & rumbleBits) !== BigInt(0);
    if (typeof caps === 'number') return (BigInt(Math.trunc(caps)) & rumbleBits) !== BigInt(0);
  } catch { /* below */ }
  return true;
}

/** A controller's words, never its serial number: Steam's own name when it has one, its type's name otherwise. */
export function readControllers(list: any[], typeName: (type: number) => string = () => ''): Controller[] {
  return (Array.isArray(list) ? list : []).filter((c) => c && Number.isFinite(Number(c.nControllerIndex))).map((c) => {
    const type = Number(c.eControllerType) || 0, named = typeof c.strName === 'string' && c.strName.trim() && !c.strName.startsWith('#') ? c.strName.trim() : '';
    const link: Controller['link'] = c.bBluetooth ? 'bluetooth' : c.bWireless ? 'wireless' : 'usb';
    const level = num(c.ucBatteryLevel);
    return { index: Number(c.nControllerIndex), type, typeName: typeName(type), name: named, link,
      battery: link === 'usb' || level === null || level < 0 || level > 100 ? null : Math.round(level), charging: c.bCharging === true, rumble: canRumble(c),
      vendor: Number(c.unVendorID) || 0, product: Number(c.unProductID) || 0 };
  }).sort((a, b) => a.index - b.index);
}

/** A controller made by a program (the phone's remote, a remote input tool): the kernel has every joystick of its vendor and
 * product under /devices/virtual (bluetooth.pads). Unknown numbers or no answer from the kernel: not virtual. */
export function isVirtualPad(c: Pick<Controller, 'vendor' | 'product'>, kernel: { vendor: number; product: number; virtual: boolean }[] | null | undefined): boolean {
  if (!c.vendor || !Array.isArray(kernel)) return false;
  const same = kernel.find((k) => Number(k?.vendor) === c.vendor && Number(k?.product) === c.product);
  return !!same && same.virtual === true;
}

/** Steam's localised name of a controller's type (« Manette Xbox 360 »), '' when Steam has none. */
export function controllerTypeName(type: number, env?: Env): string {
  try {
    const s = controllerStore(env), w = winOf(env);
    const token = fn(s, 'GetControllerTypeString') ? s.GetControllerTypeString(type) : '';
    if (!token || typeof token !== 'string') return '';
    const loc = w?.LocalizationManager;
    const said = fn(loc, 'LocalizeString') ? loc.LocalizeString('#' + token.replace(/^#/, '')) : null;
    return typeof said === 'string' && said && !said.startsWith('#') ? said : '';
  } catch { return ''; }
}

export function controllers(env?: Env): Controller[] | null {
  const s = controllerStore(env);
  if (!s) return null;
  try { return readControllers(s.GetControllers(), (t) => controllerTypeName(t, env)); } catch { return null; }
}

/** « Identifier »: the controller rumbles (or lights up), as Steam's own « Tester la vibration ». */
export function identifyController(index: number, env?: Env): boolean {
  const i = steam(env)?.Input;
  if (!fn(i, 'IdentifyController') || !Number.isFinite(index)) return false;
  try { i.IdentifyController(index); return true; } catch { return false; }
}

// ---- network, updates, the system ---------------------------------------------------------------------------------------

export type NetworkState = { network: boolean; internet: boolean; steam: boolean; wired: boolean | null; wifiDevice: boolean; wifiOn: boolean };
export function networkStore(env?: Env): any | null {
  try { const s = winOf(env)?.SystemNetworkStore; if (s && typeof s === 'object' && 'hasNetworkConnection' in s) return s; } catch { /* none */ }
  return null;
}
/** The connection's state, without any address nor network name (they stay on Steam's page). */
export function network(env?: Env): NetworkState | null {
  const s = networkStore(env);
  if (!s) return null;
  try {
    const wifiDevice = s.hasWirelessDevice === true;
    const dev = s.wirelessNetworkDevice;
    const wifiUp = wifiDevice && s.isWifiEnabled === true && !!dev && (dev.bConnected === true || num(dev.eState) === 3 || (Array.isArray(s.accessPoints) && s.accessPoints.some((p: any) => p?.eConnectionState === 3 || p?.bConnected === true)));
    return { network: s.hasNetworkConnection === true, internet: s.hasInternetConnection === true, steam: s.hasSteamConnection === true,
      wired: s.hasNetworkConnection === true ? !wifiUp : null, wifiDevice, wifiOn: s.isWifiEnabled === true };
  } catch { return null; }
}
export function recheckNetwork(env?: Env): boolean {
  const s = networkStore(env), n = steam(env)?.System?.Network;
  try {
    if (fn(s, 'RecheckConnectivity')) { s.RecheckConnectivity(); return true; }
    if (fn(n, 'ForceTestConnectivity')) { n.ForceTestConnectivity(); return true; }
  } catch { /* below */ }
  return false;
}
export function setWifi(on: boolean, env?: Env): boolean {
  const s = networkStore(env);
  try { if (!fn(s, 'SetWifiEnabled')) return false; s.SetWifiEnabled(!!on); return true; } catch { return false; }
}

/** Steam's update of itself: 'ready' (downloaded, applied when Steam restarts), 'available', 'busy' (checking,
 * downloading), 'current', or null when Steam's store is missing. Type 1 of Steam's check results is the client's own. */
export type SteamUpdate = { state: 'ready' | 'available' | 'busy' | 'current'; checked: number | null };
export function readSteamUpdate(u: any): SteamUpdate | null {
  const st = u?.m_updateState;
  if (!st || typeof st !== 'object') return null;
  const results: any[] = Array.isArray(st.update_check_results) ? st.update_check_results : [];
  const checked = results.map((r) => num(r?.rtime_checked)).find((t) => t !== null && t > 0) ?? null;
  // Steam's states (its own « fake update » sets them): 4 available, 5 applying (downloading), 6 applied — Steam restarts to
  // finish; 3 is its check under way; 0-2 nothing going on
  const s = Number(st.state) || 0;
  if (s === 6) return { state: 'ready', checked };
  if (s === 3 || s === 5) return { state: 'busy', checked };
  if (s === 4 || results.some((r) => r?.available === true && Number(r?.type) === 1)) return { state: 'available', checked };
  return { state: 'current', checked };
}
export function steamUpdate(env?: Env): SteamUpdate | null {
  try { return readSteamUpdate(winOf(env)?.UpdateStore?.m_updater); } catch { return null; }
}
/** « Rechercher les mises à jour de Steam »: a check only. Applying (which restarts Steam) is never called from here. */
export function checkSteamUpdates(env?: Env): boolean {
  const u = steam(env)?.Updates;
  if (!fn(u, 'CheckForUpdates')) return false;
  try { const p = u.CheckForUpdates(); p?.catch?.(() => undefined); return true; } catch { return false; }
}

/** What « À propos de la console » shows, from Steam's own system information. The host's name is never taken. */
export type SystemInfo = { os: string; kernel: string; bios: string; cpu: string; gpu: string; memoryMb: number | null; steamVersion: string; steamBuild: string };
export function readSystemInfo(i: any): SystemInfo | null {
  if (!i || typeof i !== 'object') return null;
  const s = (k: string) => (typeof i[k] === 'string' ? i[k].trim() : typeof i[k] === 'number' ? String(i[k]) : '');
  const ram = num(i.nSystemRAMSizeMB) ?? num(i.nSystemRAMSize);
  return { os: s('sOSName') || [s('sOSCodename'), s('sOSVersionId')].filter(Boolean).join(' '), kernel: s('sKernelVersion'), bios: s('sBIOSVersion'),
    cpu: s('sCPUName') || s('sCPUVendor'), gpu: s('sVideoCardName'), memoryMb: ram, steamVersion: s('nSteamVersion'), steamBuild: s('sSteamBuildDate') };
}
export async function systemInfo(env?: Env): Promise<SystemInfo | null> {
  const sys = steam(env)?.System;
  if (!fn(sys, 'GetSystemInfo')) return null;
  try { return readSystemInfo(await sys.GetSystemInfo()); } catch { return null; }
}

/** Steam's language and time zone, read only (changing them is Steam's page: the language reloads its interface). */
export async function languageAndTime(env?: Env): Promise<{ language: string; timeZone: string } | null> {
  const st = steam(env)?.Settings;
  try {
    const language = fn(st, 'GetCurrentLanguage') ? String(await st.GetCurrentLanguage() || '') : '';
    let timeZone = '';
    try {
      // the new client keeps it in an observable ({ m_currentValue })
      const z = winOf(env)?.settingsStore?.CurrentTimeZoneID;
      const v = z && typeof z === 'object' ? z.m_currentValue : z;
      timeZone = typeof v === 'string' ? v : (fn(st, 'GetTimeZone') ? String(await st.GetTimeZone() || '') : '');
    } catch { /* none */ }
    return language || timeZone ? { language, timeZone } : null;
  } catch { return null; }
}

/** A client setting, read (null when Steam's settings are not found or the key is absent). */
export function clientSetting(key: string, env?: Env): any {
  const cs = clientSettings(env);
  try { return cs && key in cs ? cs[key] : null; } catch { return null; }
}
