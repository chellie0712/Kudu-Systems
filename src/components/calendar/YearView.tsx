"use client";

// Twelve months at a glance; days with something on are shaded. Click a day to see what's on.
import { DAY, addMonths, startOfDay } from "@/lib/calendar/time";
import { MiniMonth } from "./MiniMonth";
import type { WItem } from "./shared";
import type { Anchor } from "./types";

export function YearView({ year, items, now, onDay }: { year: number; items: WItem[]; now: number; onDay: (day: number, at: Anchor) => void }) {
  const marks = new Set<number>();
  for (const i of items) {
    if (i.calendar === "holidays") continue;
    for (let d = startOfDay(i.ws); d < i.we && marks.size < 1000; d += DAY) marks.add(d);
  }
  const jan = Date.UTC(year, 0, 1);
  return (
    <div className="h-full overflow-y-auto p-4" data-testid="year-view">
      <div className="mx-auto grid max-w-6xl gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 12 }, (_, m) => (
          <MiniMonth key={m} big month={addMonths(jan, m)} now={now} marks={marks} onPick={onDay} />
        ))}
      </div>
    </div>
  );
}
