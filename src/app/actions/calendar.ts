"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/auth";
import { can } from "@/lib/permissions";
import { notifyUsers } from "@/lib/push";
import { syncJobCardEvent } from "@/lib/jobCardCalendar";
import { REPEATS } from "@/lib/calendar/recurrence";
import { tenantDb } from "@/lib/db";
import { str } from "@/lib/form";
import { fmtDateTime, fromLocalInput } from "@/lib/format";
import { deleteGoogleEvent, pullFromGoogle, pushEvent } from "@/lib/google";

function back(fd: FormData, fallback: string) {
  const to = str(fd, "returnTo");
  return to.startsWith("/") ? to : fallback;
}

/** A location's spot on the map, kept only when there is an address and the numbers are real coordinates. */
function mapPoint(address: string, lat: number | null, lng: number | null, placeId: string) {
  const ok = Boolean(address.trim()) && lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return {
    locationLat: ok ? lat : null,
    locationLng: ok ? lng : null,
    locationPlaceId: address.trim() && /^[A-Za-z0-9_-]{1,300}$/.test(placeId) ? placeId : "",
  };
}
const num = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);

function withMsg(path: string, params: string) {
  return `${path}${path.includes("?") ? "&" : "?"}${params}`;
}

export async function saveEvent(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("calendar.edit");
  const id = str(fd, "id");
  const allDay = str(fd, "allDay") === "on";
  let start: Date | null;
  let end: Date | null;
  if (allDay) {
    // All-day events are stored at UTC midnight; end is exclusive (as Google does).
    const d = str(fd, "date") || str(fd, "start").slice(0, 10);
    const endDay = str(fd, "endDate") || d;
    start = new Date(`${d}T00:00:00Z`);
    end = new Date(new Date(`${endDay}T00:00:00Z`).getTime() + 86400000);
  } else {
    start = fromLocalInput(str(fd, "start"));
    end = fromLocalInput(str(fd, "end"));
  }
  if (!start) throw new Error("Start is required");
  if (!end || end <= start) end = new Date(start.getTime() + 3600000);

  const data = {
    title: str(fd, "title") || "(no title)",
    description: str(fd, "description"),
    location: str(fd, "location"),
    ...mapPoint(str(fd, "location"), num(str(fd, "locationLat")), num(str(fd, "locationLng")), str(fd, "locationPlaceId")),
    start,
    end,
    allDay,
    customerId: str(fd, "customerId") || null,
  };
  const ev = id
    ? await db.calendarEvent.update({ where: { id }, data })
    : await db.calendarEvent.create({ data });
  const err = await pushEvent(ev.id);
  revalidatePath("/calendar");
  const to = back(fd, "/calendar");
  redirect(withMsg(to, err ? `err=${encodeURIComponent("Saved in Kudu, but Google Calendar failed: " + err)}` : "msg=Event+saved"));
}

export async function deleteEvent(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("calendar.edit");
  const ev = await db.calendarEvent.delete({ where: { id: str(fd, "id") } });
  await deleteGoogleEvent(ev.googleEventId, ev.googleCalendarId);
  revalidatePath("/calendar");
  redirect(withMsg(back(fd, "/calendar"), "msg=Event+deleted"));
}

export async function syncNow(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("calendar.edit");
  const to = back(fd, "/calendar");
  let message: string;
  try {
    // Push Kudu events that have never reached Google, then pull Google's changes.
    const unsynced = await db.calendarEvent.findMany({ where: { googleEventId: null }, select: { id: true } });
    for (const e of unsynced) await pushEvent(e.id);
    const s = await pullFromGoogle();
    message = `msg=${encodeURIComponent(`Synced with Google: ${unsynced.length} sent, ${s.imported} new, ${s.updated} updated, ${s.deleted} removed`)}`;
  } catch (e) {
    message = `err=${encodeURIComponent(e instanceof Error ? e.message : "Sync failed")}`;
  }
  revalidatePath("/calendar");
  redirect(withMsg(to, message));
}

// ---------- The calendar page (JSON actions, no page reload) ----------

