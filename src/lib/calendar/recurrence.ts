// Repeating events: works out the occurrences of a series inside a date range, on the wall
// clock, so "every Monday at 09:00" stays at 09:00. Also builds the RRULE Google expects.
import { DAY, daysInMonth, fromWall, toWall, weekday } from "./time";

export type RepeatRule = {
  repeat: string; // "", DAILY, WEEKLY, MONTHLY, YEARLY
  repeatInterval: number;
  repeatDays: number[]; // 0 = Monday
  repeatUntil: Date | null;
  repeatCount: number | null;
  exdates: Date[];
};
export type Series = RepeatRule & { start: Date; end: Date; allDay: boolean };

export const REPEATS = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;
const MAX_STEPS = 20_000;

/** Occurrence starts (real times) of a series that overlap [from, to). Non-repeating: itself. */
export function occurrences(s: Series, from: Date, to: Date, tz: string): { start: Date; end: Date }[] {
  const dur = s.end.getTime() - s.start.getTime();
  if (!REPEATS.includes(s.repeat as (typeof REPEATS)[number])) {
    return s.start < to && s.end > from ? [{ start: s.start, end: s.end }] : [];
  }
  // All-day events are stored at UTC midnight, which is already their "wall" date.
  const wallOf = (d: Date) => (s.allDay ? d.getTime() : toWall(d, tz));
  const realOf = (w: number) => (s.allDay ? new Date(w) : fromWall(w, tz));
  const base = wallOf(s.start);
  const untilWall = s.repeatUntil ? s.repeatUntil.getTime() + DAY - 1 : Infinity; // inclusive day
  const toWallEnd = wallOf(to);
  const fromWallStart = wallOf(from) - dur;
  const ex = new Set(s.exdates.map((d) => d.getTime()));
  const n = Math.max(1, s.repeatInterval || 1);
  const out: { start: Date; end: Date }[] = [];
  let count = 0;

  const emit = (w: number): boolean => {
    if (w < base) return true;
    if (w > untilWall || w >= toWallEnd) return false;
    if (s.repeatCount && count >= s.repeatCount) return false;
    count++;
    if (w <= fromWallStart) return true;
    const start = realOf(w);
    if (!ex.has(start.getTime())) out.push({ start, end: new Date(start.getTime() + dur) });
    return true;
  };

  const b = new Date(base);
  const [y, mo, d, h, mi] = [b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate(), b.getUTCHours(), b.getUTCMinutes()];
  for (let i = 0; i < MAX_STEPS; i++) {
    if (s.repeat === "DAILY") {
      if (!emit(base + i * n * DAY)) break;
    } else if (s.repeat === "WEEKLY") {
      const days = (s.repeatDays.length ? [...new Set(s.repeatDays)] : [weekday(base)]).filter((x) => x >= 0 && x <= 6).sort();
      const weekStart = base - weekday(base) * DAY + i * n * 7 * DAY;
      let go = true;
      for (const wd of days) if (!(go = emit(weekStart + wd * DAY))) break;
      if (!go) break;
    } else if (s.repeat === "MONTHLY") {
      const m = mo + i * n;
      const yy = y + Math.floor(m / 12);
      const mm = ((m % 12) + 12) % 12;
      if (d > daysInMonth(yy, mm)) continue; // e.g. the 31st: skipped in shorter months
      if (!emit(Date.UTC(yy, mm, d, h, mi))) break;
    } else {
      const yy = y + i * n;
      if (d > daysInMonth(yy, mo)) continue; // 29 February
      if (!emit(Date.UTC(yy, mo, d, h, mi))) break;
    }
  }
  return out;
}

/** In words, e.g. "Every 2 weeks on Mon, Wed, until 31 Mar 2027". */
export function describeRepeat(r: RepeatRule, start?: Date): string {
  if (!r.repeat) return "Does not repeat";
  const n = Math.max(1, r.repeatInterval || 1);
  const unit = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" }[r.repeat] ?? "";
  let s = n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`;
  if (r.repeat === "DAILY" && n === 1) s = "Daily";
  if (r.repeat === "WEEKLY") {
    const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const days = [...r.repeatDays].sort();
    if (days.join() === "0,1,2,3,4") s = n === 1 ? "Every weekday (Mon to Fri)" : `${s} on weekdays`;
    else if (days.length) s += ` on ${days.map((x) => names[x]).join(", ")}`;
  }
  if (r.repeat === "MONTHLY" && start) s += ` on day ${start.getUTCDate()}`;
  if (r.repeatUntil) s += `, until ${new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(r.repeatUntil)}`;
  else if (r.repeatCount) s += `, ${r.repeatCount} times`;
  return s;
}

/** The RRULE / EXDATE lines Google Calendar takes for a series. */
export function toGoogleRecurrence(s: Series, tz: string): string[] | undefined {
  if (!s.repeat) return undefined;
  const byDay = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
  const parts = [`FREQ=${s.repeat}`, `INTERVAL=${Math.max(1, s.repeatInterval || 1)}`];
  if (s.repeat === "WEEKLY" && s.repeatDays.length) parts.push(`BYDAY=${[...s.repeatDays].sort().map((d) => byDay[d]).join(",")}`);
  if (s.repeatUntil) parts.push(`UNTIL=${s.repeatUntil.toISOString().slice(0, 10).replace(/-/g, "")}${s.allDay ? "" : "T235959Z"}`);
  else if (s.repeatCount) parts.push(`COUNT=${s.repeatCount}`);
  const lines = [`RRULE:${parts.join(";")}`];
  if (s.exdates.length) {
    const fmt = (d: Date) => (s.allDay ? d.toISOString().slice(0, 10).replace(/-/g, "") : new Date(toWall(d, tz)).toISOString().replace(/[-:]/g, "").slice(0, 15));
    lines.push(s.allDay ? `EXDATE;VALUE=DATE:${s.exdates.map(fmt).join(",")}` : `EXDATE;TZID=${tz}:${s.exdates.map(fmt).join(",")}`);
  }
  return lines;
}
