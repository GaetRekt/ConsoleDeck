/* The quiet hours of the console's notifications — « Heures calmes » of the page
 * Notifications. Between `quiet_from` and `quiet_to` (23 h to 8 h by default, on), no note that is not urgent is shown: the
 * console's queue (notices.ts) holds it and lets it out when they end, with the summary of the others; each one is in the
 * history at once. An urgent one (a call ringing, a failure the player must see, a restart's countdown) still shows. The
 * errors of an installation at 6:03 had been drawn on the TV in the night. Pure: Node runs this file in the tests. */

export const QUIET_FROM_CHOICES = [20, 21, 22, 23, 0] as const;
export const QUIET_TO_CHOICES = [6, 7, 8, 9, 10] as const;

export type QuietPrefs = { quiet_hours?: boolean; quiet_from?: number; quiet_to?: number };

const hourOf = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 23 ? n : fallback;
};

/** Milliseconds until the quiet hours end, 0 outside them (or when they are off). `now`: the console's local time. */
export function quietLeft(p: QuietPrefs, now: Date = new Date()): number {
  if (p?.quiet_hours === false) return 0;
  const from = hourOf(p?.quiet_from, 23), to = hourOf(p?.quiet_to, 8);
  if (from === to) return 0;
  const h = now.getHours();
  const inside = from < to ? h >= from && h < to : h >= from || h < to;
  if (!inside) return 0;
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), to, 0, 0, 0);
  if (end.getTime() <= now.getTime()) end.setDate(end.getDate() + 1);
  return end.getTime() - now.getTime();
}

/** The start and the end of the quiet hours in the console's clock (`clock` formats a Date): « 23:00 », « 08:00 » /
 * « 11:00 PM », « 8:00 AM » — said « De 23:00 à 08:00 » / « From 11:00 PM to 8:00 AM » by the page. */
export function quietSpan(p: QuietPrefs, clock: (d: Date) => string): { from: string; to: string } {
  const at = (h: number) => clock(new Date(2026, 0, 1, h, 0, 0, 0));
  return { from: at(hourOf(p?.quiet_from, 23)), to: at(hourOf(p?.quiet_to, 8)) };
}
