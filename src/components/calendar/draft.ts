// The event editor's form state, and turning it into what the server action takes.
import type { CalendarEventInput } from "@/app/actions/calendar";
import { DAY, dayKeyOf, fromWall, minutesOfDay, startOfDay, wallOfKey, weekday } from "@/lib/calendar/time";
import { fmtWallDate, type WItem } from "./shared";
import type { NewRange } from "./types";

export type Preset = "" | "DAILY" | "WEEKLY" | "WEEKDAYS" | "MONTHLY" | "YEARLY" | "CUSTOM";
export type Draft = {
  id?: string;
  title: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  preset: Preset;
  repeat: "" | "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  repeatInterval: number;
  repeatDays: number[];
  ends: "never" | "on" | "after";
  repeatUntil: string;
  repeatCount: number;
  customerId: string;
  assignedToId: string;
  location: string;
  locationLat: number | null;
  locationLng: number | null;
  locationPlaceId: string;
  description: string;
  color: string;
  /** Editing an occurrence of a repeating event. */
  occurrenceStart?: string;
  wasRepeating: boolean;
};

const hhmm = (wall: number) => {
  const m = minutesOfDay(wall);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function draftFromRange(r: NewRange, assignedToId = ""): Draft {
  const endWall = r.allDay ? r.we - DAY : r.we;
  return {
    title: "",
    allDay: r.allDay,
    startDate: dayKeyOf(r.ws),
    startTime: r.allDay ? "09:00" : hhmm(r.ws),
    endDate: dayKeyOf(r.allDay ? endWall : r.we),
    endTime: r.allDay ? "10:00" : hhmm(r.we),
    preset: "",
    repeat: "",
    repeatInterval: 1,
    repeatDays: [],
    ends: "never",
    repeatUntil: dayKeyOf(r.ws + 30 * DAY),
    repeatCount: 10,
    customerId: "",
    assignedToId,
    location: "",
    locationLat: null,
    locationLng: null,
    locationPlaceId: "",
    description: "",
    color: "",
    wasRepeating: false,
  };
}

export function presetOf(i: { repeat: string; repeatInterval: number; repeatDays: number[]; repeatUntil: string | null; repeatCount: number | null }, startWall: number): Preset {
  if (!i.repeat) return "";
  if (i.repeatInterval !== 1 || i.repeatUntil || i.repeatCount) return "CUSTOM";
  if (i.repeat === "WEEKLY") {
    const days = [...i.repeatDays].sort().join(",");
    if (days === "0,1,2,3,4") return "WEEKDAYS";
    if (!days || days === String(weekday(startWall))) return "WEEKLY";
    return "CUSTOM";
  }
  return i.repeat as Preset;
}

export function draftFromItem(i: WItem): Draft {
  const d = draftFromRange({ ws: i.ws, we: i.we, allDay: i.allDay });
  return {
    ...d,
    id: i.eventId ?? undefined,
    title: i.title,
    preset: presetOf(i, i.ws),
    repeat: (i.repeat || "") as Draft["repeat"],
    repeatInterval: i.repeatInterval || 1,
    repeatDays: i.repeatDays,
    ends: i.repeatUntil ? "on" : i.repeatCount ? "after" : "never",
    repeatUntil: i.repeatUntil ? i.repeatUntil.slice(0, 10) : d.repeatUntil,
    repeatCount: i.repeatCount ?? 10,
    customerId: i.customerId ?? "",
    assignedToId: i.assignedToId ?? "",
    location: i.location,
    locationLat: i.locationLat,
    locationLng: i.locationLng,
    locationPlaceId: i.locationPlaceId,
    description: i.description,
    color: i.color,
    occurrenceStart: i.seriesStart ? i.start : undefined,
    wasRepeating: Boolean(i.repeat),
  };
}

/** Applies a choice from the Repeat list. */
export function applyPreset(d: Draft, p: Preset): Draft {
  const startWall = wallOfKey(d.startDate);
  const base = { ...d, preset: p, repeatInterval: 1, ends: "never" as const };
  switch (p) {
    case "":
      return { ...base, repeat: "", repeatDays: [] };
    case "DAILY":
    case "MONTHLY":
    case "YEARLY":
      return { ...base, repeat: p, repeatDays: [] };
    case "WEEKLY":
      return { ...base, repeat: "WEEKLY", repeatDays: [weekday(startWall)] };
    case "WEEKDAYS":
      return { ...base, repeat: "WEEKLY", repeatDays: [0, 1, 2, 3, 4] };
    case "CUSTOM":
      return { ...d, preset: "CUSTOM", repeat: d.repeat || "WEEKLY", repeatDays: d.repeatDays.length ? d.repeatDays : [weekday(startWall)] };
  }
}

export function presetLabels(startDate: string): { key: Preset; label: string }[] {
  const w = wallOfKey(startDate);
  return [
    { key: "", label: "Does not repeat" },
    { key: "DAILY", label: "Daily" },
    { key: "WEEKLY", label: `Weekly on ${fmtWallDate(w, { weekday: "long" })}` },
    { key: "MONTHLY", label: `Monthly on day ${new Date(w).getUTCDate()}` },
    { key: "YEARLY", label: `Annually on ${fmtWallDate(w, { day: "numeric", month: "long" })}` },
    { key: "WEEKDAYS", label: "Every weekday (Monday to Friday)" },
    { key: "CUSTOM", label: "Custom…" },
  ];
}

const minutesOf = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Real start and end times for the draft, or an error to show. */
export function draftTimes(d: Draft, tz: string): { start: Date; end: Date } | { error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(d.endDate)) return { error: "Choose the dates." };
  if (d.allDay) {
    const s = wallOfKey(d.startDate);
    const e = wallOfKey(d.endDate) + DAY;
    if (e <= s) return { error: "The end date is before the start date." };
    return { start: new Date(s), end: new Date(e) };
  }
  const s = wallOfKey(d.startDate) + minutesOf(d.startTime) * 60000;
  const e = wallOfKey(d.endDate) + minutesOf(d.endTime) * 60000;
  if (e <= s) return { error: "The end time is before the start time." };
  return { start: fromWall(s, tz), end: fromWall(e, tz) };
}

export function draftToInput(d: Draft, tz: string, scope: "this" | "following" | "all" = "all"): CalendarEventInput | { error: string } {
  const t = draftTimes(d, tz);
  if ("error" in t) return t;
  const repeating = d.repeat !== "";
  return {
    id: d.id,
    title: d.title.trim(),
    description: d.description,
    location: d.location,
    locationLat: d.locationLat,
    locationLng: d.locationLng,
    locationPlaceId: d.locationPlaceId,
    start: t.start.toISOString(),
    end: t.end.toISOString(),
    allDay: d.allDay,
    customerId: d.customerId || null,
    assignedToId: d.assignedToId || null,
    color: d.color,
    repeat: d.repeat,
    repeatInterval: repeating ? d.repeatInterval : 1,
    repeatDays: d.repeat === "WEEKLY" ? d.repeatDays : [],
    repeatUntil: repeating && d.ends === "on" ? d.repeatUntil : null,
    repeatCount: repeating && d.ends === "after" ? d.repeatCount : null,
    scope,
    occurrenceStart: d.occurrenceStart,
  };
}

/** "Next whole hour, for an hour" for the Create button. */
export function nextHourRange(now: number, day?: number): NewRange {
  const today = startOfDay(now);
  const base = day !== undefined && day !== today ? day + 9 * 3_600_000 : Math.ceil(now / 3_600_000) * 3_600_000;
  return { ws: base, we: base + 3_600_000, allDay: false };
}