const eventInput = z.object({
  id: z.string().max(60).optional(),
  title: z.string().trim().max(300),
  description: z.string().max(10_000).default(""),
  location: z.string().trim().max(500).default(""),
  locationLat: z.number().min(-90).max(90).nullable().default(null),
  locationLng: z.number().min(-180).max(180).nullable().default(null),
  locationPlaceId: z.string().max(300).regex(/^[A-Za-z0-9_-]*$/).default(""),
  start: z.string().datetime(),
  end: z.string().datetime(),
  allDay: z.boolean(),
  customerId: z.string().max(60).nullable().default(null),
  assignedToId: z.string().max(60).nullable().default(null),
  color: z.string().max(20).default(""),
  repeat: z.enum(["", ...REPEATS]).default(""),
  repeatInterval: z.number().int().min(1).max(99).default(1),
  repeatDays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  repeatUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  repeatCount: z.number().int().min(1).max(999).nullable().default(null),
  /** For an occurrence of a repeating event: which ones to change, and which occurrence this is. */
  scope: z.enum(["this", "following", "all"]).default("all"),
  occurrenceStart: z.string().datetime().optional(),
});
export type CalendarEventInput = z.input<typeof eventInput>;
export type CalendarResult = { ok: boolean; error?: string; warning?: string; id?: string };

const DAY_MS = 86_400_000;
const dayBefore = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - DAY_MS);

async function googleWarning(ids: (string | null | undefined)[]): Promise<string | undefined> {
  const errors = [];
  for (const id of ids) if (id) errors.push(await pushEvent(id));
  const e = errors.find(Boolean);
  return e ? `Saved in Kudu, but Google Calendar was not updated: ${e}` : undefined;
}

/** Adds or changes an event from the calendar page. Job cards are changed on the job card (or moved with moveCalendarItem). */
export async function saveCalendarEvent(raw: CalendarEventInput): Promise<CalendarResult> {
  await requirePermission("calendar.edit");
  const db = await tenantDb();
  const p = eventInput.safeParse(raw);
  if (!p.success) return { ok: false, error: "Some details are not valid: " + p.error.issues.map((i) => i.path.join(".")).join(", ") };
  const v = p.data;
  const start = new Date(v.start);
  let end = new Date(v.end);
  if (end <= start) end = new Date(start.getTime() + (v.allDay ? DAY_MS : 3_600_000));
  if (v.customerId && !(await db.customer.findUnique({ where: { id: v.customerId }, select: { id: true } }))) return { ok: false, error: "That customer no longer exists." };
  if (v.assignedToId && !(await db.user.findUnique({ where: { id: v.assignedToId }, select: { id: true } }))) return { ok: false, error: "That person is not a user in Kudu." };
  const data = {
    title: v.title || "(no title)",
    description: v.description,
    location: v.location,
    // Coordinates only with an address: a cleared location drops its map link too.
    ...mapPoint(v.location, v.locationLat, v.locationLng, v.locationPlaceId),
    start,
    end,
    allDay: v.allDay,
    customerId: v.customerId,
    assignedToId: v.assignedToId,
    color: v.color,
    repeat: v.repeat,
    repeatInterval: v.repeatInterval,
    repeatDays: v.repeat === "WEEKLY" ? v.repeatDays : [],
    repeatUntil: v.repeat && v.repeatUntil ? new Date(`${v.repeatUntil}T00:00:00Z`) : null,
    repeatCount: v.repeat && !v.repeatUntil ? v.repeatCount : null,
  };

  if (!v.id) {
    const ev = await db.calendarEvent.create({ data });
    revalidatePath("/calendar");
    return { ok: true, id: ev.id, warning: await googleWarning([ev.id]) };
  }
  const before = await db.calendarEvent.findUnique({ where: { id: v.id } });
  if (!before) return { ok: false, error: "That event was deleted." };
  if (before.jobCardId) return { ok: false, error: "Change a job card's details on the job card itself." };

  const occ = v.occurrenceStart ? new Date(v.occurrenceStart) : null;
  // "This and following" from the first occurrence is the whole series.
  const scope = v.scope === "following" && occ && occ.getTime() <= before.start.getTime() ? "all" : v.scope;
  if (before.repeat && occ && scope !== "all") {
    if (scope === "this") {
      // Take this occurrence out of the series and keep it as its own event.
      await db.calendarEvent.update({ where: { id: before.id }, data: { exdates: { push: occ } } });
      const one = await db.calendarEvent.create({ data: { ...data, repeat: "", repeatDays: [], repeatUntil: null, repeatCount: null, seriesId: before.id } });
      revalidatePath("/calendar");
      return { ok: true, id: one.id, warning: await googleWarning([before.id, one.id]) };
    }
    // This and following: end the old series the day before, start a new one here.
    await db.calendarEvent.update({ where: { id: before.id }, data: { repeatUntil: dayBefore(occ), repeatCount: null } });
    const next = await db.calendarEvent.create({ data: { ...data, seriesId: before.id } });
    revalidatePath("/calendar");
    return { ok: true, id: next.id, warning: await googleWarning([before.id, next.id]) };
  }
  // The whole series (or a one-off event): a time change on an occurrence shifts the series by the same amount.
  const shift = before.repeat && occ ? start.getTime() - occ.getTime() : 0;
  const seriesData = before.repeat && occ ? { ...data, start: new Date(before.start.getTime() + shift), end: new Date(before.start.getTime() + shift + (end.getTime() - start.getTime())), exdates: shift ? [] : before.exdates } : data;
  await db.calendarEvent.update({ where: { id: before.id }, data: seriesData });
  revalidatePath("/calendar");
  return { ok: true, id: before.id, warning: await googleWarning([before.id]) };
}

