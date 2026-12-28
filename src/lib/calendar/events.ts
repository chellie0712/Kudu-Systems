// What the calendar shows for a date range: Kudu events (repeating ones expanded into their
// occurrences), job cards, approved leave and public holidays, filtered to what the person may see.
import type { Prisma } from "@prisma/client";
import type { AppUser } from "@/auth";
import type { TenantDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { LEAVE_TYPE_LABELS, publicHolidays } from "@/lib/leave";
import { APP_TIMEZONE } from "@/lib/format";
import { CALENDARS, colorByKey, type CalendarKey } from "./colors";
import { describeRepeat, occurrences } from "./recurrence";

export type CalItem = {
  key: string; // unique per occurrence
  eventId: string | null; // null for leave and holidays
  title: string;
  start: string; // ISO
  end: string; // ISO; exclusive (all-day: midnight after the last day)
  allDay: boolean;
  calendar: CalendarKey;
  bg: string;
  text: string;
  color: string; // the event's own colour key, "" = the calendar's
  location: string;
  /** Exact spot when the location was picked from the map search. */
  locationLat: number | null;
  locationLng: number | null;
  locationPlaceId: string;
  description: string;
  customerId: string | null;
  customerName: string;
  jobCardId: string | null;
  assignedToId: string | null;
  assignedName: string;
  repeat: string;
  repeatInterval: number;
  repeatDays: number[];
  repeatUntil: string | null;
  repeatCount: number | null;
  repeatText: string;
  /** Set on an occurrence of a repeating event: the series' first start (ISO). */
  seriesStart: string | null;
  google: boolean;
  /** May change it here (details, move, delete). Job cards: move only. */
  canEdit: boolean;
  canMove: boolean;
  link: string | null;
};

const MAX_RANGE = 400 * 86_400_000;

export async function loadCalendar(db: TenantDb, user: AppUser, opts: { from: Date; to: Date; branchId: string | null; q?: string }): Promise<CalItem[]> {
  const from = opts.from;
  const to = new Date(Math.min(opts.to.getTime(), from.getTime() + MAX_RANGE));
  const all = can(user, "calendar.viewAll");
  const canEdit = can(user, "calendar.edit");
  const canMoveJobs = can(user, "jobcards.assign");
  const q = opts.q?.trim();

  const where: Prisma.CalendarEventWhereInput = {
    AND: [
      // One-off events that overlap the range, and series that started before its end and have not ended before it.
      { OR: [{ repeat: "", start: { lt: to }, end: { gt: from } }, { repeat: { not: "" }, start: { lt: to }, OR: [{ repeatUntil: null }, { repeatUntil: { gte: new Date(from.getTime() - 86_400_000) } }] }] },
      // Technicians: the jobs and appointments that are theirs.
      all ? {} : { OR: [{ jobCard: { technicianId: user.id } }, { assignedToId: user.id }] },
      // A chosen branch: its customers' events, plus events not linked to a customer.
      opts.branchId ? { OR: [{ customerId: null }, { customer: { branchId: opts.branchId } }] } : {},
      q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { location: { contains: q, mode: "insensitive" } },
              { description: { contains: q, mode: "insensitive" } },
              { customer: { name: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {},
    ],
  };
  const [events, people] = await Promise.all([
    db.calendarEvent.findMany({
      where,
      include: { customer: { select: { name: true } }, jobCard: { select: { technicianId: true, number: true } } },
      orderBy: { start: "asc" },
      take: 5000,
    }),
    db.user.findMany({ select: { id: true, name: true, email: true } }),
  ]);
  const nameOf = new Map(people.map((p) => [p.id, p.name || p.email]));
  const cal = (k: CalendarKey) => CALENDARS.find((c) => c.key === k)!;

  const items: CalItem[] = [];
  for (const e of events) {
    const calendar: CalendarKey = e.jobCardId ? "jobs" : e.customerId ? "appointments" : "other";
    const own = colorByKey(e.color);
    const assignedToId = e.jobCardId ? (e.jobCard?.technicianId ?? null) : e.assignedToId;
    const base = {
      eventId: e.id,
      title: e.title,
      allDay: e.allDay,
      calendar,
      bg: own?.bg ?? cal(calendar).bg,
      text: own?.text ?? cal(calendar).text,
      color: e.color,
      location: e.location,
      locationLat: e.locationLat,
      locationLng: e.locationLng,
      locationPlaceId: e.locationPlaceId,
      description: e.description,
      customerId: e.customerId,
      customerName: e.customer?.name ?? "",
      jobCardId: e.jobCardId,
      assignedToId,
      assignedName: assignedToId ? (nameOf.get(assignedToId) ?? "") : "",
      repeat: e.repeat,
      repeatInterval: e.repeatInterval,
      repeatDays: e.repeatDays,
      repeatUntil: e.repeatUntil?.toISOString() ?? null,
      repeatCount: e.repeatCount,
      repeatText: e.repeat ? describeRepeat(e, e.start) : "",
      google: Boolean(e.googleEventId),
      canEdit: canEdit && !e.jobCardId,
      canMove: e.jobCardId ? canMoveJobs && canEdit : canEdit,
      link: e.jobCardId ? `/job-cards/${e.jobCardId}` : null,
    };
    for (const o of occurrences(e, from, to, APP_TIMEZONE)) {
      items.push({ ...base, key: `${e.id}:${o.start.getTime()}`, start: o.start.toISOString(), end: o.end.toISOString(), seriesStart: e.repeat ? e.start.toISOString() : null });
    }
  }
  if (q) return items.sort((a, b) => a.start.localeCompare(b.start));

  // Approved leave: everyone's with "See everyone's leave", else your own.
  const leave = await db.leaveRequest.findMany({
    where: { status: "APPROVED", startDate: { lt: to }, endDate: { gte: new Date(from.getTime() - 86_400_000) }, ...(can(user, "leave.viewAll") ? {} : { userId: user.id }) },
    include: { user: { select: { name: true, email: true } } },
  });
  for (const l of leave) {
    const c = cal("leave");
    items.push({
      ...readOnly(`leave:${l.id}`, `${l.user.name || l.user.email} off${l.halfDay ? " (half day)" : ""}`, "leave", c),
      start: new Date(`${l.startDate.toISOString().slice(0, 10)}T00:00:00Z`).toISOString(),
      end: new Date(new Date(`${l.endDate.toISOString().slice(0, 10)}T00:00:00Z`).getTime() + 86_400_000).toISOString(),
      description: LEAVE_TYPE_LABELS[l.type],
      assignedToId: l.userId,
      assignedName: l.user.name || l.user.email || "",
      link: "/leave",
    });
  }
  // South African public holidays.
  for (let y = from.getUTCFullYear(); y <= to.getUTCFullYear(); y++) {
    for (const [day, name] of publicHolidays(y)) {
      const s = new Date(`${day}T00:00:00Z`);
      if (s >= to || s.getTime() + 86_400_000 <= from.getTime()) continue;
      items.push({ ...readOnly(`holiday:${day}`, name, "holidays", cal("holidays")), start: s.toISOString(), end: new Date(s.getTime() + 86_400_000).toISOString() });
    }
  }
  return items.sort((a, b) => a.start.localeCompare(b.start));
}

function readOnly(key: string, title: string, calendar: CalendarKey, c: { bg: string; text: string }): CalItem {
  return {
    key,
    eventId: null,
    title,
    start: "",
    end: "",
    allDay: true,
    calendar,
    bg: c.bg,
    text: c.text,
    color: "",
    location: "",
    locationLat: null,
    locationLng: null,
    locationPlaceId: "",
    description: "",
    customerId: null,
    customerName: "",
    jobCardId: null,
    assignedToId: null,
    assignedName: "",
    repeat: "",
    repeatInterval: 1,
    repeatDays: [],
    repeatUntil: null,
    repeatCount: null,
    repeatText: "",
    seriesStart: null,
    google: false,
    canEdit: false,
    canMove: false,
    link: null,
  };
}
