import Link from "next/link";
import type { CalItem } from "@/lib/calendar/events";
import { APP_TIMEZONE } from "@/lib/format";
import { minutesOfDay, toWall } from "@/lib/calendar/time";

const HOUR_PX = 40;

const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: APP_TIMEZONE });

/** One day as a timeline (HubSpot-style schedule column): all-day items on top, timed ones placed by the hour. */
export function DaySchedule({
  title,
  items,
  dayStartWall,
  nowWall,
  prevHref,
  nextHref,
  todayHref,
  isToday,
  tasksDue,
  tasksHref,
}: {
  title: string;
  items: CalItem[];
  dayStartWall: number;
  nowWall: number;
  prevHref: string;
  nextHref: string;
  todayHref: string;
  isToday: boolean;
  tasksDue: number;
  tasksHref: string;
}) {
  const allDay = items.filter((i) => i.allDay);
  const timed = items
    .filter((i) => !i.allDay)
    .map((i) => {
      const s = Math.max(0, Math.round((toWall(new Date(i.start), APP_TIMEZONE) - dayStartWall) / 60000));
      const e = Math.min(24 * 60, Math.round((toWall(new Date(i.end), APP_TIMEZONE) - dayStartWall) / 60000));
      return { item: i, s, e: Math.max(e, s + 20), lane: 0, lanes: 1 };
    })
    .sort((a, b) => a.s - b.s || b.e - a.e);

  // Side-by-side lanes for overlapping items, per cluster of overlaps.
  let cluster: typeof timed = [];
  let clusterEnd = -1;
  const flush = () => {
    const n = Math.max(1, ...cluster.map((c) => c.lane + 1));
    for (const c of cluster) c.lanes = n;
    cluster = [];
  };
  for (const t of timed) {
    if (t.s >= clusterEnd) flush();
    const used = new Set(cluster.filter((c) => c.e > t.s).map((c) => c.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    t.lane = lane;
    cluster.push(t);
    clusterEnd = Math.max(clusterEnd, t.e);
  }
  flush();

  // Working day 07:00–18:00, stretched to fit anything earlier or later.
  const firstHour = Math.min(7, ...timed.map((t) => Math.floor(t.s / 60)));
  const lastHour = Math.max(18, ...timed.map((t) => Math.ceil(t.e / 60)));
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const nowMin = isToday ? minutesOfDay(nowWall) : -1;

  return (
    <div className="card flex flex-col p-0">
      <div className="flex items-center justify-between gap-2 border-b border-charcoal-100 px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-charcoal-900">{title}</div>
          {!isToday && (
            <Link href={todayHref} className="text-[11px] font-medium text-kudu-600 hover:underline">Back to today</Link>
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          <Link href={prevHref} className="btn-outline px-2 py-1" aria-label="Previous day">‹</Link>
          <Link href={nextHref} className="btn-outline px-2 py-1" aria-label="Next day">›</Link>
        </div>
      </div>
      <div className="space-y-1 px-3 pt-2">
        {tasksDue > 0 && (
          <Link href={tasksHref} className="block rounded-md border border-charcoal-200 bg-charcoal-50 px-2 py-1 text-[12px] font-medium text-charcoal-700 hover:border-kudu-300 hover:text-kudu-700">
            ☑ {tasksDue} task{tasksDue === 1 ? "" : "s"} due
          </Link>
        )}
        {allDay.map((i) => (
          <ItemLink key={i.key} item={i} className="block truncate rounded-md px-2 py-0.5 text-[12px] font-medium">
            {i.title}
          </ItemLink>
        ))}
      </div>
      <div className="relative mx-3 mt-2 mb-3" style={{ height: hours.length * HOUR_PX }}>
        {hours.map((h, idx) => (
          <div key={h} className="absolute inset-x-0 flex" style={{ top: idx * HOUR_PX }}>
            <span className="-mt-1.5 w-10 shrink-0 text-[10px] text-charcoal-400 tabular-nums">{hourLabel(h)}</span>
            <span className="mt-px flex-1 border-t border-charcoal-100" />
          </div>
        ))}
        {nowMin >= firstHour * 60 && nowMin <= lastHour * 60 && (
          <div className="pointer-events-none absolute right-0 left-9 z-20 flex items-center" style={{ top: ((nowMin - firstHour * 60) / 60) * HOUR_PX }}>
            <span className="h-2 w-2 -translate-x-1 rounded-full bg-kudu-600" />
            <span className="h-px flex-1 bg-kudu-600" />
          </div>
        )}
        <div className="absolute top-0 right-0 bottom-0 left-10">
          {timed.map((t) => {
            const top = ((t.s - firstHour * 60) / 60) * HOUR_PX;
            const height = Math.max(18, ((t.e - t.s) / 60) * HOUR_PX - 2);
            return (
              <ItemLink
                key={t.item.key}
                item={t.item}
                className="absolute z-10 overflow-hidden rounded-md px-1.5 py-0.5 text-[11px] leading-tight ring-1 ring-white"
                style={{ top, height, left: `${(t.lane / t.lanes) * 100}%`, width: `calc(${100 / t.lanes}% - 2px)` }}
              >
                <span className="block truncate font-semibold">{t.item.title}</span>
                {height > 28 && (
                  <span className="block truncate opacity-90">
                    {timeOf(t.item.start)}
                    {t.item.customerName && ` · ${t.item.customerName}`}
                    {t.item.assignedName && ` · ${t.item.assignedName}`}
                  </span>
                )}
              </ItemLink>
            );
          })}
        </div>
        {items.length === 0 && (
          <div className="absolute inset-x-10 top-1/3 text-center text-[13px] text-charcoal-400">Nothing booked for this day.</div>
        )}
      </div>
    </div>
  );
}

function ItemLink({ item, className, style, children }: { item: CalItem; className: string; style?: React.CSSProperties; children: React.ReactNode }) {
  const href = item.link ?? (item.eventId ? `/calendar/${item.eventId}` : "/calendar");
  const tip = [item.title, item.allDay ? "All day" : `${timeOf(item.start)}–${timeOf(item.end)}`, item.customerName, item.assignedName, item.location].filter(Boolean).join("\n");
  return (
    <Link href={href} title={tip} className={`${className} hover:brightness-110`} style={{ background: item.bg, color: item.text, ...style }}>
      {children}
    </Link>
  );
}
