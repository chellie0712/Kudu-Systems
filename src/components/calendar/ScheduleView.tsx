"use client";

// Schedule (agenda): day by day, what's on, from the chosen date. Search results show the same way.
import { DAY, startOfDay } from "@/lib/calendar/time";
import { coversDay, fmtWallDate, fmtWallTime, type WItem } from "./shared";
import type { Anchor } from "./types";

export function ScheduleView({ items, from, to, now, empty, onOpen, onDayClick }: { items: WItem[]; from: number; to: number; now: number; empty: string; onOpen: (i: WItem, at: Anchor) => void; onDayClick: (d: number) => void }) {
  const today = startOfDay(now);
  const groups: { day: number; list: WItem[] }[] = [];
  const first = Math.max(from, items.length ? startOfDay(Math.min(...items.map((i) => i.ws))) : from);
  for (let d = first; d < to && groups.length < 400; d += DAY) {
    const list = items.filter((i) => coversDay(i, d)).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.ws - b.ws);
    if (list.length) groups.push({ day: d, list });
  }
  if (!groups.length) return <div className="p-10 text-center text-sm text-charcoal-500" data-testid="schedule-view">{empty}</div>;
  return (
    <div className="h-full overflow-y-auto" data-testid="schedule-view">
      {groups.map(({ day, list }) => (
        <div key={day} className="flex gap-2 border-b border-charcoal-100 px-2 py-2 sm:px-4">
          <button type="button" onClick={() => onDayClick(day)} className="flex w-24 shrink-0 items-start gap-2 pt-0.5 text-left sm:w-32" title="Open this day">
            <span className={`flex h-8 w-8 items-center justify-center rounded-full text-lg ${day === today ? "bg-kudu-600 text-white" : "text-charcoal-800 hover:bg-charcoal-100"}`}>{new Date(day).getUTCDate()}</span>
            <span className={`pt-1.5 text-[11px] font-semibold uppercase ${day === today ? "text-kudu-600" : "text-charcoal-500"}`}>{fmtWallDate(day, { month: "short", weekday: "short" })}</span>
          </button>
          <div className="min-w-0 flex-1">
            {list.map((i) => {
              const multi = i.we - i.ws > DAY || startOfDay(i.ws) !== startOfDay(i.we - 1);
              const time = i.allDay ? "All day" : multi ? (startOfDay(i.ws) === day ? `${fmtWallTime(i.ws)} –` : startOfDay(i.we - 1) === day ? `– ${fmtWallTime(i.we)}` : "All day") : `${fmtWallTime(i.ws)} – ${fmtWallTime(i.we)}`;
              return (
                <button key={i.key + day} type="button" data-key={i.key} onClick={(e) => onOpen(i, { x: e.clientX, y: e.clientY })} className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-sm hover:bg-charcoal-50">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: i.bg, outline: i.bg.startsWith("#f") || i.bg.startsWith("#d1") ? "1px solid #0002" : undefined }} />
                  <span className="w-28 shrink-0 text-xs text-charcoal-500 sm:w-32">{time}</span>
                  <span className="min-w-0 truncate">
                    <span className="font-medium text-charcoal-800">{i.title || "(no title)"}</span>
                    {i.customerName && <span className="text-charcoal-500"> · {i.customerName}</span>}
                    {i.assignedName && i.calendar !== "leave" && <span className="text-charcoal-400"> · {i.assignedName}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
