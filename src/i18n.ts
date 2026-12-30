// The language of the panel: the one Steam's interface uses (French or English; English for every other language).
import { findSP } from '@decky/ui';
import { steamClass } from './ui/steamInternals';
import { dayAndTime } from './day';
import { NBSP, cxFrenchSpaces } from './ui/charter';

const steam = (globalThis as any).LocalizationManager?.m_rgLocalesToUse?.[0] || navigator.language || 'en';
export const french = String(steam).toLowerCase().startsWith('fr');
export const lang = french ? 'fr' : 'en';
// The locale of dates and times, in the language of the panel: the region Steam's browser gives when it speaks the same
// language (fr-CA, en-GB…), else France for French and the United States for English, like Steam's own English
// (as NovaHome does).
function region(language: string): string | undefined {
  try { return [...(navigator.languages || []), navigator.language].find((l) => !!l && l.toLowerCase().startsWith(language + '-')); } catch { return undefined; }
}
export const locale = french ? region('fr') || 'fr-FR' : region('en') || 'en-US';
// Every French text gets French typography where it is said — a no-break
// space inside « » and before « : », a narrow one before « ; ! ? % » (cxFrenchSpaces), as in MediaDeck — so
// a line never starts with « : ». The sources keep plain spaces; English as it is.
export const tr = (fr: string, en: string) => (french ? cxFrenchSpaces(fr) : en);
// The separator before a detail: a no-break space before the colon in French, none in English.
export const colon = french ? `${NBSP}: ` : ': ';

// « 1 élément », « 3 éléments » / « 1 item », « 3 items » (French counts 0 and 1 as singular).
export const items = (n: number) => (french ? `${n} élément${n > 1 ? 's' : ''}` : `${n} item${n === 1 ? '' : 's'}`);
// « 0 paquet », « 2 paquets » / « 0 packages », « 1 package ».
export const packages = (n: number) => (french ? `${n} paquet${n > 1 ? 's' : ''}` : `${n} package${n === 1 ? '' : 's'}`);
// the panel's own words. « 1 application », « 2 applications » / « 1 application », « 2 applications ».
export const apps = (n: number) => (french ? `${n} application${n > 1 ? 's' : ''}` : `${n} application${n === 1 ? '' : 's'}`);
// « 1 mise à jour du système », « 3 mises à jour du système » / « 1 system update », « 3 system updates ».
export const systemUpdates = (n: number) => (french ? `${n} mise${n > 1 ? 's' : ''} à jour du système` : `${n} system update${n === 1 ? '' : 's'}`);
export const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** A disk's free room as a whole percentage, the same everywhere (the hub's pill, the alert, the history): rounded down,
 * so that a disk is never said freer than it is. */
export const freePercent = (p: unknown) => Math.max(0, Math.floor(Number(p) || 0));

// The time, in one form everywhere, on 12 or 24 hours as Steam shows its own clock (the same reading as NovaHome),
// in this order:
// 1. the clock of Steam's top bar (in the main window, even when a home hides it): « 10:19 PM » says 12 h, « 22:19 » 24 h;
// 2. a 24-hour setting Steam exposes (in settingsStore, or the « b24HourClock » of its friends settings);
// 3. what the locale does by default (24 h in French, 12 h in American English).
const yes = (v: any): boolean | undefined =>
  v === undefined || v === null || typeof v === 'object' || typeof v === 'function' ? undefined : v === true || v === 1 || v === '1' || v === 'true';
const KEYS = /^(b24HourClock|bTwentyFourHourClock|b24Hour|hours_?24|use_?24_?hour_?clock)$/i;
function settingIn(o: any, depth = 1): boolean | undefined {
  if (!o || typeof o !== 'object') return undefined;
  try {
    for (const k of Object.keys(o)) if (KEYS.test(k)) { const v = yes(typeof o[k] === 'function' ? o[k]() : o[k]); if (v !== undefined) return v; }
    if (depth > 0) for (const k of Object.keys(o)) { const v = settingIn(o[k], depth - 1); if (v !== undefined) return v; }
  } catch { /* unreadable */ }
  return undefined;
}

