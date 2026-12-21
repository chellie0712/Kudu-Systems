"use client";

// The calendar page, laid out like Google Calendar: a sidebar (Create, a small month, calendars
// to show or hide, whose calendar), a header (Today, back and forward, search, view) and the
// Day, 4-day, Week, Month, Year and Schedule views.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { deleteCalendarItem, moveCalendarItem, saveCalendarEvent } from "@/app/actions/calendar";
import { CALENDARS, type CalendarKey } from "@/lib/calendar/colors";
import type { CalItem } from "@/lib/calendar/events";
import { DAY, addMonths, dayKeyOf, fromWall, startOfDay, startOfMonth, startOfWeek, toWall, wallOfKey } from "@/lib/calendar/time";
import { DayRows } from "./DayRows";
import { ConfirmDelete, DayList, Details, EventEditor, QuickCreate, ScopePrompt, type Scope } from "./Dialogs";
import { draftFromItem, draftFromRange, draftToInput, nextHourRange, type Draft } from "./draft";
import { MiniMonth } from "./MiniMonth";
import { ScheduleView } from "./ScheduleView";
import { TimeGrid } from "./TimeGrid";
import { VIEWS, fmtWallDate, monthTitle, withWall, type View, type WItem } from "./shared";
import type { Anchor, NewRange } from "./types";
import { YearView } from "./YearView";

type Person = { id: string; name: string };
type Pop = { kind: "create"; range: NewRange; at: Anchor } | { kind: "details"; item: WItem; at: Anchor } | { kind: "day"; day: number; at: Anchor };

function rangeOf(view: View, c: number): [number, number] {
  switch (view) {
    case "day":
      return [c, c + DAY];
    case "4day":
      return [c, c + 4 * DAY];
    case "week":
      return [startOfWeek(c), startOfWeek(c) + 7 * DAY];
    case "month": {
      const first = startOfMonth(c);
      const start = startOfWeek(first);
      const next = addMonths(first, 1);
      const weeks = Math.ceil((next - start) / (7 * DAY));
      return [start, start + weeks * 7 * DAY];
    }
    case "year": {
      const y = new Date(c).getUTCFullYear();
      return [Date.UTC(y, 0, 1), Date.UTC(y + 1, 0, 1)];
    }
    case "schedule":
      return [c, c + 31 * DAY];
  }
}

function step(view: View, c: number, dir: number): number {
  switch (view) {
    case "day":
      return c + dir * DAY;
    case "4day":
      return c + dir * 4 * DAY;
    case "week":
      return c + dir * 7 * DAY;
    case "month":
      return addMonths(startOfMonth(c), dir);
    case "year":
      return addMonths(startOfMonth(c), dir * 12);
    case "schedule":
      return c + dir * 31 * DAY;
  }
}

function titleOf(view: View, c: number, short = false): string {
  if (short) return view === "year" ? String(new Date(c).getUTCFullYear()) : view === "day" ? fmtWallDate(c, { day: "numeric", month: "short" }) : fmtWallDate(view === "week" ? startOfWeek(c) : c, { month: "short", year: "numeric" });
  if (view === "day") return fmtWallDate(c, { day: "numeric", month: "long", year: "numeric" });
  if (view === "year") return String(new Date(c).getUTCFullYear());
  if (view === "month" || view === "schedule") return monthTitle(c);
  const [a, b] = rangeOf(view, c);
  const last = b - DAY;
  if (new Date(a).getUTCMonth() === new Date(last).getUTCMonth()) return monthTitle(a);
  const sameYear = new Date(a).getUTCFullYear() === new Date(last).getUTCFullYear();
  return `${fmtWallDate(a, sameYear ? { month: "short" } : { month: "short", year: "numeric" })} – ${fmtWallDate(last, { month: "short", year: "numeric" })}`;
}

const HIDDEN_KEY = "kudu.calendar.hidden";

