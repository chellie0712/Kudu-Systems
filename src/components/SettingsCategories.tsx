"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

/**
 * The Settings page grouped into categories that open and close (minimise).
 * Which categories are open is remembered on this device. A link such as
 * /settings#approval opens the category holding that section and scrolls to it.
 */
const STORAGE_KEY = "kudu.settings.open";

type Ctx = { open: Record<string, boolean>; toggle: (id: string) => void; setAll: (value: boolean) => void };
const AccordionContext = createContext<Ctx | null>(null);

function save(next: Record<string, boolean>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
}

export function SettingsAccordion({ ids, children }: { ids: string[]; children: React.ReactNode }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});

  // Open the category that holds the section named in the address (#approval etc.).
  const openFromHash = useCallback(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (!hash) return;
    const target = document.getElementById(hash);
    const category = target?.closest<HTMLElement>("[data-settings-category]")?.dataset.settingsCategory;
    if (!target || !category) return;
    setOpen((o) => {
      const next = { ...o, [category]: true };
      save(next);
      return next;
    });
    // Wait for the category to show before scrolling to the section.
    requestAnimationFrame(() => requestAnimationFrame(() => target.scrollIntoView({ block: "start" })));
  }, []);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (saved && typeof saved === "object") setOpen(saved);
    } catch {
      /* nothing saved */
    }
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, [openFromHash]);

  const toggle = (id: string) =>
    setOpen((o) => {
      const next = { ...o, [id]: !o[id] };
      save(next);
      return next;
    });
  const setAll = (value: boolean) => {
    const next = Object.fromEntries(ids.map((id) => [id, value]));
    save(next);
    setOpen(next);
  };

  return <AccordionContext.Provider value={{ open, toggle, setAll }}>{children}</AccordionContext.Provider>;
}

export function SettingsExpandAll() {
  const ctx = useContext(AccordionContext);
  if (!ctx) return null;
  return (
    <div className="flex gap-2">
      <button type="button" className="btn-outline py-1" onClick={() => ctx.setAll(true)}>Open all</button>
      <button type="button" className="btn-outline py-1" onClick={() => ctx.setAll(false)}>Minimise all</button>
    </div>
  );
}

export function SettingsCategory({
  id,
  title,
  contents,
  children,
}: {
  id: string;
  title: string;
  /** Short list of what is inside, shown while minimised. */
  contents: string;
  children: React.ReactNode;
}) {
  const ctx = useContext(AccordionContext);
  const isOpen = !!ctx?.open[id];
  return (
    <section data-settings-category={id} id={`cat-${id}`} className="card overflow-hidden">
      <h2>
        <button
          type="button"
          onClick={() => ctx?.toggle(id)}
          aria-expanded={isOpen}
          aria-controls={`cat-${id}-body`}
          className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-charcoal-50 ${isOpen ? "border-b border-charcoal-100 bg-charcoal-50/60" : ""}`}
        >
          <span className="h-4 w-[3px] flex-none rounded-full bg-kudu-600" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-charcoal-900">{title}</span>
            <span className="block truncate text-xs text-charcoal-500">{contents}</span>
          </span>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`h-4 w-4 flex-none text-charcoal-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
            aria-hidden
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </h2>
      {/* Kept on the page while minimised, so typed changes are not lost and #links still find their section. */}
      <div id={`cat-${id}-body`} hidden={!isOpen} className="settings-category-body space-y-4 bg-charcoal-50/40 p-4">
        {children}
      </div>
    </section>
  );
}