// Steam's friends settings come as JSON through a callback: listened to while the plugin runs.
let friends: boolean | undefined;
export function followSteamClock(): () => void {
  try {
    const handle = (globalThis as any).SteamClient?.FriendSettings?.RegisterForSettingsChanges?.((json: any) => {
      try { const v = yes((typeof json === 'string' ? JSON.parse(json) : json)?.b24HourClock); if (v !== undefined) { friends = v; seen = undefined; } } catch { /* keep the last known form */ }
    });
    return () => { try { handle?.unregister?.(); } catch { /* already gone */ } };
  } catch {
    return () => undefined;
  }
}

// Steam's top bar: its class (looked up once it exists), and the text of its clock in Steam's main window.
function fromBar(): boolean | undefined {
  try {
    const doc = findSP()?.document;
    const bar = doc ? steamClass('header_Header', doc) : '';
    if (!doc || !bar) return undefined;
    for (const el of Array.from(doc.querySelectorAll(`.${bar}`))) {
      const t = el.textContent || '';
      if (/\d{1,2}:[0-5]\d\s*[AaPp]\.?\s?[Mm]\b/.test(t)) return true;
      if (/(^|[^\d:])([01]?\d|2[0-3]):[0-5]\d(?![\d:])/.test(t)) return false;
    }
  } catch { /* no bar */ }
  return undefined;
}
// Read again at most every 5 s (the panel draws the time several times per refresh).
let seen: { at: number; h12: boolean } | undefined;
export function twelveHours(): boolean {
  const now = Date.now();
  if (seen && now - seen.at < 5000) return seen.h12;
  let h12 = fromBar();
  // Steam's global `settingsStore`, read directly, not through ui/steamInternals: it is set by `window.settingsStore=`
  // in both clients (read in both packages), and the 24-hour setting lives in its m_FriendSettings, which
  // steamInternals does not hand (clientSettings() gives m_ClientSettings). A third-rank reading, after the top bar's clock.
  if (h12 === undefined) { const set = settingIn((globalThis as any).settingsStore) ?? friends; if (set !== undefined) h12 = !set; }
  if (h12 === undefined) { try { h12 = !!new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12; } catch { h12 = !french; } }
  seen = { at: now, h12 };
  return h12;
}

const hourOptions = (): Intl.DateTimeFormatOptions => twelveHours()
  ? { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }
  : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

export const clock = (d: Date) => d.toLocaleTimeString(locale, hourOptions());
// « 04:00 » or « 4:00 AM » for an hour of the day.
export const clockHour = (h: number) => { const d = new Date(); d.setHours(h, 0, 0, 0); return clock(d); };
// « aujourd’hui 04:16 », « hier 23:05 », « demain 04:00 », further away « lun. 04:00 » / « today 4:16 AM », « Mon 4:00 AM ».
// in the small letters of the middle of a sentence (« Dernière vérification : hier 04:16 »); a line that
// begins with it says `cap(when(…))`.
export const when = (epoch?: number) => epoch
  ? dayAndTime(new Date(epoch * 1000), new Date(), locale, hourOptions(), [tr('hier', 'yesterday'), tr('aujourd’hui', 'today'), tr('demain', 'tomorrow')])
  : tr('jamais', 'never');

// sizes and durations in the panel's words. Sizes in powers of 1024, as Steam shows them (« 12,4 Go » / « 12.4 GB »).
export function size(bytes: number): string {
  const units = french ? ['o', 'Ko', 'Mo', 'Go', 'To'] : ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = Math.max(0, Number(bytes) || 0), u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  return `${v.toLocaleString(locale, { maximumFractionDigits: v < 10 && u > 0 ? 1 : 0 })} ${units[u]}`;
}
// « 3 j 4 h », « 2 h 15 min », « 8 min » / « 3 d 4 h »…
export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(Number(seconds) || 0)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d} ${tr('j', 'd')} ${h} h`;
  if (h) return `${h} h ${m} min`;
  return `${m} min`;
}
// « 62 °C »
export const celsius = (v: number) => `${Math.round(v)} °C`;
