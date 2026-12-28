"use client";

// Popovers and dialogs: quick add, event details, a day's list, "which events?" for repeating
// events, and the full event editor.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { EVENT_COLORS, CALENDARS } from "@/lib/calendar/colors";
import { DirectionsLink } from "@/components/Directions";
import { LocationInput } from "@/components/LocationInput";
import { DAY, wallOfKey } from "@/lib/calendar/time";
import { applyPreset, presetLabels, type Draft } from "./draft";
import { coversDay, fmtWallDate, fmtWallTime, whenText, type WItem } from "./shared";
import type { Anchor, NewRange } from "./types";

const useIsPhone = () => {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 639px)");
    const f = () => setPhone(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return phone;
};

/** Beside the click on a computer; a sheet from the bottom on a phone. */
export function Popover({ at, onClose, children, width = 380, label }: { at: Anchor; onClose: () => void; children: React.ReactNode; width?: number; label: string }) {
  const phone = useIsPhone();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // A tap that opened it is followed by a click on the same spot: don't let that close it.
  const [openedAt] = useState(() => Date.now());
  useEffect(() => {
    if (phone || !ref.current) return;
    const h = ref.current.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = at.x + 16;
    if (left + width > vw - 8) left = Math.max(8, at.x - width - 16);
    const top = Math.min(Math.max(8, at.y - 40), Math.max(8, vh - h - 8));
    setPos({ left, top });
  }, [at, phone, width]);
  return (
    <>
      <div className={`fixed inset-0 z-40 ${phone ? "bg-black/30" : ""}`} onClick={() => Date.now() - openedAt > 400 && onClose()} />
      <div
        ref={ref}
        role="dialog"
        aria-label={label}
        className={phone ? "fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl" : "fixed z-50 max-h-[90vh] overflow-y-auto rounded-xl bg-white p-4 shadow-2xl ring-1 ring-black/5"}
        style={phone ? undefined : { width, left: pos?.left ?? -9999, top: pos?.top ?? 0 }}
      >
        {children}
      </div>
    </>
  );
}

const IconBtn = ({ label, onClick, children, testid }: { label: string; onClick: () => void; children: React.ReactNode; testid?: string }) => (
  <button type="button" onClick={onClick} title={label} aria-label={label} data-testid={testid} className="flex h-9 w-9 items-center justify-center rounded-full text-charcoal-600 hover:bg-charcoal-100">
    {children}
  </button>
);
const Svg = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
const ICON = {
  edit: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  close: "M6 6l12 12M18 6L6 18",
  clock: "M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z",
  repeat: "M17 2l3 3-3 3M3 11V9a4 4 0 014-4h13M7 22l-3-3 3-3M21 13v2a4 4 0 01-4 4H4",
  person: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  pin: "M12 21s7-6.1 7-12a7 7 0 10-14 0c0 5.9 7 12 7 12zM12 11a2 2 0 100-4 2 2 0 000 4z",
  text: "M4 6h16M4 12h16M4 18h10",
  cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  building: "M4 21V5l8-2v18M12 9h8v12M8 9h0M8 13h0M8 17h0M16 13h0M16 17h0",
};

export function QuickCreate({ range, at, onSave, onMore, onClose, busy }: { range: NewRange; at: Anchor; onSave: (title: string) => void; onMore: (title: string) => void; onClose: () => void; busy: boolean }) {
  const [title, setTitle] = useState("");
  const when: WItem = { ws: range.ws, we: range.we, allDay: range.allDay } as WItem;
  return (
    <Popover at={at} onClose={onClose} label="New event">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(title);
        }}
      >
        <div className="flex justify-end"><IconBtn label="Close" onClick={onClose}><Svg d={ICON.close} /></IconBtn></div>
        <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add title" aria-label="Title" className="w-full border-b-2 border-charcoal-200 py-1.5 text-xl outline-none focus:border-kudu-600" />
        <div className="mt-3 flex items-center gap-3 text-sm text-charcoal-700"><Svg d={ICON.clock} />{whenText(when)}</div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => onMore(title)} className="btn-outline">More options</button>
          <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </Popover>
  );
}

