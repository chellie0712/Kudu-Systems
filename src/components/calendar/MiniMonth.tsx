"use client";

// A small month: in the sidebar to jump to a date, and twelve of them make the Year view.
import { DAY, startOfDay, startOfMonth, startOfWeek } from "@/lib/calendar/time";
import { fmtWallDate } from "./shared";

export function MiniMonth({
  month,
  now,
  selected,
  marks,
  onPick,
  onMonth,
  big,
}: {
  month: number;
  now: number;
  /** Highlighted days (the range on show). */
  selected?: [number, number];
  /** Days with events. */
  marks?: Set<number>;
  onPick: (day: number, at: { x: number; y: number }) => void;
  onMonth?: (delta: number) => void;
  big?: boolean;
}) {
  const first = startOfMonth(month);
  const gridStart = startOfWeek(first);
  const days = Array.from({ length: 42 }, (_, i) => gridStart + i * DAY);
  const today = startOfDay(now);
  const m = new Date(first).getUTCMonth();
  return (
    <div className={big ? "" : "select-none"}>
      <div className="mb-1 flex items-center justify-between">
        <span className={`font-semibold text-charcoal-800 ${big ? "pl-2 text-sm" : "pl-1 text-sm"}`}>{fmtWallDate(first, big ? { month: "long" } : { month: "long", year: "numeric" })}</span>
        {onMonth && (
          <span className="flex">
            <button type="button" onClick={() => onMonth(-1)} className="h-7 w-7 rounded-full text-charcoal-500 hover:bg-charcoal-100" aria-label="Previous month">‹</button>
            <button type="button" onClick={() => onMonth(1)} className="h-7 w-7 rounded-full text-charcoal-500 hover:bg-charcoal-100" aria-label="Next month">›</button>
          </span>
        )}
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] font-medium text-charcoal-400">
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <div key={i} className="py-0.5">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 text-center text-[11px]">
        {days.map((d) => {
          const out = new Date(d).getUTCMonth() !== m;
          const sel = selected && d >= selected[0] && d < selected[1];
          const marked = marks?.has(d);
          return (
            <button
              key={d}
              type="button"
              onClick={(e) => onPick(d, { x: e.clientX, y: e.clientY })}
              title={fmtWallDate(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
              className={`mx-auto my-px flex h-7 w-7 items-center justify-center rounded-full ${
                d === today ? "bg-kudu-600 font-semibold text-white" : sel ? "bg-kudu-100 text-kudu-800" : marked && !out ? "bg-charcoal-100 font-semibold text-charcoal-800" : out ? "text-charcoal-400 hover:bg-charcoal-100" : "text-charcoal-700 hover:bg-charcoal-100"
              }`}
            >
              {new Date(d).getUTCDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}