/** Drag and drop: new start and end for an event, an occurrence or a job card. */
export async function moveCalendarItem(raw: { eventId: string; start: string; end: string; allDay: boolean; scope?: "this" | "following" | "all"; occurrenceStart?: string }): Promise<CalendarResult> {
  const user = await requirePermission("calendar.edit");
  const db = await tenantDb();
  const ev = await db.calendarEvent.findUnique({ where: { id: String(raw.eventId) } });
  if (!ev) return { ok: false, error: "That event was deleted." };
  const start = new Date(raw.start);
  const end = new Date(raw.end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return { ok: false, error: "That time is not valid." };

  if (ev.jobCardId) {
    if (!can(user, "jobcards.assign")) return { ok: false, error: "You may not reschedule job cards." };
    if (raw.allDay) return { ok: false, error: "A job card needs a start time. Drop it on a time in Day or Week view." };
    const before = await db.jobCard.findUnique({ where: { id: ev.jobCardId }, select: { technicianId: true, number: true, customer: { select: { name: true } } } });
    await db.jobCard.update({ where: { id: ev.jobCardId }, data: { scheduledStart: start, scheduledEnd: end } });
    const err = await syncJobCardEvent(ev.jobCardId);
    if (before?.technicianId && before.technicianId !== user.id) {
      await notifyUsers(db, [before.technicianId], { title: `Job ${before.number} moved`, body: `${before.customer.name}, now ${fmtDateTime(start)}`, url: `/job-cards/${ev.jobCardId}` });
    }
    revalidatePath("/calendar");
    revalidatePath("/job-cards");
    return { ok: true, warning: err ? `Moved in Kudu, but Google Calendar was not updated: ${err}` : undefined };
  }
  const { id: _omit, createdAt: _c, updatedAt: _u, googleEventId: _g, googleCalendarId: _gc, googleUpdatedAt: _gu, ...rest } = ev;
  void _omit; void _c; void _u; void _g; void _gc; void _gu;
  return saveCalendarEvent({
    ...rest,
    id: ev.id,
    start: start.toISOString(),
    end: end.toISOString(),
    allDay: raw.allDay,
    repeat: ev.repeat as CalendarEventInput["repeat"],
    repeatUntil: ev.repeatUntil ? ev.repeatUntil.toISOString().slice(0, 10) : null,
    scope: raw.scope ?? "all",
    occurrenceStart: raw.occurrenceStart,
  });
}

/** Deletes an event, one occurrence, or this and the following occurrences. */
export async function deleteCalendarItem(raw: { eventId: string; scope?: "this" | "following" | "all"; occurrenceStart?: string }): Promise<CalendarResult> {
  await requirePermission("calendar.edit");
  const db = await tenantDb();
  const ev = await db.calendarEvent.findUnique({ where: { id: String(raw.eventId) } });
  if (!ev) return { ok: true };
  if (ev.jobCardId) return { ok: false, error: "Cancel or unschedule the job card on the job card itself." };
  const occ = raw.occurrenceStart ? new Date(raw.occurrenceStart) : null;
  if (ev.repeat && occ && raw.scope === "this") {
    await db.calendarEvent.update({ where: { id: ev.id }, data: { exdates: { push: occ } } });
    revalidatePath("/calendar");
    return { ok: true, warning: await googleWarning([ev.id]) };
  }
  if (ev.repeat && occ && raw.scope === "following" && occ.getTime() > ev.start.getTime()) {
    await db.calendarEvent.update({ where: { id: ev.id }, data: { repeatUntil: dayBefore(occ), repeatCount: null } });
    revalidatePath("/calendar");
    return { ok: true, warning: await googleWarning([ev.id]) };
  }
  await db.calendarEvent.delete({ where: { id: ev.id } });
  await deleteGoogleEvent(ev.googleEventId, ev.googleCalendarId);
  revalidatePath("/calendar");
  return { ok: true };
}
