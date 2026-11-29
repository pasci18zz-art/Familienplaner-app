import { addDays, diffDays, parseYmd, ymd } from './dates';

/** Weihnachtszeit: 1. Advent (spätestens 1. Dezember) bis 6. Januar. */
export function isXmasSeason(d = new Date()) {
  const m = d.getMonth();
  const day = d.getDate();
  if (m === 0) return day <= 6;
  if (m === 11) return true;
  if (m === 10) return ymd(d) >= ymd(adventSundays(d.getFullYear())[0]);
  return false;
}

/** Die vier Adventssonntage eines Jahres. */
export function adventSundays(year: number): Date[] {
  let d = new Date(year, 11, 24);
  while (d.getDay() !== 0) d = addDays(d, -1);
  return [addDays(d, -21), addDays(d, -14), addDays(d, -7), d];
}

/** Wie viele Kerzen brennen heute? (0 bis 4) */
export function adventCandles(d = new Date()): number {
  const t = ymd(d);
  const sundays = adventSundays(d.getFullYear());
  if (t > `${d.getFullYear()}-12-26`) return 0;
  return sundays.filter((s) => ymd(s) <= t).length;
}

export function daysUntil(target: string, from = new Date()) {
  return diffDays(ymd(from), target);
}

export function nextChristmasEve(from = new Date()) {
  const y = from.getMonth() === 11 && from.getDate() > 24 ? from.getFullYear() + 1 : from.getFullYear();
  return `${y}-12-24`;
}

export function festiveGreeting(d = new Date()): string | null {
  const m = d.getMonth();
  const day = d.getDate();
  if (m === 11 && day >= 24 && day <= 26) return 'Frohe Weihnachten';
  if (m === 11 && day === 31) return 'Guten Rutsch';
  if (m === 0 && day <= 2) return 'Frohes neues Jahr';
  if (adventCandles(d) > 0 && m >= 10) return 'Schöne Adventszeit';
  return null;
}

export const weekdayShort = (s: string) => ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][parseYmd(s).getDay()];
