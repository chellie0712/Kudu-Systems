"use client";

// A location field with an address drop-down, as in Google Maps / Google Calendar.
// Typing searches addresses and places; picking one saves the address and its exact spot
// (for Google Maps / Waze directions). Typing without picking still works: then only the text is kept.
import { useEffect, useId, useRef, useState } from "react";
import type { MapPlace } from "@/lib/maps";

type Suggestion = { id: string; main: string; secondary: string; lat?: number; lng?: number };
export type PlaceValue = { address: string; lat: number | null; lng: number | null; placeId: string };

const newSession = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}${Math.random()}`.replace(/\D/g, "").slice(0, 32));

export function LocationInput({
  value: controlled,
  defaultValue,
  onChange,
  name,
  placeholder = "Add location",
  className = "input",
  ariaLabel = "Location",
}: {
  value?: PlaceValue;
  defaultValue?: MapPlace;
  onChange?: (v: PlaceValue) => void;
  /** For plain forms: also sends <name>, <name>Lat, <name>Lng and <name>PlaceId. */
  name?: string;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}) {
  const [own, setOwn] = useState<PlaceValue>({ address: defaultValue?.address ?? "", lat: defaultValue?.lat ?? null, lng: defaultValue?.lng ?? null, placeId: defaultValue?.placeId ?? "" });
  const v = controlled ?? own;
  const set = (n: PlaceValue) => {
    if (!controlled) setOwn(n);
    onChange?.(n);
  };

  const [list, setList] = useState<Suggestion[]>([]);
  const [provider, setProvider] = useState<"google" | "osm">("google");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const session = useRef(newSession());
  const typed = useRef(false); // only search after the person types, not for a saved value
  const listId = useId();
  const wrap = useRef<HTMLDivElement>(null);

  // Search as they type, a moment after they stop.
  useEffect(() => {
    if (!typed.current) return;
    const q = v.address.trim();
    if (q.length < 3) {
      setList([]);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const res = await fetch(`/api/places?q=${encodeURIComponent(q)}&session=${session.current}`, { signal: ctl.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Map search failed.");
        setProvider(data.provider);
        setList(data.suggestions);
        setActive(-1);
        setOpen(true);
        setError("");
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setList([]);
          setError((e as Error).message);
        }
      } finally {
        setBusy(false);
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [v.address]);

  // Close when clicking elsewhere.
  useEffect(() => {
    const f = (e: MouseEvent) => wrap.current && !wrap.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", f);
    return () => document.removeEventListener("mousedown", f);
  }, []);

  const pick = async (s: Suggestion) => {
    setOpen(false);
    typed.current = false;
    const label = [s.main, s.secondary].filter(Boolean).join(", ");
    if (typeof s.lat === "number" && typeof s.lng === "number") {
      set({ address: label, lat: s.lat, lng: s.lng, placeId: "" });
      return;
    }
    set({ address: label, lat: null, lng: null, placeId: s.id });
    try {
      const res = await fetch(`/api/places?id=${encodeURIComponent(s.id)}&session=${session.current}`);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      set({ address: d.address || label, lat: d.lat, lng: d.lng, placeId: d.placeId || s.id });
    } catch {
      // Keep the text and the place id: directions still find it.
    } finally {
      session.current = newSession(); // a Google search "session" ends with the pick
    }
  };

  const linked = v.lat !== null || Boolean(v.placeId);
  return (
    <div ref={wrap} className="relative">
      <div className="relative">
        <input
          aria-label={ariaLabel}
          role="combobox"
          aria-expanded={open && list.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          value={v.address}
          placeholder={placeholder}
          className={`${className} ${linked ? "pr-8" : ""}`}
          onChange={(e) => {
            typed.current = true;
            // Changed by hand: no longer the place that was picked.
            set({ address: e.target.value, lat: null, lng: null, placeId: "" });
          }}
          onFocus={() => list.length > 0 && setOpen(true)}
          onKeyDown={(e) => {
            if (!open || list.length === 0) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => (a + 1) % list.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a <= 0 ? list.length - 1 : a - 1));
            } else if (e.key === "Enter" && active >= 0) {
              e.preventDefault();
              pick(list[active]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        {linked && (
          <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-emerald-600" title="Linked to the map">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s7-6.1 7-12a7 7 0 10-14 0c0 5.9 7 12 7 12z" /><path d="M9.5 9l2 2 3.5-3.5" /></svg>
          </span>
        )}
      </div>
      {name && (
        <>
          <input type="hidden" name={name} value={v.address} />
          <input type="hidden" name={`${name}Lat`} value={v.lat ?? ""} />
          <input type="hidden" name={`${name}Lng`} value={v.lng ?? ""} />
          <input type="hidden" name={`${name}PlaceId`} value={v.placeId} />
        </>
      )}
      {open && (list.length > 0 || busy) && (
        <div id={listId} role="listbox" aria-label="Address suggestions" className="absolute left-0 right-0 top-full z-[70] mt-1 overflow-hidden rounded-lg bg-white shadow-xl ring-1 ring-black/10">
          {list.map((s, i) => (
            <button
              key={s.id + i}
              type="button"
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(s)}
              className={`flex w-full items-start gap-2.5 px-3 py-2 text-left text-[13px] ${i === active ? "bg-charcoal-50" : ""}`}
            >
              <svg viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0 text-charcoal-400" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s7-6.1 7-12a7 7 0 10-14 0c0 5.9 7 12 7 12zM12 11a2 2 0 100-4 2 2 0 000 4z" /></svg>
              <span className="min-w-0">
                <span className="block truncate font-medium text-charcoal-900">{s.main}</span>
                {s.secondary && <span className="block truncate text-xs text-charcoal-500">{s.secondary}</span>}
              </span>
            </button>
          ))}
          {busy && list.length === 0 && <div className="px-3 py-2 text-xs text-charcoal-500">Searching…</div>}
          <div className="border-t border-charcoal-100 px-3 py-1 text-right text-[10px] text-charcoal-400">{provider === "google" ? "powered by Google" : "© OpenStreetMap contributors"}</div>
        </div>
      )}
      {error && <p className="mt-1 text-xs text-charcoal-500">{error}</p>}
    </div>
  );
}
