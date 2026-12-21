"use client";

// Day, 4-day and Week views: an all-day row on top, then 24 hours of time slots. Click or drag on
// an empty slot to add an event; drag an event to move it, drag its bottom edge to change its length.
import { useEffect, useRef, useState } from "react";
import { DAY, startOfDay } from "@/lib/calendar/time";
import { DayRows } from "./DayRows";
import { HOUR_PX, SNAP, fmtWallDate, fmtWallTime, isBar, layoutDay, type WItem } from "./shared";
import type { Anchor, Handlers } from "./types";

type Drag =
  | { kind: "create"; day: number; o: number; a: number; b: number; x: number; y: number; moved: boolean }
  | { kind: "move"; item: WItem; offset: number; ws: number; we: number; x: number; y: number; moved: boolean }
  | { kind: "resize"; item: WItem; we: number; moved: boolean };

const snap = (min: number) => Math.round(min / SNAP) * SNAP;
const anchorOf = (e: { clientX: number; clientY: number }): Anchor => ({ x: e.clientX, y: e.clientY });

export function TimeGrid({ days, items, now, tzLabel, canCreate, onDayClick, ...h }: { days: number[]; items: WItem[]; now: number; tzLabel: string; canCreate: boolean; onDayClick: (day: number) => void } & Handlers) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const colsRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const set = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  // Open at about 07:00, like Google.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 7 * HOUR_PX - 8;
  }, []);

  const bars = items.filter(isBar);
  const timed = items.filter((i) => !isBar(i));
  const today = startOfDay(now);

  /** The day column and minute under the pointer. */
  const at = (e: { clientX: number; clientY: number }) => {
    const r = colsRef.current!.getBoundingClientRect();
    const col = Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * days.length)));
    const min = Math.min(24 * 60, Math.max(0, ((e.clientY - r.top) / HOUR_PX) * 60));
    return { col, min };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    const el = target.closest<HTMLElement>("[data-key]");
    const item = el ? timed.find((i) => i.key === el.dataset.key) : undefined;
    const { col, min } = at(e);
    const touch = e.pointerType !== "mouse";
    if (item) {
      // Touch: a tap opens it (dragging would fight with scrolling).
      if (touch || !item.canMove) {
        set({ kind: "move", item, offset: 0, ws: item.ws, we: item.we, x: e.clientX, y: e.clientY, moved: false });
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      if (target.closest("[data-resize]")) set({ kind: "resize", item, we: item.we, moved: false });
      else set({ kind: "move", item, offset: days[col] + min * 60000 - item.ws, ws: item.ws, we: item.we, x: e.clientX, y: e.clientY, moved: false });
      return;
    }
    if (!canCreate) return;
    const start = Math.floor(min / 30) * 30;
    if (!touch) e.currentTarget.setPointerCapture(e.pointerId);
    set({ kind: "create", day: days[col], o: start, a: start, b: start + 60, x: e.clientX, y: e.clientY, moved: false });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || e.pointerType !== "mouse") return;
    const { col, min } = at(e);
    if (d.kind === "create") {
      const moved = d.moved || Math.abs(e.clientY - d.y) > 5;
      if (!moved) return;
      const cur = snap(min);
      set({ ...d, moved, a: Math.min(d.o, cur), b: Math.max(d.o + SNAP, cur) });
    } else if (d.kind === "move") {
      const moved = d.moved || Math.abs(e.clientY - d.y) + Math.abs(e.clientX - d.x) > 5;
      if (!moved) return;
      const dur = d.item.we - d.item.ws;
      const ws = days[col] + snap((min * 60000 - d.offset) / 60000) * 60000;
      set({ ...d, moved, ws, we: ws + dur });
    } else {
      const we = Math.max(d.item.ws + SNAP * 60000, days[col] + snap(min) * 60000);
      set({ ...d, moved: true, we });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    set(null);
    if (!d) return;
    const tapMoved = Math.abs(e.clientX - ("x" in d ? d.x : e.clientX)) + Math.abs(e.clientY - ("y" in d ? d.y : e.clientY)) > 8;
    if (d.kind === "create") {
      if (e.pointerType !== "mouse" && tapMoved) return; // the finger scrolled
      h.onCreate({ ws: d.day + d.a * 60000, we: d.day + d.b * 60000, allDay: false }, anchorOf(e));
    } else if (d.kind === "move") {
      if (!d.moved) {
        if (e.pointerType === "mouse" || !tapMoved) h.onOpen(d.item, anchorOf(e));
      } else if (d.ws !== d.item.ws) h.onMove(d.item, d.ws, d.we, false);
    } else if (d.moved && d.we !== d.item.we) h.onMove(d.item, d.item.ws, d.we, false);
  };

  const shown = (i: WItem): WItem => (drag && drag.kind !== "create" && drag.moved && drag.item.key === i.key ? { ...i, ws: drag.kind === "move" ? drag.ws : i.ws, we: drag.we } : i);
  const nowMin = (now - today) / 60000;
  const cols = `repeat(${days.length}, minmax(0, 1fr))`;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Day headings and the all-day row */}
      <div className="flex overflow-hidden border-b border-charcoal-100 [scrollbar-gutter:stable]">
        <div className="flex w-14 shrink-0 items-end justify-end pr-2 pb-1 text-[10px] text-charcoal-400">{tzLabel}</div>
        <div className="min-w-0 flex-1">
          <div className="grid" style={{ gridTemplateColumns: cols }}>
            {days.map((d) => (
              <button key={d} type="button" onClick={() => onDayClick(d)} className="flex flex-col items-center py-1.5 hover:bg-charcoal-50" title="Open this day">
                <span className={`text-[11px] font-semibold uppercase ${d === today ? "text-kudu-600" : "text-charcoal-500"}`}>{fmtWallDate(d, { weekday: "short" })}</span>
                <span className={`flex h-9 w-9 items-center justify-center rounded-full text-xl ${d === today ? "bg-kudu-600 text-white" : "text-charcoal-800 hover:bg-charcoal-100"}`}>{new Date(d).getUTCDate()}</span>
              </button>
            ))}
          </div>
          <DayRows rows={[days]} items={bars} mode="allday" now={now} canCreate={canCreate} {...h} />
        </div>
      </div>

      {/* Hours */}
      <div ref={scrollRef} className="relative min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]" data-testid="time-grid">
        <div className="flex" style={{ height: 24 * HOUR_PX }}>
          <div className="relative w-14 shrink-0">
            {Array.from({ length: 23 }, (_, i) => (
              <div key={i} className="absolute right-2 -translate-y-1/2 text-[10px] text-charcoal-400" style={{ top: (i + 1) * HOUR_PX }}>
                {String(i + 1).padStart(2, "0")}:00
              </div>
            ))}
          </div>
          <div
            ref={colsRef}
            className="relative grid flex-1 touch-pan-y select-none"
            style={{ gridTemplateColumns: cols, backgroundImage: `repeating-linear-gradient(to bottom, var(--color-charcoal-100) 0 1px, transparent 1px ${HOUR_PX}px)` }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => set(null)}
          >
            {days.map((d) => {
              const parts = timed
                .map(shown)
                .filter((i) => i.ws < d + DAY && i.we > d)
                .map((i) => ({ i, s: Math.max(i.ws, d), e: Math.min(i.we, d + DAY) }));
              return (
                <div key={d} className="relative border-l border-charcoal-100" data-day={d}>
                  {layoutDay(parts).map(({ i, s, e, col, cols: n }) => {
                    const top = ((s - d) / 3_600_000) * HOUR_PX;
                    const height = Math.max(((e - s) / 3_600_000) * HOUR_PX, 18);
                    const short = height < 36;
                    const active = drag && drag.kind !== "create" && drag.moved && drag.item.key === i.key;
                    const w = 100 / n;
                    return (
                      <div
                        key={i.key}
                        data-key={i.key}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(ev) => ev.key === "Enter" && h.onOpen(i, { x: ev.currentTarget.getBoundingClientRect().right, y: ev.currentTarget.getBoundingClientRect().top })}
                        className={`absolute overflow-hidden rounded-md border border-white px-1.5 text-left text-xs leading-tight shadow-sm ${i.canMove ? "cursor-pointer" : "cursor-default"} ${active ? "z-20 opacity-90 shadow-lg" : "z-10"}`}
                        style={{ top, height, left: `calc(${col * w}% + 1px)`, width: `calc(${n > 1 && col < n - 1 ? w * 1.6 : w}% - 3px)`, background: i.bg, color: i.text, zIndex: active ? 30 : 10 + col }}
                        title={`${i.title}\n${fmtWallTime(i.ws)} – ${fmtWallTime(i.we)}${i.customerName ? `\n${i.customerName}` : ""}`}
                      >
                        <div className={short ? "truncate pt-0.5" : "pt-1"}>
                          <span className="font-semibold">{i.title || "(no title)"}</span>
                          {short ? <span className="opacity-90">, {fmtWallTime(i.ws)}</span> : null}
                        </div>
                        {!short && <div className="truncate opacity-90">{fmtWallTime(i.ws)} – {fmtWallTime(i.we)}</div>}
                        {!short && height >= 60 && (i.customerName || i.location) && <div className="truncate opacity-90">{i.customerName || i.location}</div>}
                        {i.canMove && <div data-resize className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize" />}
                      </div>
                    );
                  })}
                  {drag?.kind === "create" && drag.day === d && (
                    <div className="absolute inset-x-0.5 z-30 rounded-md bg-kudu-600 px-1.5 py-1 text-xs text-white shadow-lg" style={{ top: (drag.a / 60) * HOUR_PX, height: ((drag.b - drag.a) / 60) * HOUR_PX }}>
                      (no title)
                      <div className="opacity-90">{fmtWallTime(d + drag.a * 60000)} – {fmtWallTime(d + drag.b * 60000)}</div>
                    </div>
                  )}
                  {d === today && (
                    <div className="pointer-events-none absolute inset-x-0 z-40" style={{ top: (nowMin / 60) * HOUR_PX }} data-testid="now-line">
                      <div className="absolute -top-[5px] -left-[6px] h-3 w-3 rounded-full bg-red-600" />
                      <div className="h-0.5 bg-red-600" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