export function Details({ item, at, onClose, onEdit, onDelete, onDuplicate }: { item: WItem; at: Anchor; onClose: () => void; onEdit: () => void; onDelete: () => void; onDuplicate: () => void }) {
  const cal = CALENDARS.find((c) => c.key === item.calendar);
  return (
    <Popover at={at} onClose={onClose} width={420} label="Event details">
      <div className="-mt-1 -mr-1 flex justify-end">
        {item.canEdit && <IconBtn label="Edit event" onClick={onEdit} testid="details-edit"><Svg d={ICON.edit} /></IconBtn>}
        {item.canEdit && <IconBtn label="Delete event" onClick={onDelete} testid="details-delete"><Svg d={ICON.trash} /></IconBtn>}
        {item.canEdit && <IconBtn label="Duplicate" onClick={onDuplicate}><Svg d="M8 8h12v12H8zM4 16V4h12" /></IconBtn>}
        <IconBtn label="Close" onClick={onClose}><Svg d={ICON.close} /></IconBtn>
      </div>
      <div className="flex gap-3">
        <span className="mt-1.5 h-4 w-4 shrink-0 rounded" style={{ background: item.bg, outline: "1px solid #0001" }} />
        <div className="min-w-0">
          <h3 className="text-xl leading-snug text-charcoal-900">{item.title || "(no title)"}</h3>
          <p className="text-sm text-charcoal-600">{whenText(item)}</p>
          {item.repeatText && <p className="text-sm text-charcoal-600">{item.repeatText}</p>}
        </div>
      </div>
      <div className="mt-3 space-y-2 text-sm text-charcoal-700">
        {item.customerName && (
          <Row icon={ICON.building}>
            <Link href={`/customers/${item.customerId}`} className="text-kudu-700 hover:underline">{item.customerName}</Link>
          </Row>
        )}
        {item.assignedName && <Row icon={ICON.person}>{item.calendar === "jobs" ? "Technician: " : item.calendar === "leave" ? "" : "Assigned to "}{item.assignedName}</Row>}
        {item.location && (
          <Row icon={ICON.pin}>
            <DirectionsLink place={{ address: item.location, lat: item.locationLat, lng: item.locationLng, placeId: item.locationPlaceId }} />
          </Row>
        )}
        {item.description && <Row icon={ICON.text}><span className="whitespace-pre-wrap">{item.description}</span></Row>}
        <Row icon={ICON.cal}>
          {cal?.label}
          {item.google && <span className="ml-2 rounded bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-700">in Google Calendar</span>}
        </Row>
      </div>
      {item.link && (
        <div className="mt-4 flex justify-end">
          <Link href={item.link} className="btn-primary">{item.calendar === "jobs" ? "Open job card" : item.calendar === "leave" ? "Open leave" : "Open"}</Link>
        </div>
      )}
      {item.calendar === "jobs" && <p className="mt-3 text-xs text-charcoal-500">{item.canMove ? "Drag it on the calendar to reschedule. " : ""}Change other details on the job card.</p>}
    </Popover>
  );
}

const Row = ({ icon, children }: { icon: string; children: React.ReactNode }) => (
  <div className="flex items-start gap-3"><span className="shrink-0 text-charcoal-400"><Svg d={icon} /></span><div className="min-w-0 pt-0.5">{children}</div></div>
);

export function DayList({ day, at, items, onClose, onOpen }: { day: number; at: Anchor; items: WItem[]; onClose: () => void; onOpen: (i: WItem, at: Anchor) => void }) {
  const list = items.filter((i) => coversDay(i, day)).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.ws - b.ws);
  return (
    <Popover at={at} onClose={onClose} width={260} label="Events on this day">
      <div className="mb-2 text-center">
        <div className="text-xs font-semibold uppercase text-charcoal-500">{fmtWallDate(day, { weekday: "short" })}</div>
        <div className="text-2xl text-charcoal-800">{new Date(day).getUTCDate()}</div>
      </div>
      {list.length === 0 && <p className="py-2 text-center text-sm text-charcoal-500">Nothing on this day.</p>}
      <div className="space-y-1">
        {list.map((i) => (
          <button key={i.key} type="button" onClick={(e) => onOpen(i, { x: e.clientX, y: e.clientY })} className="block w-full truncate rounded px-2 py-1 text-left text-xs font-medium" style={i.allDay || i.we - i.ws >= DAY ? { background: i.bg, color: i.text } : undefined}>
            {!(i.allDay || i.we - i.ws >= DAY) && <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: i.bg }} />}
            {!i.allDay && <span className="mr-1 opacity-80">{fmtWallTime(i.ws)}</span>}
            {i.title || "(no title)"}
          </button>
        ))}
      </div>
    </Popover>
  );
}

