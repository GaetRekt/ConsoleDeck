// « Aujourd’hui », « Hier », « Demain » instead of the day of the week when a date is that close. Nothing from
// Steam or Decky here, so the tests can run it as it is.

// The day a date falls on, from today's: 0 today, -1 yesterday, 1 tomorrow, by the calendar of the local clock (a change
// of summer time included); undefined further away.
export function nearDay(date: Date, now: Date): -1 | 0 | 1 | undefined {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const n = Math.round((day(date) - day(now)) / 86400000);
  return n === 0 ? 0 : n === -1 || n === 1 ? n : undefined;
}

// « Aujourd’hui 04:16 », « Yesterday 4:16 AM », else « lun. 04:16 » / « Mon 4:16 AM »: the time in the same form
// (`hours`, 12 or 24 h) either way. `words` are yesterday, today and tomorrow in the language of the panel.
export function dayAndTime(date: Date, now: Date, locale: string, hours: Intl.DateTimeFormatOptions, words: [string, string, string]): string {
  const n = nearDay(date, now);
  if (n === undefined) return date.toLocaleString(locale, { weekday: 'short', ...hours });
  return `${words[n + 1]} ${date.toLocaleTimeString(locale, hours)}`;
}