export function CalendarApp({
  tz,
  tzLabel,
  canEdit,
  viewAll,
  customers,
  people,
  currentUserId,
  initialView,
  initialDate,
  initialNow,
  actions,
  heading,
  initialToast = "",
}: {
  tz: string;
  tzLabel: string;
  canEdit: boolean;
  viewAll: boolean;
  customers: Person[];
  people: Person[];
  currentUserId: string;
  initialView: View;
  initialDate: string;
  initialNow: number;
  actions?: React.ReactNode;
  heading: string;
  initialToast?: string;
}) {
  const [view, setView] = useState<View>(initialView);
  const [cursor, setCursor] = useState(() => wallOfKey(initialDate));
  const [mini, setMini] = useState(() => startOfMonth(wallOfKey(initialDate)));
  const [now, setNow] = useState(initialNow);
  const [raw, setRaw] = useState<CalItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [version, setVersion] = useState(0);
  const [hidden, setHidden] = useState<Set<CalendarKey>>(new Set());
  const [person, setPerson] = useState("");
  const [query, setQuery] = useState("");
  const [searchText, setSearchText] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebar, setSidebar] = useState(true);
  const [mobileSidebar, setMobileSidebar] = useState(false);
  const [pop, setPop] = useState<Pop | null>(null);
  const [editor, setEditor] = useState<{ draft: Draft; error: string } | null>(null);
  const [scopeAsk, setScopeAsk] = useState<{ action: "edit" | "move" | "delete"; resolve: (s: Scope | null) => void } | null>(null);
  const [confirmDel, setConfirmDel] = useState<WItem | null>(null);
  const [toast, setToast] = useState(initialToast);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const [viewMenu, setViewMenu] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // The clock (for "today" and the red line), on the business's time zone.
  useEffect(() => {
    const tick = () => setNow(toWall(Date.now(), tz));
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, [tz]);

  // Calendars switched off are remembered on this device.
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? "[]");
      if (Array.isArray(v)) setHidden(new Set(v));
    } catch {}
  }, []);
  const toggleCal = (k: CalendarKey) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...n]));
      return n;
    });

  // Keep the address in step, so a refresh or a shared link opens the same view.
  useEffect(() => {
    window.history.replaceState(null, "", `/calendar?view=${view}&date=${dayKeyOf(cursor)}`);
  }, [view, cursor]);

  const [from, to] = query ? [cursor - 180 * DAY, cursor + 220 * DAY] : rangeOf(view, cursor);

  useEffect(() => {
    const ctl = new AbortController();
    setLoading(true);
    const p = new URLSearchParams({ from: fromWall(from - DAY, tz).toISOString(), to: fromWall(to + DAY, tz).toISOString() });
    if (query) p.set("q", query);
    fetch(`/api/calendar?${p}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`The calendar could not load (${r.status}).`))))
      .then((j: { items: CalItem[] }) => {
        setRaw(j.items);
        setLoadError("");
      })
      .catch((e) => {
        if (e?.name !== "AbortError") setLoadError(e instanceof Error ? e.message : "The calendar could not load.");
      })
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false);
      });
    return () => ctl.abort();
  }, [from, to, query, tz, version]);

  const refresh = () => setVersion((v) => v + 1);
  const items = useMemo(() => withWall(raw, tz).filter((i) => !hidden.has(i.calendar) && (!person || i.assignedToId === person || i.calendar === "holidays")), [raw, tz, hidden, person]);

  const say = (m: string) => setToast(m);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const askScope = (action: "edit" | "move" | "delete") => new Promise<Scope | null>((resolve) => setScopeAsk({ action, resolve }));
  const realIso = (w: number, allDay: boolean) => (allDay ? new Date(w).toISOString() : fromWall(w, tz).toISOString());
  const defaultAssignee = viewAll ? person : currentUserId;

  const goto = useCallback((v: View, d?: number) => {
    setView(v);
    if (d !== undefined) {
      setCursor(d);
      setMini(startOfMonth(d));
    }
    setPop(null);
  }, []);
  const go = (dir: number) => {
    const c = step(view, cursor, dir);
    setCursor(c);
    setMini(startOfMonth(c));
  };
  const today = () => {
    setCursor(startOfDay(now));
    setMini(startOfMonth(now));
  };

  // ----- Changes -----
  const onCreate = (range: NewRange, at: Anchor) => {
    if (!canEdit) return;
    setPop({ kind: "create", range, at });
  };
  const openEditor = (draft: Draft) => {
    setPop(null);
    setEditor({ draft, error: "" });
  };

  const save = async (draft: Draft): Promise<boolean> => {
    let scope: Scope = "all";
    if (draft.wasRepeating && draft.occurrenceStart) {
      const s = await askScope("edit");
      if (!s) return false;
      scope = s;
    }
    const input = draftToInput(draft, tz, scope);
    if ("error" in input) {
      setEditor({ draft, error: input.error });
      return false;
    }
    setBusy(true);
    try {
      const r = await saveCalendarEvent(input);
      if (!r.ok) {
        setEditor({ draft, error: r.error ?? "Could not save." });
        return false;
      }
      setEditor(null);
      setPop(null);
      say(r.warning ?? "Event saved");
      refresh();
      return true;
    } catch {
      setEditor({ draft, error: "Could not save. Check your connection and try again." });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const quickSave = async (range: NewRange, title: string) => {
    const d = { ...draftFromRange(range, defaultAssignee), title };
    const input = draftToInput(d, tz);
    if ("error" in input) return say(input.error);
    setBusy(true);
    try {
      const r = await saveCalendarEvent(input);
      if (!r.ok) return say(r.error ?? "Could not save.");
      setPop(null);
      say(r.warning ?? "Event saved");
      refresh();
    } catch {
      say("Could not save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const onMove = async (item: WItem, ws: number, we: number, allDay: boolean) => {
    if (!item.eventId || !item.canMove) return;
    let scope: Scope = "all";
    if (item.seriesStart) {
      const s = await askScope("move");
      if (!s) return;
      scope = s;
    }
    // Show it in the new place straight away.
    setRaw((list) => list.map((i) => (i.key === item.key ? { ...i, start: realIso(ws, allDay), end: realIso(we, allDay), allDay } : i)));
    try {
      const r = await moveCalendarItem({ eventId: item.eventId, start: realIso(ws, allDay), end: realIso(we, allDay), allDay, scope, occurrenceStart: item.seriesStart ? item.start : undefined });
      say(r.ok ? (r.warning ?? (item.calendar === "jobs" ? "Job card rescheduled" : "Event moved")) : (r.error ?? "Could not move it."));
    } catch {
      say("Could not move it. Check your connection and try again.");
    }
    refresh();
  };

  const remove = async (item: WItem) => {
    if (!item.eventId) return;
    let scope: Scope = "all";
    if (item.seriesStart) {
      const s = await askScope("delete");
      if (!s) return;
      scope = s;
    }
    setPop(null);
    setEditor(null);
    setConfirmDel(null);
    try {
      const r = await deleteCalendarItem({ eventId: item.eventId, scope, occurrenceStart: item.seriesStart ? item.start : undefined });
      say(r.ok ? (r.warning ?? "Event deleted") : (r.error ?? "Could not delete it."));
    } catch {
      say("Could not delete it. Check your connection and try again.");
    }
    refresh();
  };
  const askDelete = (item: WItem) => (item.seriesStart ? remove(item) : setConfirmDel(item));

  const handlers = {
    onCreate,
    onOpen: (item: WItem, at: Anchor) => setPop({ kind: "details", item, at }),
    onMove,
    onMore: (day: number, at: Anchor) => setPop({ kind: "day", day, at }),
  };

  // ----- Keyboard shortcuts, as in Google Calendar -----
  const stateRef = useRef({ view, pop, editor, scopeAsk, confirmDel, help });
  stateRef.current = { view, pop, editor, scopeAsk, confirmDel, help };
  const actRef = useRef<(k: string, e: KeyboardEvent) => void>(() => {});
  actRef.current = (k, e) => {
    const s = stateRef.current;
    if (k === "Escape") {
      if (s.scopeAsk) {
        s.scopeAsk.resolve(null);
        setScopeAsk(null);
      } else if (s.confirmDel) setConfirmDel(null);
      else if (s.editor) setEditor(null);
      else if (s.pop) setPop(null);
      else if (s.help) setHelp(false);
      else setViewMenu(false);
      return;
    }
    if (s.editor || s.scopeAsk || s.confirmDel || e.ctrlKey || e.metaKey || e.altKey) return;
    const v = VIEWS.find((x) => x.shortcut.toLowerCase() === k.toLowerCase() || String(VIEWS.indexOf(x) + 1) === k);
    if (v) return goto(v.key);
    if (k === "t") return today();
    if (k === "j" || k === "n") return go(1);
    if (k === "k" || k === "p") return go(-1);
    if (k === "c" && canEdit) {
      e.preventDefault();
      return openEditor(draftFromRange(nextHourRange(now, startOfDay(cursor)), defaultAssignee));
    }
    if (k === "/") {
      e.preventDefault();
      setSearchOpen(true);
      setTimeout(() => searchRef.current?.focus(), 0);
      return;
    }
    if (k === "?") setHelp((h) => !h);
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t.closest("textarea, select, [contenteditable=true]") || (t instanceof HTMLInputElement && !["checkbox", "radio", "button"].includes(t.type));
      if (e.key !== "Escape" && (typing || (t.tagName === "BUTTON" && e.key === "Enter"))) return;
      actRef.current(e.key, e);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);

  // ----- Layout -----
  const [rFrom, rTo] = rangeOf(view, cursor);
  const days = Array.from({ length: Math.round((rTo - rFrom) / DAY) }, (_, i) => rFrom + i * DAY);
  const weeks = view === "month" ? Array.from({ length: days.length / 7 }, (_, w) => days.slice(w * 7, w * 7 + 7)) : [];
  const viewLabel = VIEWS.find((v) => v.key === view)!.label;

  const sidebarBody = (
    <div className="space-y-5">
      {canEdit && (
        <button
          type="button"
          onClick={() => {
            setMobileSidebar(false);
            openEditor(draftFromRange(nextHourRange(now, startOfDay(cursor)), defaultAssignee));
          }}
          className="flex items-center gap-3 rounded-2xl bg-white py-3 pr-6 pl-4 text-sm font-medium text-charcoal-800 shadow-md ring-1 ring-charcoal-100 hover:bg-charcoal-50 hover:shadow-lg"
          data-testid="create-button"
        >
          <span className="text-2xl leading-none text-kudu-600">+</span> Create
        </button>
      )}
      <MiniMonth
        month={mini}
        now={now}
        selected={view === "year" || query ? undefined : [rFrom, rTo]}
        onPick={(d) => {
          setCursor(d);
          setMobileSidebar(false);
          if (view === "year" || view === "schedule") setView("day");
        }}
        onMonth={(n) => setMini((m) => addMonths(m, n))}
      />
      {viewAll && people.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold text-charcoal-500">Whose calendar</div>
          <select aria-label="Whose calendar" value={person} onChange={(e) => setPerson(e.target.value)} className="input py-1.5">
            <option value="">Everyone</option>
            <option value={currentUserId}>Just me</option>
            {people.filter((p) => p.id !== currentUserId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      )}
      <div>
        <div className="mb-1 text-xs font-semibold text-charcoal-500">My calendars</div>
        {CALENDARS.map((c) => (
          <label key={c.key} className="flex cursor-pointer items-center gap-3 rounded px-1 py-1 text-sm hover:bg-charcoal-50">
            <input type="checkbox" checked={!hidden.has(c.key)} onChange={() => toggleCal(c.key)} className="sr-only" />
            <span className="flex h-4 w-4 items-center justify-center rounded-sm text-[11px] font-bold" style={hidden.has(c.key) ? { border: `2px solid ${c.bg === "#d1fae5" || c.bg === "#fef3c7" ? c.text : c.bg}` } : { background: c.bg === "#d1fae5" || c.bg === "#fef3c7" ? c.text : c.bg, color: "#fff" }}>
              {hidden.has(c.key) ? "" : "✓"}
            </span>
            <span className="text-charcoal-700">{c.label}</span>
          </label>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-charcoal-500">
        Job cards appear here from their schedule. Drag one to another time to reschedule it.
        <br />
        <button type="button" onClick={() => setHelp(true)} className="mt-1 text-kudu-700 hover:underline">Keyboard shortcuts (?)</button>
      </p>
    </div>
  );

  return (
    <div className="-mx-4 -mt-4 flex h-[calc(100dvh-5rem)] min-h-[560px] flex-col bg-white md:-mx-8 md:-mt-8" data-testid="calendar-app">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-1 border-b border-charcoal-100 px-2 py-2 sm:gap-2 sm:px-4">
        <button
          type="button"
          onClick={() => (window.innerWidth >= 1024 ? setSidebar((s) => !s) : setMobileSidebar(true))}
          className="flex h-10 w-10 items-center justify-center rounded-full text-charcoal-600 hover:bg-charcoal-100"
          aria-label="Main menu"
          title="Main menu"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2}><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
        <h1 className="mr-2 hidden text-xl font-semibold text-charcoal-800 xl:block">{heading}</h1>
        <button type="button" onClick={today} className="btn-outline rounded-full px-2.5 sm:px-4" title={fmtWallDate(now, { weekday: "long", day: "numeric", month: "long" })} aria-label="Today">
          <span className="hidden sm:inline">Today</span>
          <span className="flex h-5 w-5 items-center justify-center rounded border-2 border-charcoal-600 text-[10px] font-bold sm:hidden">{new Date(now).getUTCDate()}</span>
        </button>
        <button type="button" onClick={() => go(-1)} className="flex h-9 w-7 items-center justify-center rounded-full text-xl text-charcoal-600 hover:bg-charcoal-100 sm:w-9" aria-label="Previous" title="Previous">‹</button>
        <button type="button" onClick={() => go(1)} className="flex h-9 w-7 items-center justify-center rounded-full text-xl text-charcoal-600 hover:bg-charcoal-100 sm:w-9" aria-label="Next" title="Next">›</button>
        <h2 className="min-w-0 flex-1 truncate text-base font-medium text-charcoal-800 sm:text-xl" data-testid="calendar-title">{query ? `Search: “${query}”` : <><span className="hidden sm:inline">{titleOf(view, cursor)}</span><span className="sm:hidden">{titleOf(view, cursor, true)}</span></>}</h2>
        {loading && <span className="hidden text-xs text-charcoal-400 sm:inline">Loading…</span>}
        <form
          className="flex items-center"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(searchText.trim());
          }}
        >
          {(searchOpen || query) && (
            <input ref={searchRef} type="search" value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Search events" aria-label="Search events" className="input w-36 py-1.5 sm:w-56" />
          )}
          <button
            type={searchOpen || query ? "submit" : "button"}
            onClick={() => {
              if (!searchOpen && !query) {
                setSearchOpen(true);
                setTimeout(() => searchRef.current?.focus(), 0);
              }
            }}
            className="flex h-10 w-10 items-center justify-center rounded-full text-charcoal-600 hover:bg-charcoal-100"
            aria-label="Search"
            title="Search (/)"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2}><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
          </button>
          {query && (
            <button type="button" onClick={() => { setQuery(""); setSearchText(""); setSearchOpen(false); }} className="btn-outline py-1 text-xs">Clear</button>
          )}
        </form>
        <div className="relative">
          <button type="button" onClick={() => setViewMenu((m) => !m)} className="btn-outline rounded-full px-3 sm:px-4" aria-haspopup="menu" aria-expanded={viewMenu} data-testid="view-button">
            {viewLabel} <span className="ml-1 text-xs">▾</span>
          </button>
          {viewMenu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setViewMenu(false)} />
              <div role="menu" className="absolute right-0 z-40 mt-1 w-44 rounded-lg bg-white py-1 shadow-xl ring-1 ring-black/5">
                {VIEWS.map((v) => (
                  <button key={v.key} role="menuitem" type="button" onClick={() => { setViewMenu(false); setQuery(""); goto(v.key); }} className={`flex w-full items-center justify-between px-4 py-2 text-left text-sm hover:bg-charcoal-50 ${v.key === view ? "bg-kudu-50 text-kudu-800" : ""}`}>
                    {v.label}
                    <span className="text-xs text-charcoal-400">{v.shortcut}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        {actions}
      </div>
      {loadError && <div className="bg-red-50 px-4 py-2 text-sm text-red-700">{loadError} <button type="button" onClick={refresh} className="underline">Try again</button></div>}

      <div className="flex min-h-0 flex-1">
        {sidebar && <aside className="hidden w-64 shrink-0 overflow-y-auto p-4 lg:block">{sidebarBody}</aside>}
        {mobileSidebar && (
          <>
            <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setMobileSidebar(false)} />
            <aside className="fixed inset-y-0 left-0 z-50 w-72 overflow-y-auto bg-white p-4 shadow-2xl lg:hidden">{sidebarBody}</aside>
          </>
        )}
        <main className="min-w-0 flex-1 overflow-hidden border-l border-charcoal-100">
          {query ? (
            <ScheduleView items={items} from={from} to={to} now={now} empty={loading ? "Searching…" : "No events match your search."} onOpen={handlers.onOpen} onDayClick={(d) => { setQuery(""); goto("day", d); }} />
          ) : view === "month" ? (
            <div className="flex h-full flex-col">
              <div className="grid grid-cols-7 border-b border-charcoal-100 text-center text-[11px] font-semibold text-charcoal-500 uppercase">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="border-l border-charcoal-100 py-1">{d}</div>)}
              </div>
              <div className="min-h-0 flex-1">
                <DayRows rows={weeks} items={items} mode="month" now={now} canCreate={canEdit} month={startOfMonth(cursor)} onDayClick={(d) => goto("day", d)} {...handlers} />
              </div>
            </div>
          ) : view === "year" ? (
            <YearView year={new Date(cursor).getUTCFullYear()} items={items} now={now} onDay={(d, at) => setPop({ kind: "day", day: d, at })} />
          ) : view === "schedule" ? (
            <ScheduleView items={items} from={from} to={to} now={now} empty={loading ? "Loading…" : "Nothing planned for the next 31 days."} onOpen={handlers.onOpen} onDayClick={(d) => goto("day", d)} />
          ) : (
            <TimeGrid key={view} days={days} items={items} now={now} tzLabel={tzLabel} canCreate={canEdit} onDayClick={(d) => goto("day", d)} {...handlers} />
          )}
        </main>
      </div>

      {canEdit && !editor && (
        <button
          type="button"
          onClick={() => openEditor(draftFromRange(nextHourRange(now, startOfDay(cursor)), defaultAssignee))}
          className="fixed right-4 bottom-4 z-30 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-3xl text-kudu-600 shadow-lg ring-1 ring-charcoal-100 lg:hidden"
          aria-label="Create event"
        >
          +
        </button>
      )}

      {/* Popovers and dialogs */}
      {pop?.kind === "create" && <QuickCreate range={pop.range} at={pop.at} busy={busy} onClose={() => setPop(null)} onSave={(t) => quickSave(pop.range, t)} onMore={(t) => openEditor({ ...draftFromRange(pop.range, defaultAssignee), title: t })} />}
      {pop?.kind === "details" && (
        <Details
          item={pop.item}
          at={pop.at}
          onClose={() => setPop(null)}
          onEdit={() => openEditor(draftFromItem(pop.item))}
          onDelete={() => askDelete(pop.item)}
          onDuplicate={() => openEditor({ ...draftFromItem(pop.item), id: undefined, occurrenceStart: undefined, wasRepeating: false })}
        />
      )}
      {pop?.kind === "day" && (
        <DayList day={pop.day} at={pop.at} items={items} onClose={() => setPop(null)} onOpen={(i, at) => setPop({ kind: "details", item: i, at })} />
      )}
      {editor && (
        <EventEditor
          key={editor.draft.id ?? "new"}
          draft={editor.draft}
          error={editor.error}
          customers={customers}
          people={people}
          busy={busy}
          onSave={save}
          onClose={() => setEditor(null)}
          onDelete={
            editor.draft.id
              ? () => {
                  const it = raw.find((i) => i.eventId === editor.draft.id && (!editor.draft.occurrenceStart || i.start === editor.draft.occurrenceStart));
                  if (it) askDelete(withWall([it], tz)[0]);
                }
              : undefined
          }
        />
      )}
      {scopeAsk && (
        <ScopePrompt
          action={scopeAsk.action}
          onCancel={() => {
            scopeAsk.resolve(null);
            setScopeAsk(null);
          }}
          onPick={(s) => {
            scopeAsk.resolve(s);
            setScopeAsk(null);
          }}
        />
      )}
      {confirmDel && <ConfirmDelete title={confirmDel.title} onCancel={() => setConfirmDel(null)} onYes={() => remove(confirmDel)} />}
      {help && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4" onClick={() => setHelp(false)}>
          <div role="dialog" aria-label="Keyboard shortcuts" className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-3 text-lg font-semibold">Keyboard shortcuts</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
              {[
                ["T", "Today"],
                ["J or N / K or P", "Next / previous period"],
                ["D, X, W, M, Y, A", "Day, 4 days, Week, Month, Year, Schedule"],
                ["1 – 6", "Views in menu order"],
                ["C", "Create event"],
                ["/", "Search"],
                ["Esc", "Close"],
                ["?", "This list"],
              ].map(([k, v]) => (
                <div key={k} className="contents"><dt className="font-mono text-xs text-charcoal-600">{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
            <div className="mt-4 text-right"><button type="button" onClick={() => setHelp(false)} className="btn-outline">Close</button></div>
          </div>
        </div>
      )}
      {toast && (
        <div role="status" className="fixed bottom-4 left-1/2 z-[70] w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg bg-charcoal-800 px-4 py-3 text-sm text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
