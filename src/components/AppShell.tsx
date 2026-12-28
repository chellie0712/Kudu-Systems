"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Nav, menuTrail } from "@/components/Nav";
import type { Access } from "@/lib/permissions";

/**
 * The signed-in frame: a light sidebar with the logo and the grouped menu on wide screens,
 * a slide-in menu behind the ☰ button on phones, and a slim top bar.
 */
export function AppShell({
  logo,
  topBar,
  access,
  badges,
  children,
}: {
  logo: React.ReactNode;
  topBar: React.ReactNode;
  access: Access;
  badges: Record<string, { count: number; alert?: boolean }>;
  children: React.ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setMenuOpen(false), [path]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  const sidebar = (onNavigate?: () => void) => (
    <>
      <div className="flex h-16 shrink-0 items-center px-6 py-2.5">{logo}</div>
      <Nav access={access} badges={badges} onNavigate={onNavigate} />
    </>
  );

  return (
    <div className="min-h-screen md:flex">
      {/* Wide screens: fixed sidebar with its own scroll. */}
      <aside className="no-print hidden w-60 shrink-0 border-r border-charcoal-100 bg-white md:sticky md:top-0 md:flex md:h-screen md:flex-col md:overflow-y-auto">
        {sidebar()}
      </aside>

      {/* Phones: the same menu slides in from the left. */}
      {menuOpen && (
        <div className="no-print fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" className="absolute inset-0 bg-charcoal-900/40 backdrop-blur-[2px]" aria-label="Close menu" onClick={() => setMenuOpen(false)} />
          <aside className="menu-drawer relative flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto bg-white shadow-2xl">
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="absolute top-4 right-3 cursor-pointer rounded-md p-1.5 text-charcoal-400 hover:bg-charcoal-50 hover:text-charcoal-700"
              aria-label="Close menu"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            {sidebar(() => setMenuOpen(false))}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-charcoal-100 bg-white/85 px-4 backdrop-blur md:px-8">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="-ml-1 cursor-pointer rounded-md p-1.5 text-charcoal-600 hover:bg-charcoal-50 md:hidden"
            aria-label="Open menu"
          >
            <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <div className="flex h-10 items-center py-0.5 md:hidden">{logo}</div>
          <Breadcrumb access={access} />
          <div className="ml-auto flex items-center gap-2 sm:gap-3">{topBar}</div>
        </header>
        <main className="print-main w-full min-w-0 flex-1 p-4 sm:p-5 lg:p-6">{children}</main>
      </div>
    </div>
  );
}

/** The avatar button in the top bar, with the user's name, profile link and sign out. */
export function UserMenu({ name, detail, children }: { name: string; detail: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex cursor-pointer items-center gap-2.5 rounded-full py-1 pr-2 pl-1 text-left hover:bg-charcoal-50"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-charcoal-800 text-[11px] font-semibold text-white ring-2 ring-white">{initials || "?"}</span>
        <span className="hidden leading-tight sm:block">
          <span className="block text-[13px] font-medium text-charcoal-800">{name}</span>
          <span className="block text-[11px] text-charcoal-400">{detail}</span>
        </span>
        <svg className="hidden h-4 w-4 text-charcoal-400 sm:block" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-60 overflow-hidden rounded-xl border border-charcoal-100 bg-white shadow-xl shadow-charcoal-900/10">
          <div className="border-b border-charcoal-100 px-4 py-3 sm:hidden">
            <div className="text-sm font-medium text-charcoal-800">{name}</div>
            <div className="text-xs text-charcoal-400">{detail}</div>
          </div>
          <div className="p-1.5">{children}</div>
        </div>
      )}
    </div>
  );
}

/** "Sales & jobs › Invoices" at the left of the top bar, so it is always clear where you are. */
function Breadcrumb({ access }: { access: Access }) {
  const path = usePathname();
  const trail = menuTrail(access, path);
  if (!trail) return null;
  return (
    <div className="hidden items-center gap-2 text-[13px] md:flex">
      {trail.section && (
        <>
          <span className="text-charcoal-400">{trail.section}</span>
          <svg className="h-3.5 w-3.5 text-charcoal-300" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 6l6 6-6 6" />
          </svg>
        </>
      )}
      <span className="font-medium text-charcoal-700">{trail.page}</span>
    </div>
  );
}
