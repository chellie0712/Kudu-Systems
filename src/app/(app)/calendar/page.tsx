import Link from "next/link";
import { requireUser } from "@/auth";
import { can } from "@/lib/permissions";
import { tenantDb } from "@/lib/db";
import { currentBranchId } from "@/lib/branch";
import { getSettings } from "@/lib/settings";
import { APP_TIMEZONE, dayKey } from "@/lib/format";
import { googleConfigured } from "@/lib/google";
import { syncNow } from "@/app/actions/calendar";
import { toWall, tzOffset } from "@/lib/calendar/time";
import { CalendarApp } from "@/components/calendar/CalendarApp";
import { VIEWS, type View } from "@/components/calendar/shared";

export const metadata = { title: "Calendar" };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; date?: string; month?: string; day?: string; msg?: string; err?: string }>;
}) {
  const user = await requireUser();
  const viewAll = can(user, "calendar.viewAll");
  const canEdit = can(user, "calendar.edit");
  const db = await tenantDb();
  const sp = await searchParams;
  const branchId = await currentBranchId();

  const [customers, people, settings] = await Promise.all([
    canEdit ? db.customer.findMany({ where: { archived: false, ...(branchId ? { branchId } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    viewAll ? db.user.findMany({ where: { disabled: false }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    getSettings(),
  ]);

  // Older links used ?month=YYYY-MM and ?day=YYYY-MM-DD.
  const view: View = VIEWS.some((v) => v.key === sp.view) ? (sp.view as View) : sp.day ? "day" : "month";
  const date = [sp.date, sp.day, sp.month ? `${sp.month}-01` : undefined].find((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d)) ?? dayKey(new Date());
  const offsetMin = Math.round(tzOffset(new Date(), APP_TIMEZONE) / 60000);
  const tzLabel = `GMT${offsetMin >= 0 ? "+" : "-"}${String(Math.floor(Math.abs(offsetMin) / 60)).padStart(2, "0")}${offsetMin % 60 ? `:${String(Math.abs(offsetMin) % 60).padStart(2, "0")}` : ""}`;
  const connected = googleConfigured && Boolean(settings.googleSyncUserId);

  const actions = !canEdit ? undefined : connected ? (
    <form action={syncNow}>
      <input type="hidden" name="returnTo" value={`/calendar?view=${view}&date=${date}`} />
      <button className="btn-outline rounded-full px-3" title={`Synced with Google Calendar (${settings.googleCalendarId}). Click to sync now.`}>⟳ <span className="hidden sm:inline">Sync</span></button>
    </form>
  ) : can(user, "settings.manage") ? (
    <Link href="/settings#google" className="btn-outline hidden rounded-full px-3 md:inline-flex" title="Google Calendar is not connected">Connect Google</Link>
  ) : undefined;

  return (
    <CalendarApp
      tz={APP_TIMEZONE}
      tzLabel={tzLabel}
      canEdit={canEdit}
      viewAll={viewAll}
      customers={customers}
      people={people.map((p) => ({ id: p.id, name: p.name || p.email || "" }))}
      currentUserId={user.id}
      initialView={view}
      initialDate={date}
      initialNow={toWall(Date.now(), APP_TIMEZONE)}
      actions={actions}
      heading={viewAll ? "Calendar" : "My calendar"}
      initialToast={sp.err || sp.msg || ""}
    />
  );
}
