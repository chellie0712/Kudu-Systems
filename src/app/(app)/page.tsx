import Link from "next/link";
import { requireUser, type AppUser } from "@/auth";
import { can } from "@/lib/permissions";
import type { TenantDb } from "@/lib/db";
import { JobStatusBadge } from "@/components/JobStatusBadge";
import { OfflineAgent } from "@/components/OfflineAgent";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { addDays, APP_TIMEZONE, dayKey, fmtDate, fmtDateTime, money } from "@/lib/format";
import { PageHeader, SectionTitle, StatusBadge } from "@/components/ui";
import { stockOverview } from "@/lib/inventory";
import { currentBranchId, getBranches } from "@/lib/branch";
import { OPEN_STATUSES, overdueBefore } from "@/lib/queries";
import { openJobs as monitorJobs } from "@/lib/monitor";
import { escalateOverdue, myTaskCounts, OPEN_TASK } from "@/lib/tasks";
import { processDue } from "@/lib/workflows/engine";
import { retryDueLater } from "@/lib/integrations/webhooks";
import { approvalCount, approvesAnything } from "@/lib/approvalInbox";
import { byMonth, monthLabel, monthsOf, periodFrom, PRESET_LABELS, PRESETS } from "@/lib/reports";
import { loadCalendar } from "@/lib/calendar/events";
import { DAY, dayKeyOf, fromWall, toWall, wallOfKey } from "@/lib/calendar/time";
import { Funnel, SERIES, StackedBars, type Series } from "@/components/dashboard/Charts";
import { DayNav, DaySchedule } from "@/components/dashboard/DaySchedule";
import { DashboardBoard, type BoardBlock } from "@/components/dashboard/DashboardBoard";
import { readPrefs } from "@/lib/dashboard";

/** My open tasks, red when any are overdue, plus overdue tasks escalated to me. Escalates on load. */
async function TasksBanner({ db, user }: { db: TenantDb; user: AppUser }) {
  if (!can(user, "tasks.view")) return null;
  await escalateOverdue(db, await getSettings());
  // Workflows waiting out a delay that is now over (the daily job does this too).
  await processDue(db).catch(() => 0);
  await retryDueLater(db);
  const t = await myTaskCounts(db, user);
  return (
    <>
      {t.escalated > 0 && (
        <Link href="/tasks?view=escalated" className="mb-4 block rounded-lg border border-kudu-200 bg-kudu-50 p-3 text-sm font-medium text-kudu-800 hover:bg-kudu-100">
          {t.escalated} overdue task{t.escalated === 1 ? " was" : "s were"} escalated to you →
        </Link>
      )}
      {t.open > 0 && (
        <Link
          href={t.overdue ? "/tasks?view=overdue" : "/tasks"}
          className={`mb-4 block rounded-lg border p-3 text-sm font-medium ${t.overdue ? "border-kudu-200 bg-kudu-50 text-kudu-800 hover:bg-kudu-100" : "border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100"}`}
        >
          You have {t.open} open task{t.open === 1 ? "" : "s"}
          {t.overdue ? `, ${t.overdue} overdue` : ""} →
        </Link>
      )}
    </>
  );
}

type DashParams = { preset?: string; from?: string; to?: string; user?: string; day?: string; actions?: string };

type Action = { key: string; group: "sales" | "money" | "ops"; title: React.ReactNode; detail: string; href: string; cta: string; tone: string };

const ACTION_GROUPS = [
  { key: "", label: "All actions" },
  { key: "sales", label: "Sales" },
  { key: "money", label: "Money" },
  { key: "ops", label: "Operations" },
] as const;

const GROUP_ICON: Record<Action["group"], { path: string; cls: string }> = {
  sales: { path: "M4 7h16M4 12h10M4 17h7", cls: "bg-sky-50 text-sky-700" },
  money: { path: "M12 3v18M16.5 7.5c-.8-1.2-2.4-2-4.5-2-2.5 0-4 1.2-4 3s1.6 2.6 4 3.1 4 1.3 4 3.2-1.6 3.2-4.2 3.2c-2.1 0-3.7-.8-4.6-2.1", cls: "bg-kudu-50 text-kudu-700" },
  ops: { path: "M9 5h10M9 12h10M9 19h10M4.5 5h.01M4.5 12h.01M4.5 19h.01", cls: "bg-amber-50 text-amber-800" },
};

