"use client";

// Rows of whole days: the Month view (one row per week) and the all-day row above Day and Week
// views. Events lie across the days they cover in lanes; extra ones collapse into "+N more".
// Click or drag across empty days to add an all-day event; drag an event to another day.
import { useLayoutEffect, useRef, useState } from "react";
import { DAY, startOfDay } from "@/lib/calendar/time";
import { fmtWallTime, isBar, layoutBars, type WItem } from "./shared";
import type { Handlers } from "./types";

const ROW = 22;
const HEAD = 26;

type Drag = { kind: "move" | "create"; item?: WItem; from: number; to: number; x: number; y: number; moved: boolean };

export function DayRows({
  rows,
  items,
  mode,
  now,
  canCreate,
  month,
  onDayClick,
  ...h
}: { rows: number[][]; items: WItem[]; mode: "month" | "allday"; now: number; canCreate: boolean; month?: number; onDayClick?: (d: number) => void } & Handlers) {
  const ref = useRef<HTMLDivElement>(null);
  const [rowH, setRowH] = useState(120);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const set = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };
  const cols = rows[0].length;
  const today = startOfDay(now);

  useLayoutEffect(() => {
    if (mode !== "month" || !ref.current) return;
    const el = ref.current;
    const ro = new ResizeObserver(() => setRowH(el.clientHeight / rows.length));
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode, rows.length]);

  // While dragging, show the event (or the new one) where it would land.
  let shown = items;
  if (drag?.moved && drag.kind === "move" && drag.item) {
    const delta = drag.to - drag.from;
    shown = items.map((i) => (i.key === drag.item!.key ? { ...i, ws: i.ws + delta, we: i.we + delta } : i));
  }
  if (drag?.kind === "create") {
    const a = Math.min(drag.from, drag.to);
    const b = Math.max(drag.from, drag.to) + DAY;
    shown = [...items, { key: "__new", title: "(no title)", ws: a, we: b, allDay: true, bg: "#9b1530", text: "#fff" } as WItem];
  }

  const cellAt = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    const c = Math.min(cols - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * cols)));
    const ro = Math.min(rows.length - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * rows.length)));
    return rows[ro][c];
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest("[data-nodrag]")) return;
    const el = t.closest<HTMLElement>("[data-key]");
    const day = cellAt(e);
    const mouse = e.pointerType === "mouse";
    if (el) {
      const item = items.find((i) => i.key === el.dataset.key);
      if (!item) return;
      if (mouse && item.canMove) e.currentTarget.setPointerCapture(e.pointerId);
      set({ kind: "move", item, from: day, to: day, x: e.clientX, y: e.clientY, moved: false });
      return;
    }
    if (!canCreate) return;
    if (mouse) e.currentTarget.setPointerCapture(e.pointerId);
    set({ kind: "create", from: day, to: day, x: e.clientX, y: e.clientY, moved: false });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || e.pointerType !== "mouse") return;
    if (d.kind === "move" && !d.item?.canMove) return;
    const moved = d.moved || Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 5;
    if (!moved) return;
    const to = cellAt(e);
    if (to !== d.to || !d.moved) set({ ...d, to, moved });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    set(null);
    if (!d) return;
    const tapMoved = Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 8;
    if (e.pointerType !== "mouse" && tapMoved) return; // the finger scrolled
    const at = { x: e.clientX, y: e.clientY };
    if (d.kind === "move" && d.item) {
      if (!d.moved) h.onOpen(d.item, at);
      else if (d.to !== d.from) h.onMove(d.item, d.item.ws + (d.to - d.from), d.item.we + (d.to - d.from), d.item.allDay);
    } else if (d.kind === "create") {
      h.onCreate({ ws: Math.min(d.from, d.to), we: Math.max(d.from, d.to) + DAY, allDay: true }, at);
    }
  };

  const head = mode === "month" ? HEAD : 2;
  const maxLanes = mode === "month" ? Math.max(1, Math.floor((rowH - HEAD - 2) / ROW)) : 3;
  const laid = rows.map((r) => layoutBars(shown, r));
  const lanesNeeded = Math.max(0, ...laid.map((l) => l.lanes));
  const allDayHeight = Math.max(1, Math.min(lanesNeeded, maxLanes)) * ROW + 4;

  return (
    <div
      ref={ref}
      className={`relative select-none ${mode === "month" ? "flex h-full flex-col" : "border-t border-charcoal-100"}`}
      style={mode === "allday" ? { height: allDayHeight } : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => set(null)}
      data-testid={mode === "month" ? "month-grid" : "allday-row"}
    >
      {rows.map((r, ri) => {
        const { segs } = laid[ri];
        // A lane is kept for "+N more" when a day has more than fit.
        const hiddenPerDay = r.map((_, c) => segs.filter((s) => s.startCol <= c && s.endCol >= c && s.lane >= maxLanes).length);
        const anyHidden = hiddenPerDay.some(Boolean);
        const visibleLanes = anyHidden ? maxLanes - 1 : maxLanes;
        const moreOf = (c: number) => segs.filter((s) => s.startCol <= c && s.endCol >= c && s.lane >= visibleLanes).length;
        return (
          <div key={r[0]} className={`relative grid ${mode === "month" ? "min-h-0 flex-1 border-b border-charcoal-100" : "h-full"}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {r.map((d) => {
              const out = month !== undefined && new Date(d).getUTCMonth() !== new Date(month).getUTCMonth();
              return (
                <div key={d} className={`border-l border-charcoal-100 ${out ? "bg-charcoal-50/60" : ""}`}>
                  {mode === "month" && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        data-nodrag
                        onClick={() => onDayClick?.(d)}
                        className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-medium ${d === today ? "bg-kudu-600 text-white" : out ? "text-charcoal-400 hover:bg-charcoal-100" : "text-charcoal-700 hover:bg-charcoal-100"}`}
                      >
                        {new Date(d).getUTCDate() === 1 ? new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", timeZone: "UTC" }).format(d) : new Date(d).getUTCDate()}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {segs
              .filter((s) => s.lane < visibleLanes)
              .map((s) => {
                const i = s.item;
                const bar = isBar(i) || i.key === "__new";
                const dragging = drag?.moved && drag.item?.key === i.key;
                return (
                  <div
                    key={i.key + ":" + s.startCol}
                    data-key={i.key === "__new" ? undefined : i.key}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(ev) => ev.key === "Enter" && h.onOpen(i, { x: ev.currentTarget.getBoundingClientRect().right, y: ev.currentTarget.getBoundingClientRect().top })}
                    className={`absolute flex items-center gap-1 overflow-hidden px-1.5 text-xs whitespace-nowrap ${bar ? "font-medium" : "rounded hover:bg-charcoal-100"} ${dragging ? "z-20 opacity-80 shadow-lg" : "z-10"} ${i.canMove ? "cursor-pointer" : "cursor-default"}`}
                    style={{
                      top: head + s.lane * ROW,
                      height: ROW - 2,
                      left: `calc(${(s.startCol / cols) * 100}% + 2px)`,
                      width: `calc(${((s.endCol - s.startCol + 1) / cols) * 100}% - 5px)`,
                      ...(bar
                        ? { background: i.bg, color: i.text, borderTopLeftRadius: s.contStart ? 0 : 4, borderBottomLeftRadius: s.contStart ? 0 : 4, borderTopRightRadius: s.contEnd ? 0 : 4, borderBottomRightRadius: s.contEnd ? 0 : 4 }
                        : {}),
                    }}
                    title={i.title}
                  >
                    {bar ? (
                      <span className="truncate">{s.contStart ? "‹ " : ""}{!i.allDay && !s.contStart ? `${fmtWallTime(i.ws)} ` : ""}{i.title || "(no title)"}</span>
                    ) : (
                      <>
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: i.bg }} />
                        <span className="hidden text-charcoal-500 sm:inline">{fmtWallTime(i.ws)}</span>
                        <span className="truncate font-medium text-charcoal-800">{i.title || "(no title)"}</span>
                      </>
                    )}
                  </div>
                );
              })}
            {r.map((d, c) => {
              const n = moreOf(c);
              if (!anyHidden || !n) return null;
              return (
                <button
                  key={"more" + d}
                  type="button"
                  data-nodrag
                  onClick={(ev) => h.onMore(d, { x: ev.clientX, y: ev.clientY })}
                  className="absolute z-10 truncate rounded px-1.5 text-left text-xs font-medium text-charcoal-600 hover:bg-charcoal-100"
                  style={{ top: head + visibleLanes * ROW, height: ROW - 2, left: `calc(${(c / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 5px)` }}
                >
                  {n} more
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
