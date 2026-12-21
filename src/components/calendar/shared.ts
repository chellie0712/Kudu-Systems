// Shared by the calendar page's views: item times on the business's wall clock, and layout maths.
import type { CalItem } from "@/lib/calendar/events";
import { DAY, startOfDay, toWall } from "@/lib/calendar/time";

export type View = "day" | "4day" | "week" | "month" | "year" | "schedule";
export const VIEWS: { key: View; label: string; shortcut: string }[] = [
  { key: "day", label: "Day", shortcut: "D" },
  { key: "week", label: "Week", shortcut: "W" },
  { key: "month", label: "Month", shortcut: "M" },
  { key: "year", label: "Year", shortcut: "Y" },
  { key: "schedule", label: "Schedule", shortcut: "A" },
  { key: "4day", label: "4 days", shortcut: "X" },
];

/** An item with its start and end on the wall clock. */
export type WItem = CalItem & { ws: number; we: number };

export function withWall(items: CalItem[], tz: string): WItem[] {
  return items.map((i) => {
    const s = new Date(i.start);
    const e = new Date(i.end);
    return { ...i, ws: i.allDay ? s.getTime() : toWall(s, tz), we: i.allDay ? e.getTime() : toWall(e, tz) };
  });
}

/** All-day items, and timed ones of 24 hours or more, go in the all-day row as bars. */
export const isBar = (i: WItem) => i.allDay || i.we - i.ws >= DAY;

/** The days (wall day starts) an item covers. */
export function coversDay(i: WItem, day: number) {
  return i.ws < day + DAY && i.we > day && !(i.we === day);
}

export type Seg = { item: WItem; startCol: number; endCol: number; lane: number; contStart: boolean; contEnd: boolean };

/** Lays bars across a row of days (a week), giving each a lane so they don't overlap. */
export function layoutBars(items: WItem[], days: number[]): { segs: Seg[]; lanes: number } {
  const first = days[0];
  const last = days[days.length - 1] + DAY;
  const list = items
    .filter((i) => i.ws < last && i.we > first)
    .sort((a, b) => a.ws - b.ws || b.we - b.ws - (a.we - a.ws));
  const laneEnds: number[] = [];
  const segs: Seg[] = [];
  for (const item of list) {
    const startCol = Math.max(0, Math.floor((startOfDay(item.ws) - first) / DAY));
    const endCol = Math.min(days.length - 1, Math.floor((startOfDay(item.we - 1) - first) / DAY));
    let lane = laneEnds.findIndex((e) => e < startCol);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = endCol;
    segs.push({ item, startCol, endCol, lane, contStart: item.ws < first, contEnd: item.we > last });
  }
  return { segs, lanes: laneEnds.length };
}

/** Side-by-side columns for overlapping timed events in one day. */
export function layoutDay<T extends { s: number; e: number }>(parts: T[]): (T & { col: number; cols: number })[] {
  const sorted = [...parts].sort((a, b) => a.s - b.s || b.e - a.e);
  const out: (T & { col: number; cols: number })[] = [];
  let cluster: (T & { col: number; cols: number })[] = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    const n = Math.max(1, ...cluster.map((c) => c.col + 1));
    for (const c of cluster) c.cols = n;
    out.push(...cluster);
    cluster = [];
  };
  for (const p of sorted) {
    if (p.s >= clusterEnd && cluster.length) flush();
    const used = new Set(cluster.filter((c) => c.e > p.s).map((c) => c.col));
    let col = 0;
    while (used.has(col)) col++;
    cluster.push({ ...p, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd === -Infinity ? p.e : clusterEnd, p.e);
  }
  if (cluster.length) flush();
  return out;
}

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-ZA", { ...o, timeZone: "UTC" });
const timeF = fmt({ hour: "2-digit", minute: "2-digit", hour12: false });
export const fmtWallTime = (w: number) => timeF.format(new Date(w));
export const fmtWallDate = (w: number, o: Intl.DateTimeFormatOptions) => fmt(o).format(new Date(w));
export const monthTitle = (w: number) => fmtWallDate(w, { month: "long", year: "numeric" });

/** "Monday, 21 December · 09:00 – 10:30" or "21 – 23 December". */
export function whenText(i: WItem): string {
  const sameDay = startOfDay(i.ws) === startOfDay(i.we - 1);
  if (i.allDay) {
    const last = i.we - DAY;
    return sameDay ? fmtWallDate(i.ws, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : `${fmtWallDate(i.ws, { day: "numeric", month: "short" })} – ${fmtWallDate(last, { day: "numeric", month: "short", year: "numeric" })}`;
  }
  if (sameDay) return `${fmtWallDate(i.ws, { weekday: "long", day: "numeric", month: "long" })} · ${fmtWallTime(i.ws)} – ${fmtWallTime(i.we)}`;
  return `${fmtWallDate(i.ws, { day: "numeric", month: "short" })} ${fmtWallTime(i.ws)} – ${fmtWallDate(i.we, { day: "numeric", month: "short" })} ${fmtWallTime(i.we)}`;
}

export const SNAP = 15; // minutes
export const HOUR_PX = 48;