export default async function Dashboard({ searchParams }: { searchParams: Promise<DashParams> }) {
  const db = await tenantDb();
  const user = await requireUser();
  if (!can(user, "dashboard.money")) return <TechnicianHome user={user} db={db} />;
  const sp = await searchParams;
  const prefs = readPrefs((await db.user.findUnique({ where: { id: user.id }, select: { dashboardPrefs: true } }))?.dashboardPrefs);
  const show = (id: string) => !prefs.hidden.includes(id);
  const settings = await getSettings();
  const sym = settings.currencySymbol;
  const now = new Date();
  // Filter everything to the branch chosen in the header.
  const branchId = await currentBranchId();
  const ofBranch = branchId ? { customer: { branchId } } : {};
  const branchName = branchId ? (await getBranches()).find((b) => b.id === branchId)?.name : null;

  // Insights filters: period, and (for people who see everyone's work) one staff member.
  const period = periodFrom(sp, now);
  const seeAll = can(user, "tasks.viewAll") || can(user, "jobcards.viewAll") || can(user, "calendar.viewAll");
  const staff = seeAll ? await db.user.findMany({ where: { disabled: false }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }) : [];
  const person = seeAll ? (staff.find((s) => s.id === sp.user) ?? null) : null;
  const personName = person ? person.name || person.email || "" : "";
  const href = (over: Partial<DashParams>, hash = "") => {
    const q = new URLSearchParams();
    const merged = { preset: sp.preset, from: sp.from, to: sp.to, user: sp.user, day: sp.day, actions: sp.actions, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) q.set(k, v);
    const s = q.toString();
    return `/${s ? `?${s}` : ""}${hash}`;
  };

  // The schedule column: one day, today unless ?day= says otherwise.
  const todayKey = dayKey(now);
  const dayK = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : todayKey;
  const dayWall = wallOfKey(dayK);
  const dayFrom = fromWall(dayWall, APP_TIMEZONE);
  const dayTo = fromWall(dayWall + DAY, APP_TIMEZONE);
  const dayTitle = new Date(dayWall).toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

  const myOpen = { assignedToId: user.id, status: { in: OPEN_TASK } };
  const [customerCount, openQuotes, openJobs, unpaid, upcoming, recentQuotes, overdue, myTasks, dayItems, dayTasks] = await Promise.all([
    db.customer.count({ where: { archived: false, ...(branchId ? { branchId } : {}) } }),
    db.quotation.aggregate({ where: { status: { in: ["DRAFT", "SENT"] }, ...ofBranch }, _count: true, _sum: { total: true } }),
    db.jobCard.count({ where: { status: { in: ["SCHEDULED", "IN_PROGRESS"] }, ...ofBranch } }),
    db.invoice.findMany({ where: { status: { in: ["SENT", "PARTIALLY_PAID"] }, ...ofBranch }, select: { total: true, amountPaid: true, dueDate: true } }),
    db.calendarEvent.findMany({
      where: { end: { gte: now }, start: { lte: addDays(now, 14) }, ...(branchId ? { OR: [{ customerId: null }, { customer: { branchId } }] } : {}) },
      include: { customer: { select: { id: true, name: true } } },
      orderBy: { start: "asc" },
      take: 8,
    }),
    db.quotation.findMany({ where: ofBranch, include: { customer: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 6 }),
    db.invoice.findMany({
      where: { status: { in: ["SENT", "PARTIALLY_PAID"] }, dueDate: { lt: now }, ...ofBranch },
      include: { customer: { select: { name: true } } },
      orderBy: { dueDate: "asc" },
      take: 6,
    }),
    can(user, "tasks.view") ? db.task.findMany({ where: myOpen, select: { priority: true, dueAt: true, category: true } }) : Promise.resolve([]),
    (show("schedule") ? loadCalendar(db, user, { from: dayFrom, to: dayTo, branchId }) : Promise.resolve([])).then((items) => (person ? items.filter((i) => i.assignedToId === person.id || i.calendar === "holidays") : items)),
    can(user, "tasks.view")
      ? db.task.count({ where: { status: { in: OPEN_TASK }, dueAt: { gte: dayFrom, lt: dayTo }, assignedToId: person ? person.id : user.id } })
      : Promise.resolve(0),
  ]);
  const outstanding = unpaid.reduce((s, i) => s + i.total - i.amountPaid, 0);
  const overdueTotal = unpaid.filter((i) => i.dueDate < now).reduce((s, i) => s + i.total - i.amountPaid, 0);

  // ---- Your tasks (HubSpot-style counts) ----
  const endOfToday = fromWall(wallOfKey(todayKey) + DAY, APP_TIMEZONE);
  const taskStats = {
    high: myTasks.filter((t) => t.priority === "HIGH" || t.priority === "URGENT").length,
    all: myTasks.length,
    overdue: myTasks.filter((t) => t.dueAt && t.dueAt < now).length,
    today: myTasks.filter((t) => t.dueAt && t.dueAt >= now && t.dueAt < endOfToday).length,
  };
  const byCategory = new Map<string, number>();
  for (const t of myTasks) byCategory.set(t.category || "Other", (byCategory.get(t.category || "Other") ?? 0) + 1);
  const categories = [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

  // ---- Next actions (HubSpot "guided actions"), built from what needs someone now ----
  if (can(user, "tasks.view")) {
    await escalateOverdue(db, settings);
    await processDue(db).catch(() => 0);
    await retryDueLater(db);
  }
  const taskCounts = can(user, "tasks.view") ? await myTaskCounts(db, user) : { escalated: 0 };
  const awaitingApproval = approvesAnything(user) ? await approvalCount(db, user, settings) : 0;
  const queryCounts = can(user, "queries.view")
    ? await Promise.all([
        db.query.count({ where: { status: { in: OPEN_STATUSES }, ...ofBranch } }),
        db.query.count({ where: { status: { in: OPEN_STATUSES }, dueAt: { lt: overdueBefore(now) }, ...ofBranch } }),
      ])
    : null;
  const canQuotes = can(user, "quotations.view");
  const [acceptedOnline, staleQuotes, unbilledJobs] = await Promise.all([
    canQuotes
      ? db.quotation.findMany({
          where: { response: "ACCEPTED", status: "ACCEPTED", respondedAt: { gte: addDays(now, -60) }, jobCards: { none: {} }, invoices: { none: {} }, ...ofBranch },
          include: { customer: { select: { name: true } } },
          orderBy: { respondedAt: "asc" },
          take: 3,
        })
      : Promise.resolve([]),
    canQuotes
      ? db.quotation.findMany({
          where: { status: "SENT", response: "", issueDate: { lt: addDays(now, -7) }, validUntil: { gte: now }, ...ofBranch },
          include: { customer: { select: { name: true } } },
          orderBy: { issueDate: "asc" },
          take: 3,
        })
      : Promise.resolve([]),
    can(user, "invoices.view")
      ? db.jobCard.findMany({
          where: { status: "COMPLETED", invoices: { none: {} }, updatedAt: { gte: addDays(now, -60) }, ...ofBranch },
          include: { customer: { select: { name: true } } },
          orderBy: { updatedAt: "asc" },
          take: 3,
        })
      : Promise.resolve([]),
  ]);
  const stuckJobs = can(user, "reports.view") && can(user, "jobcards.viewAll") ? (await monitorJobs(db, settings, branchId, now)).filter((j) => j.stuck).length : 0;
  const lowStock = can(user, "inventory.view") ? (await stockOverview(db)).filter((i) => i.low) : [];

  const actions: Action[] = [];
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  if (awaitingApproval > 0)
    actions.push({ key: "approvals", group: "ops", title: <>{awaitingApproval} {plural(awaitingApproval, "item is", "items are")} waiting for <b>your approval</b></>, detail: "Quotes, invoices, purchase orders, claims or leave.", href: "/approvals", cta: "Review", tone: "amber" });
  if (taskCounts.escalated > 0)
    actions.push({ key: "escalated", group: "ops", title: <>{taskCounts.escalated} overdue {plural(taskCounts.escalated, "task was", "tasks were")} <b>escalated</b> to you</>, detail: "Someone missed the deadline on these.", href: "/tasks?view=escalated", cta: "Open tasks", tone: "kudu" });
  for (const q of acceptedOnline)
    actions.push({ key: `acc-${q.id}`, group: "sales", title: <>Book the job for <b>{q.number}</b>, accepted online by {q.customer.name}</>, detail: `Accepted ${q.respondedAt ? fmtDate(q.respondedAt) : ""} · ${money(q.total, sym)} · no job card or invoice yet.`, href: `/quotations/${q.id}`, cta: "Book job", tone: "emerald" });
  for (const q of staleQuotes)
    actions.push({ key: `stale-${q.id}`, group: "sales", title: <>Follow up on <b>{q.number}</b> sent to {q.customer.name}</>, detail: `Sent ${fmtDate(q.issueDate)} with no answer yet · ${money(q.total, sym)} · valid until ${fmtDate(q.validUntil)}.`, href: `/quotations/${q.id}`, cta: "Follow up", tone: "sky" });
  for (const j of unbilledJobs)
    actions.push({ key: `bill-${j.id}`, group: "money", title: <>Invoice completed job <b>{j.number}</b> for {j.customer.name}</>, detail: `Completed, but no invoice has been made from it.`, href: `/job-cards/${j.id}`, cta: "Invoice", tone: "kudu" });
  if (overdue.length > 0)
    actions.push({ key: "overdue", group: "money", title: <>Chase <b>{money(overdueTotal, sym)}</b> in overdue invoices</>, detail: `Oldest: ${overdue[0].number} for ${overdue[0].customer.name}, due ${fmtDate(overdue[0].dueDate)}.`, href: "/invoices?status=OVERDUE", cta: "Chase payment", tone: "kudu" });
  if (stuckJobs > 0)
    actions.push({ key: "stuck", group: "ops", title: <>{stuckJobs} {plural(stuckJobs, "job looks", "jobs look")} <b>stuck</b></>, detail: "They have sat in one status longer than usual.", href: "/monitor#stuck", cta: "See monitor", tone: "kudu" });
  if (queryCounts && queryCounts[0] > 0)
    actions.push({ key: "queries", group: "ops", title: <>{queryCounts[0]} open customer {plural(queryCounts[0], "query", "queries")}{queryCounts[1] > 0 && <>, <b>{queryCounts[1]} overdue</b></>}</>, detail: "Customers waiting for an answer.", href: queryCounts[1] > 0 ? "/queries?view=overdue" : "/queries?view=open", cta: "Answer", tone: "sky" });
  if (lowStock.length > 0)
    actions.push({ key: "stock", group: "ops", title: <><b>Low stock</b> on {lowStock.length} {plural(lowStock.length, "item", "items")}</>, detail: lowStock.slice(0, 4).map((i) => i.name).join(", ") + (lowStock.length > 4 ? ` and ${lowStock.length - 4} more` : ""), href: "/inventory?show=low", cta: "Reorder", tone: "amber" });
  const actionGroup = ACTION_GROUPS.some((g) => g.key === sp.actions) ? (sp.actions as Action["group"]) : "";
  const shownActions = actionGroup ? actions.filter((a) => a.group === actionGroup) : actions;

  // ---- Insights (Pipedrive-style charts) ----
  const inPeriod = { gte: period.from, lt: period.to };
  const months = monthsOf(period);
  const cols = months.map((m) => ({ key: m, label: months.length <= 12 ? monthLabel(m).split(" ")[0] : monthLabel(m), tip: monthLabel(m) }));
  const canInvoices = can(user, "invoices.view");
  const jobsAll = can(user, "jobcards.viewAll");
  const jobOwner = person ? { technicianId: person.id } : jobsAll ? {} : { technicianId: user.id };
  const taskOwner = person ? { assignedToId: person.id } : can(user, "tasks.viewAll") ? {} : { assignedToId: user.id };
  const [pQuotes, pInvoices, pJobs, pTasks, pCustomers] = await Promise.all([
    canQuotes && (show("chart-quotes") || show("chart-conversion"))
      ? db.quotation.findMany({ where: { issueDate: inPeriod, ...ofBranch }, select: { status: true, issueDate: true, _count: { select: { jobCards: true, invoices: true } } } })
      : Promise.resolve([]),
    canInvoices && show("chart-revenue")
      ? db.invoice.findMany({ where: { issueDate: inPeriod, status: { notIn: ["DRAFT", "CANCELLED"] }, ...ofBranch }, select: { issueDate: true, total: true, amountPaid: true } })
      : Promise.resolve([]),
    show("chart-jobs")
      ? db.jobCard.findMany({
          where: { ...ofBranch, ...jobOwner, status: { not: "CANCELLED" }, OR: [{ scheduledStart: inPeriod }, { scheduledStart: null, createdAt: inPeriod }] },
          select: { status: true, scheduledStart: true, createdAt: true },
        })
      : Promise.resolve([]),
    can(user, "tasks.view") && show("chart-tasks")
      ? db.task.findMany({
          where: { ...taskOwner, status: { not: "CANCELLED" }, OR: [{ dueAt: inPeriod }, { dueAt: null, createdAt: inPeriod }] },
          select: { status: true, priority: true },
        })
      : Promise.resolve([]),
    can(user, "customers.view") && show("chart-customers")
      ? db.customer.findMany({ where: { createdAt: inPeriod, ...(branchId ? { branchId } : {}) }, select: { createdAt: true } })
      : Promise.resolve([]),
  ]);
  const one = () => 1;
  const quoteSeries: Series[] = [
    { label: "Draft", colour: SERIES.grey, values: byMonth(pQuotes.filter((q) => q.status === "DRAFT"), (q) => q.issueDate, one) },
    { label: "Sent", colour: SERIES.blue, values: byMonth(pQuotes.filter((q) => q.status === "SENT"), (q) => q.issueDate, one) },
    { label: "Accepted", colour: SERIES.green, values: byMonth(pQuotes.filter((q) => q.status === "ACCEPTED"), (q) => q.issueDate, one) },
    { label: "Declined or expired", colour: SERIES.crimson, values: byMonth(pQuotes.filter((q) => q.status === "DECLINED" || q.status === "EXPIRED"), (q) => q.issueDate, one) },
  ];
  const sentQ = pQuotes.filter((q) => q.status !== "DRAFT");
  const wonQ = pQuotes.filter((q) => q.status === "ACCEPTED");
  const decided = pQuotes.filter((q) => ["ACCEPTED", "DECLINED", "EXPIRED"].includes(q.status)).length;
  const winRate = decided ? Math.round((wonQ.length / decided) * 100) : null;
  const bookedQ = wonQ.filter((q) => q._count.jobCards + q._count.invoices > 0);
  const paidSeries: Series[] = [
    { label: "Paid", colour: SERIES.green, values: byMonth(pInvoices, (i) => i.issueDate, (i) => Math.min(i.amountPaid, i.total)) },
    { label: "Still owing", colour: SERIES.crimson, values: byMonth(pInvoices, (i) => i.issueDate, (i) => Math.max(0, i.total - i.amountPaid)) },
  ];
  const invoicedTotal = pInvoices.reduce((s, i) => s + i.total, 0);
  const jobDate = (j: { scheduledStart: Date | null; createdAt: Date }) => j.scheduledStart ?? j.createdAt;
  const jobSeries: Series[] = [
    { label: "Completed", colour: SERIES.green, values: byMonth(pJobs.filter((j) => j.status === "COMPLETED"), jobDate, one) },
    { label: "Still open", colour: SERIES.blue, values: byMonth(pJobs.filter((j) => j.status !== "COMPLETED"), jobDate, one) },
  ];
  const taskCols = [{ key: "done", label: "Done" }, { key: "todo", label: "To do" }];
  const taskBy = (pr: string[]) => {
    const m = new Map<string, number>();
    for (const t of pTasks) if (pr.includes(t.priority)) { const k = t.status === "DONE" ? "done" : "todo"; m.set(k, (m.get(k) ?? 0) + 1); }
    return m;
  };
  const taskSeries: Series[] = [
    { label: "Low", colour: SERIES.grey, values: taskBy(["LOW"]) },
    { label: "Normal", colour: SERIES.blue, values: taskBy(["NORMAL"]) },
    { label: "High or urgent", colour: SERIES.crimson, values: taskBy(["HIGH", "URGENT"]) },
  ];
  const tasksDone = pTasks.filter((t) => t.status === "DONE").length;
  const meta = (...bits: (string | false | null | undefined)[]) => [period.label, ...bits].filter(Boolean).join(" · ");
  const fmtMoney = (n: number) => money(n, sym).replace(/[.,]\d\d$/, "");

  const stats = [
    { label: "Active customers", value: String(customerCount), href: "/customers" },
    { label: "Open quotations", value: `${openQuotes._count} · ${money(openQuotes._sum.total ?? 0, sym)}`, href: "/quotations?status=SENT" },
    { label: "Open job cards", value: String(openJobs), href: "/job-cards?status=SCHEDULED" },
    { label: "Outstanding", value: money(outstanding, sym), sub: overdueTotal ? `${money(overdueTotal, sym)} overdue` : undefined, href: "/invoices?status=OVERDUE" },
  ];
  const headline = (text?: string) => (text ? <span className="text-[13px] font-semibold tabular-nums text-charcoal-800">{text}</span> : undefined);
  const smallLink = (to: string, text: string) => <Link href={to} className="text-[12px] font-medium text-kudu-600 hover:underline">{text}</Link>;

  // Every block the user may see, in the standard order. A hidden block gets no body (its data is skipped).
  const all: (BoardBlock & { allowed: boolean })[] = [
    {
      id: "figures",
      title: "Key figures",
      area: "top",
      allowed: true,
      body: (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {stats.map((s) => (
            <Link key={s.label} href={s.href} className="group relative overflow-hidden rounded-lg border border-charcoal-100 px-3 py-2.5 transition-shadow hover:shadow-md">
              <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-kudu-600 to-kudu-400 opacity-80" aria-hidden />
              <div className="flex items-center justify-between text-xs font-medium text-charcoal-500">
                {s.label}
                <span className="text-charcoal-300 transition-colors group-hover:text-kudu-600" aria-hidden>→</span>
              </div>
              <div className="mt-1 text-lg leading-tight font-semibold tracking-tight text-charcoal-900 tabular-nums">{s.value}</div>
              {s.sub && <div className="mt-0.5 text-[13px] font-medium text-kudu-600">{s.sub}</div>}
            </Link>
          ))}
        </div>
      ),
    },
    {
      id: "tasks",
      title: "Your tasks",
      area: "main",
      allowed: can(user, "tasks.view"),
      extra: smallLink("/tasks/new", "+ New task"),
      body: (
        <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-2 sm:gap-x-6">
            {[
              { label: "High priority", value: taskStats.high, href: "/tasks?view=mine", red: false },
              { label: "All open", value: taskStats.all, href: "/tasks?view=mine", red: false },
              { label: "Overdue", value: taskStats.overdue, href: "/tasks?view=overdue", red: taskStats.overdue > 0 },
              { label: "Due today", value: taskStats.today, href: "/tasks?view=mine", red: false },
            ].map((t) => (
              <Link key={t.label} href={t.href} className="group text-center sm:text-left">
                <div className="text-[10px] font-semibold tracking-wide text-charcoal-500 uppercase">{t.label}</div>
                <div className={`text-2xl leading-tight font-semibold tabular-nums underline-offset-4 group-hover:underline ${t.red ? "text-kudu-600" : "text-charcoal-900"}`}>{t.value}</div>
              </Link>
            ))}
          </div>
          <div className="min-w-0 border-charcoal-100 sm:border-l sm:pl-5">
            <div className="mb-1 text-[10px] font-semibold tracking-wide text-charcoal-500 uppercase">By type</div>
            {categories.length === 0 ? (
              <p className="text-[13px] text-charcoal-500">No open tasks. 👍</p>
            ) : (
              <ul className="text-[13px]">
                {categories.map(([c, n]) => (
                  <li key={c}>
                    <Link href={`/tasks?view=mine&q=${encodeURIComponent(c === "Other" ? "" : c)}`} className="flex items-center justify-between gap-2 rounded px-1 py-1 hover:bg-charcoal-50 hover:text-kudu-700">
                      <span className="truncate">{c}</span>
                      <span className="rounded-full bg-charcoal-100 px-1.5 text-[11px] font-semibold tabular-nums text-charcoal-700">{n}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ),
    },
    {
      id: "actions",
      title: "Next actions",
      area: "main",
      allowed: true,
      flush: true,
      body: (
        <>
          <div className="flex flex-wrap gap-1.5 px-4 pb-2">
            {ACTION_GROUPS.map((g) => {
              const n = g.key ? actions.filter((a) => a.group === g.key).length : actions.length;
              const on = actionGroup === g.key;
              return (
                <Link
                  key={g.key || "all"}
                  href={href({ actions: g.key || undefined }, "#actions")}
                  scroll={false}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium ring-1 ring-inset ${on ? "bg-charcoal-800 text-white ring-charcoal-800" : "bg-white text-charcoal-600 ring-charcoal-200 hover:text-kudu-700"}`}
                >
                  {g.label}
                  <span className={`tabular-nums ${on ? "text-charcoal-200" : "text-charcoal-400"}`}>{n}</span>
                </Link>
              );
            })}
          </div>
          <ul id="actions" className="divide-y divide-charcoal-100 border-t border-charcoal-100">
            {shownActions.length === 0 ? (
              <li className="px-4 py-6 text-center text-[13px] text-charcoal-500">Nothing needs you right now. 👍</li>
            ) : (
              shownActions.map((a) => (
                <li key={a.key} className="flex items-start gap-3 px-4 py-2.5">
                  <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${GROUP_ICON[a.group].cls}`} aria-hidden>
                    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d={GROUP_ICON[a.group].path} /></svg>
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] text-charcoal-800 [&_b]:font-semibold">{a.title}</div>
                    <div className="truncate text-[12px] text-charcoal-500">{a.detail}</div>
                  </div>
                  <Link href={a.href} className="btn-outline shrink-0 px-2.5 py-1 text-[12px]">{a.cta}</Link>
                </li>
              ))
            )}
          </ul>
        </>
      ),
    },
    {
      id: "overdue",
      title: "Overdue invoices",
      area: "main",
      allowed: can(user, "invoices.view"),
      extra: overdue.length ? headline(money(overdueTotal, sym)) : undefined,
      body:
        overdue.length === 0 ? (
          <p className="text-[13px] text-charcoal-500">None. 👍</p>
        ) : (
          <ul className="divide-y divide-charcoal-100 text-[13px]">
            {overdue.map((i) => (
              <li key={i.id} className="flex justify-between gap-3 py-1.5">
                <div className="min-w-0 truncate">
                  <Link href={`/invoices/${i.id}`} className="font-medium text-kudu-600 hover:underline">{i.number}</Link>
                  <span className="ml-2">{i.customer.name}</span>
                  <span className="ml-2 text-charcoal-500">· due {fmtDate(i.dueDate)}</span>
                </div>
                <span className="shrink-0 font-semibold tabular-nums">{money(i.total - i.amountPaid, sym)}</span>
              </li>
            ))}
          </ul>
        ),
    },
    {
      id: "quotes",
      title: "Recent quotations",
      area: "main",
      allowed: canQuotes,
      extra: smallLink("/quotations", "All quotations →"),
      body:
        recentQuotes.length === 0 ? (
          <p className="text-[13px] text-charcoal-500">No quotations yet.</p>
        ) : (
          <ul className="divide-y divide-charcoal-100 text-[13px]">
            {recentQuotes.map((q) => (
              <li key={q.id} className="flex items-center justify-between gap-3 py-1.5">
                <div className="min-w-0 truncate">
                  <Link href={`/quotations/${q.id}`} className="font-medium text-kudu-600 hover:underline">{q.number}</Link>
                  <span className="ml-2">{q.customer.name}</span>
                  {q.title && <span className="ml-2 text-charcoal-500">· {q.title}</span>}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <StatusBadge status={q.status} />
                  <span className="tabular-nums">{money(q.total, sym)}</span>
                </div>
              </li>
            ))}
          </ul>
        ),
    },
    {
      id: "schedule",
      name: "Day schedule",
      title: `${dayK === todayKey ? "Today · " : ""}${dayTitle}`,
      area: "side",
      allowed: true,
      meta: personName || undefined,
      flush: true,
      extra: <DayNav prevHref={href({ day: dayKeyOf(dayWall - DAY) })} nextHref={href({ day: dayKeyOf(dayWall + DAY) })} todayHref={href({ day: undefined })} isToday={dayK === todayKey} />,
      body: (
        <DaySchedule
          items={dayItems}
          dayStartWall={dayWall}
          nowWall={toWall(now, APP_TIMEZONE)}
          isToday={dayK === todayKey}
          tasksDue={dayTasks}
          tasksHref={person ? "/tasks?view=team" : "/tasks?view=mine"}
        />
      ),
    },
    {
      id: "upcoming",
      title: "Coming up",
      area: "side",
      allowed: true,
      meta: "Next 14 days",
      extra: smallLink("/calendar", "Calendar →"),
      body:
        upcoming.length === 0 ? (
          <p className="text-[13px] text-charcoal-500">Nothing in the next 14 days.</p>
        ) : (
          <ul className="divide-y divide-charcoal-100 text-[13px]">
            {upcoming.map((e) => (
              <li key={e.id} className="flex justify-between gap-3 py-1.5">
                <div className="min-w-0">
                  <Link href={e.jobCardId ? `/job-cards/${e.jobCardId}` : `/calendar/${e.id}`} className="block truncate font-medium hover:text-kudu-600">{e.title}</Link>
                  {e.customer && <div className="truncate text-xs text-charcoal-500">{e.customer.name}</div>}
                </div>
                <span className="shrink-0 text-[12px] text-charcoal-500">{e.allDay ? fmtDate(e.start) : fmtDateTime(e.start)}</span>
              </li>
            ))}
          </ul>
        ),
    },
    {
      id: "chart-quotes",
      title: "Quotation progress",
      area: "insights",
      allowed: canQuotes,
      meta: meta("By issue date"),
      extra: headline(`${pQuotes.length} quotes`),
      body: <StackedBars title="Quotation progress" cols={cols} series={quoteSeries} />,
    },
    {
      id: "chart-conversion",
      title: "Quotation conversion",
      area: "insights",
      allowed: canQuotes,
      meta: meta("Created → booked"),
      extra: headline(winRate === null ? undefined : `Win rate ${winRate}%`),
      body: (
        <Funnel
          steps={[
            { label: "Created", value: pQuotes.length, href: "/quotations" },
            { label: "Sent to customer", value: sentQ.length, href: "/quotations?status=SENT" },
            { label: "Accepted", value: wonQ.length, href: "/quotations?status=ACCEPTED" },
            { label: "Job card or invoice made", value: bookedQ.length },
          ]}
        />
      ),
    },
    {
      id: "chart-revenue",
      title: "Invoiced revenue",
      area: "insights",
      allowed: canInvoices,
      meta: meta("Incl. VAT"),
      extra: headline(fmtMoney(invoicedTotal)),
      body: <StackedBars title="Invoiced revenue" cols={cols} series={paidSeries} format={fmtMoney} />,
    },
    {
      id: "chart-jobs",
      title: "Job cards",
      area: "insights",
      allowed: true,
      meta: meta(personName || (jobsAll ? "" : "Yours"), "By booked date"),
      extra: headline(`${pJobs.length} jobs`),
      body: <StackedBars title="Job cards" cols={cols} series={jobSeries} />,
    },
    {
      id: "chart-tasks",
      title: "Tasks done",
      area: "insights",
      allowed: can(user, "tasks.view"),
      meta: meta(personName || (can(user, "tasks.viewAll") ? "Everyone" : "Yours"), "By due date"),
      extra: headline(pTasks.length ? `${Math.round((tasksDone / pTasks.length) * 100)}% done` : undefined),
      body: <StackedBars title="Tasks done" cols={taskCols} series={taskSeries} />,
    },
    {
      id: "chart-customers",
      title: "New customers",
      area: "insights",
      allowed: can(user, "customers.view"),
      meta: meta(),
      extra: headline(String(pCustomers.length)),
      body: <StackedBars title="New customers" cols={cols} series={[{ label: "New customers", colour: "#9b1530", values: byMonth(pCustomers, (c) => c.createdAt, one) }]} />,
    },
  ];
  const blocks: BoardBlock[] = all.filter((b) => b.allowed).map((b) => ({ id: b.id, title: b.title, name: b.name, area: b.area, meta: b.meta, extra: b.extra, flush: b.flush, body: show(b.id) ? b.body : null }));

  return (
    <DashboardBoard
      title={`Welcome, ${user.name.split(" ")[0]}`}
      subtitle={[fmtDate(now), branchName && `${branchName} branch`].filter(Boolean).join(" · ")}
      actions={
        <>
          <Link href="/customers/new" className="btn-outline">+ Customer</Link>
          <Link href="/quotations/new" className="btn-primary">+ Quotation</Link>
        </>
      }
      blocks={blocks}
      initial={prefs}
      insightsHeader={
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-sm font-semibold text-charcoal-900">Insights</h2>
            <div className="flex flex-wrap gap-1">
              {PRESETS.map((k) => (
                <Link
                  key={k}
                  href={href({ preset: k, from: undefined, to: undefined }, "#insights")}
                  scroll={false}
                  className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium ${period.label === PRESET_LABELS[k] ? "bg-charcoal-800 text-white" : "bg-white text-charcoal-600 ring-1 ring-charcoal-200 hover:text-kudu-600"}`}
                >
                  {PRESET_LABELS[k]}
                </Link>
              ))}
            </div>
            {seeAll && (
              <form action="/" className="flex items-center gap-1">
                {sp.preset && <input type="hidden" name="preset" value={sp.preset} />}
                {sp.from && <input type="hidden" name="from" value={sp.from} />}
                {sp.to && <input type="hidden" name="to" value={sp.to} />}
                {sp.day && <input type="hidden" name="day" value={sp.day} />}
                <select name="user" defaultValue={person?.id ?? ""} className="input w-44 py-1 text-[12px]" aria-label="Staff member">
                  <option value="">Everyone</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>{s.name || s.email}</option>
                  ))}
                </select>
                <button className="btn-dark py-1 text-[12px]">Show</button>
              </form>
            )}
          </div>
          {person && <p className="-mt-1 mb-3 text-[12px] text-charcoal-500">Showing {personName}&apos;s jobs, tasks and schedule. Quotes, invoices and customers have no owner, so they show the whole {branchName ? "branch" : "company"}.</p>}
        </>
      }
    />
  );
}

/** A technician's home page: their open jobs, soonest first. No prices. */
async function TechnicianHome({ user, db }: { user: AppUser; db: TenantDb }) {
  const now = new Date();
  const [open, done] = await Promise.all([
    db.jobCard.findMany({
      where: { technicianId: user.id, status: { in: ["SCHEDULED", "IN_PROGRESS"] } },
      include: { customer: { select: { id: true, name: true } }, customStatus: { select: { name: true, colour: true } } },
      orderBy: [{ scheduledStart: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 50,
    }),
    db.jobCard.count({ where: { technicianId: user.id, status: "COMPLETED", updatedAt: { gte: addDays(now, -7) } } }),
  ]);
  return (
    <div>
      <PageHeader
        title={`Welcome, ${user.name.split(" ")[0]}`}
        subtitle={fmtDate(now)}
        actions={<Link href="/calendar" className="btn-outline">My calendar</Link>}
      />
      <TasksBanner db={db} user={user} />
      <div className="mb-5 grid grid-cols-2 gap-3">
        <Link href="/job-cards" className="card relative overflow-hidden px-4 py-3.5 hover:shadow-md">
          <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-kudu-600 to-kudu-400 opacity-80" aria-hidden />
          <div className="text-xs font-medium text-charcoal-500">My open jobs</div>
          <div className="mt-1 text-lg font-semibold tracking-tight text-charcoal-900 tabular-nums sm:text-xl">{open.length}</div>
        </Link>
        <Link href="/job-cards?status=COMPLETED" className="card relative overflow-hidden px-4 py-3.5 hover:shadow-md">
          <span className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-kudu-600 to-kudu-400 opacity-80" aria-hidden />
          <div className="text-xs font-medium text-charcoal-500">Completed in the last 7 days</div>
          <div className="mt-1 text-lg font-semibold tracking-tight text-charcoal-900 tabular-nums sm:text-xl">{done}</div>
        </Link>
      </div>
      <OfflineAgent />
      <SectionTitle>My open jobs</SectionTitle>
      {open.length === 0 ? (
        <div className="card p-4 text-sm text-charcoal-500">No open jobs are assigned to you.</div>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {open.map((j) => {
            const today = j.scheduledStart && dayKey(j.scheduledStart) === dayKey(now);
            const phone = j.contactNumber.replace(/[^\d+]/g, "");
            return (
              <li key={j.id} className={`card p-4 ${today ? "border-l-4 border-l-kudu-600" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={`/job-cards/${j.id}`} className="font-bold text-kudu-700 hover:underline">{j.number}</Link>
                  <JobStatusBadge status={j.status} custom={j.customStatus} />
                </div>
                <div className="mt-1 text-sm font-semibold">{j.customer.name}</div>
                <div className="text-sm text-charcoal-600">
                  {[j.scheduledStart ? `${today ? "Today " : ""}${fmtDateTime(j.scheduledStart)}` : "Not scheduled", j.jobType].filter(Boolean).join(" · ")}
                </div>
                {j.siteAddress && <div className="mt-1 text-sm whitespace-pre-line text-charcoal-700">{j.siteAddress}</div>}
                {(j.siteContact || j.contactNumber) && <div className="text-sm text-charcoal-600">{[j.siteContact, j.contactNumber].filter(Boolean).join(" · ")}</div>}
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {phone ? <a href={`tel:${phone}`} className="btn-outline py-2 text-center">Call</a> : <span className="btn-outline pointer-events-none py-2 text-center opacity-40">Call</span>}
                  {j.siteAddress ? (
                    <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(j.siteAddress)}`} target="_blank" rel="noreferrer" className="btn-outline py-2 text-center">Map</a>
                  ) : (
                    <span className="btn-outline pointer-events-none py-2 text-center opacity-40">Map</span>
                  )}
                  <Link href={`/job-cards/${j.id}/edit`} className="btn-outline py-2 text-center">Fill in</Link>
                  <Link href={`/sign/${j.id}`} className="btn-primary py-2 text-center">Sign-off</Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