export type Scope = "this" | "following" | "all";
export function ScopePrompt({ action, onPick, onCancel }: { action: "edit" | "move" | "delete"; onPick: (s: Scope) => void; onCancel: () => void }) {
  const [scope, setScope] = useState<Scope>("this");
  const verb = action === "delete" ? "Delete" : action === "move" ? "Move" : "Edit";
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4" onClick={onCancel}>
      <div role="dialog" aria-label={`${verb} repeating event`} className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-lg font-semibold">{verb} repeating event</h3>
        {(
          [
            ["this", "This event"],
            ["following", "This and following events"],
            ["all", "All events"],
          ] as [Scope, string][]
        ).map(([k, label]) => (
          <label key={k} className="flex items-center gap-3 py-1.5 text-sm">
            <input type="radio" name="scope" checked={scope === k} onChange={() => setScope(k)} className="h-4 w-4 accent-kudu-600" />
            {label}
          </label>
        ))}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn-outline">Cancel</button>
          <button type="button" onClick={() => onPick(scope)} className="btn-primary">OK</button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDelete({ title, onYes, onCancel }: { title: string; onYes: () => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4" onClick={onCancel}>
      <div role="dialog" aria-label="Delete event" className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <p className="text-sm">Delete “{title || "(no title)"}”? If it is in Google Calendar, it is removed there too.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="btn-outline">Cancel</button>
          <button type="button" onClick={onYes} className="btn-primary">Delete</button>
        </div>
      </div>
    </div>
  );
}

const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function EventEditor({
  draft: initial,
  customers,
  people,
  busy,
  error,
  onSave,
  onDelete,
  onClose,
}: {
  draft: Draft;
  customers: { id: string; name: string }[];
  people: { id: string; name: string }[];
  busy: boolean;
  error: string;
  onSave: (d: Draft) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [d, setD] = useState(initial);
  const [custFilter, setCustFilter] = useState("");
  const up = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const shownCustomers = custFilter ? customers.filter((c) => c.id === d.customerId || c.name.toLowerCase().includes(custFilter.toLowerCase())).slice(0, 300) : customers;

  // Moving the start keeps the length, as Google does.
  const setStartDate = (v: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return up({ startDate: v });
    const shift = wallOfKey(v) - wallOfKey(d.startDate);
    const end = Number.isFinite(shift) && /^\d{4}-\d{2}-\d{2}$/.test(d.endDate) ? new Date(wallOfKey(d.endDate) + shift).toISOString().slice(0, 10) : v;
    setD((x) => {
      const next = { ...x, startDate: v, endDate: end };
      return x.preset && x.preset !== "CUSTOM" ? applyPreset(next, x.preset) : next;
    });
  };
  const setStartTime = (v: string) => {
    const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const len = mins(d.endTime) - mins(d.startTime);
    if (d.startDate === d.endDate && len > 0 && /^\d\d:\d\d$/.test(v)) {
      const e = mins(v) + len;
      if (e < 24 * 60) return up({ startTime: v, endTime: `${String(Math.floor(e / 60)).padStart(2, "0")}:${String(e % 60).padStart(2, "0")}` });
    }
    up({ startTime: v });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/30 sm:items-start sm:p-6" onClick={onClose}>
      <form
        role="dialog"
        aria-label={d.id ? "Edit event" : "New event"}
        className="flex w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl sm:max-h-[calc(100vh-3rem)] sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onSave(d);
        }}
      >
        <div className="flex items-center gap-2 border-b border-charcoal-100 px-4 py-3">
          <IconBtn label="Close" onClick={onClose}><Svg d={ICON.close} /></IconBtn>
          <input autoFocus value={d.title} onChange={(e) => up({ title: e.target.value })} placeholder="Add title" aria-label="Title" className="min-w-0 flex-1 border-b-2 border-charcoal-200 py-1 text-xl outline-none focus:border-kudu-600" />
          <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm">
          {error && <p className="rounded bg-red-50 px-3 py-2 text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" aria-label="Start date" value={d.startDate} onChange={(e) => setStartDate(e.target.value)} className="input w-auto" />
            {!d.allDay && <input type="time" aria-label="Start time" step={900} value={d.startTime} onChange={(e) => setStartTime(e.target.value)} className="input w-auto" />}
            <span className="text-charcoal-500">to</span>
            {!d.allDay && <input type="time" aria-label="End time" step={900} value={d.endTime} onChange={(e) => up({ endTime: e.target.value })} className="input w-auto" />}
            <input type="date" aria-label="End date" value={d.endDate} onChange={(e) => up({ endDate: e.target.value })} className="input w-auto" />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={d.allDay} onChange={(e) => up({ allDay: e.target.checked })} className="h-4 w-4 accent-kudu-600" /> All day
            </label>
            <select aria-label="Repeat" value={d.preset} onChange={(e) => setD(applyPreset(d, e.target.value as Draft["preset"]))} className="input w-auto">
              {presetLabels(d.startDate).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </div>
          {d.preset === "CUSTOM" && (
            <div className="space-y-3 rounded-lg border border-charcoal-100 bg-charcoal-50 p-3" data-testid="custom-repeat">
              <div className="flex flex-wrap items-center gap-2">
                Repeat every
                <input type="number" min={1} max={99} aria-label="Repeat every" value={d.repeatInterval} onChange={(e) => up({ repeatInterval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })} className="input w-20" />
                <select aria-label="Repeat unit" value={d.repeat} onChange={(e) => up({ repeat: e.target.value as Draft["repeat"] })} className="input w-auto">
                  <option value="DAILY">{d.repeatInterval > 1 ? "days" : "day"}</option>
                  <option value="WEEKLY">{d.repeatInterval > 1 ? "weeks" : "week"}</option>
                  <option value="MONTHLY">{d.repeatInterval > 1 ? "months" : "month"}</option>
                  <option value="YEARLY">{d.repeatInterval > 1 ? "years" : "year"}</option>
                </select>
              </div>
              {d.repeat === "WEEKLY" && (
                <div className="flex items-center gap-1">
                  <span className="mr-2">On</span>
                  {WEEKDAY_LETTERS.map((l, i) => {
                    const on = d.repeatDays.includes(i);
                    return (
                      <button
                        key={i}
                        type="button"
                        aria-pressed={on}
                        title={WEEKDAY_NAMES[i]}
                        aria-label={WEEKDAY_NAMES[i]}
                        onClick={() => up({ repeatDays: on ? d.repeatDays.filter((x) => x !== i) : [...d.repeatDays, i].sort() })}
                        className={`h-8 w-8 rounded-full text-xs font-semibold ${on ? "bg-kudu-600 text-white" : "bg-white text-charcoal-600 ring-1 ring-charcoal-200"}`}
                      >
                        {l}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="space-y-1.5">
                <div>Ends</div>
                <label className="flex items-center gap-2"><input type="radio" checked={d.ends === "never"} onChange={() => up({ ends: "never" })} className="accent-kudu-600" /> Never</label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={d.ends === "on"} onChange={() => up({ ends: "on" })} className="accent-kudu-600" /> On
                  <input type="date" aria-label="Ends on" value={d.repeatUntil} onChange={(e) => up({ repeatUntil: e.target.value, ends: "on" })} className="input w-auto py-1" />
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={d.ends === "after"} onChange={() => up({ ends: "after" })} className="accent-kudu-600" /> After
                  <input type="number" min={1} max={999} aria-label="Occurrences" value={d.repeatCount} onChange={(e) => up({ repeatCount: Math.max(1, Math.min(999, Number(e.target.value) || 1)), ends: "after" })} className="input w-20 py-1" /> times
                </label>
              </div>
            </div>
          )}
          <Field icon={ICON.building} label="Customer">
            <div className="flex flex-col gap-1 sm:flex-row">
              {customers.length > 30 && <input type="search" placeholder="Find customer…" aria-label="Find customer" value={custFilter} onChange={(e) => setCustFilter(e.target.value)} className="input sm:w-44" />}
              <select aria-label="Customer" value={d.customerId} onChange={(e) => up({ customerId: e.target.value })} className="input">
                <option value="">No customer</option>
                {shownCustomers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </Field>
          {people.length > 0 && (
            <Field icon={ICON.person} label="Assigned to">
              <select aria-label="Assigned to" value={d.assignedToId} onChange={(e) => up({ assignedToId: e.target.value })} className="input">
                <option value="">Nobody</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
          )}
          <Field icon={ICON.pin} label="Location">
            <LocationInput
              value={{ address: d.location, lat: d.locationLat, lng: d.locationLng, placeId: d.locationPlaceId }}
              onChange={(p) => up({ location: p.address, locationLat: p.lat, locationLng: p.lng, locationPlaceId: p.placeId })}
            />
          </Field>
          <Field icon={ICON.text} label="Description">
            <textarea aria-label="Description" value={d.description} onChange={(e) => up({ description: e.target.value })} placeholder="Add description" rows={4} className="input" />
          </Field>
          <Field icon={ICON.cal} label="Colour">
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Colour">
              <button type="button" role="radio" aria-checked={!d.color} onClick={() => up({ color: "" })} title="Calendar colour" className={`h-7 rounded-full border px-2 text-xs ${!d.color ? "border-kudu-600 text-kudu-700" : "border-charcoal-200 text-charcoal-600"}`}>Default</button>
              {EVENT_COLORS.map((c) => (
                <button key={c.key} type="button" role="radio" aria-checked={d.color === c.key} aria-label={c.label} title={c.label} onClick={() => up({ color: c.key })} className="flex h-7 w-7 items-center justify-center rounded-full text-xs text-white" style={{ background: c.bg }}>
                  {d.color === c.key ? "✓" : ""}
                </button>
              ))}
            </div>
          </Field>
          {onDelete && (
            <div className="border-t border-charcoal-100 pt-3">
              <button type="button" onClick={onDelete} className="text-sm font-medium text-red-700 hover:underline">Delete event</button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}

const Field = ({ icon, label, children }: { icon: string; label: string; children: React.ReactNode }) => (
  <div className="flex items-start gap-3">
    <span className="mt-2 shrink-0 text-charcoal-400" title={label}><Svg d={icon} /></span>
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);
