// Calendar times are laid out on the business's wall clock (APP_TIMEZONE, e.g. Africa/Johannesburg),
// whatever time zone the viewer's computer is in. A "wall" value is the wall-clock date and time
// written as if it were UTC milliseconds, so plain date arithmetic works on it. Shared by the
// server and the browser.

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function parts(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    fmtCache.set(tz, f);
  }
  return f;
}

/** The time zone's offset from UTC at that moment, in ms. */
export function tzOffset(d: Date | number, tz: string): number {
  const t = typeof d === "number" ? d : d.getTime();
  const p = Object.fromEntries(parts(tz).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(t / 1000) * 1000;
}

export const toWall = (d: Date | number, tz: string) => {
  const t = typeof d === "number" ? d : d.getTime();
  return t + tzOffset(t, tz);
};

export function fromWall(wall: number, tz: string): Date {
  let t = wall - tzOffset(wall, tz);
  t = wall - tzOffset(t, tz); // second pass for days the clocks change
  return new Date(t);
}

export const DAY = 86_400_000;
export const startOfDay = (wall: number) => Math.floor(wall / DAY) * DAY;
/** 0 = Monday … 6 = Sunday. */
export const weekday = (wall: number) => (new Date(wall).getUTCDay() + 6) % 7;
export const startOfWeek = (wall: number) => startOfDay(wall) - weekday(wall) * DAY;
export const dayKeyOf = (wall: number) => new Date(wall).toISOString().slice(0, 10);
export const wallOfKey = (key: string) => Date.parse(`${key}T00:00:00Z`);
export const minutesOfDay = (wall: number) => Math.round((wall - startOfDay(wall)) / 60000);

export function addMonths(wall: number, n: number): number {
  const d = new Date(wall);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1, d.getUTCHours(), d.getUTCMinutes());
}
export const startOfMonth = (wall: number) => {
  const d = new Date(wall);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};
export const daysInMonth = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
