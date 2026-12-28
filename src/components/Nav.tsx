"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { can, type Access, type Permission } from "@/lib/permissions";

type Item = { href: string; label: string; icon: string; permission?: Permission; anyOf?: Permission[]; hideWith?: Permission };
type Group = { id: string; label?: string; items: Item[]; openByDefault?: boolean };

const icons = {
  home: "M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10",
  sparkle: "M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z",
  shield: "M9 12l2 2 4-4m5.6-4.2A12 12 0 0112 3a12 12 0 01-8.6 2.8A12 12 0 003 9c0 5.6 3.8 10.3 9 11.6 5.2-1.3 9-6 9-11.6 0-1.1-.1-2.1-.4-3.2z",
  users: "M17 20h5v-2a4 4 0 00-5-3.87M9 20H2v-2a4 4 0 015-3.87m6-4.13a4 4 0 11-8 0 4 4 0 018 0zm6 2a3 3 0 11-6 0 3 3 0 016 0z",
  quote: "M9 12h6m-6 4h6M7 3h7l5 5v13a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1z",
  jobcard: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
  invoice: "M9 14l2 2 4-4M4 4h16v16l-3-2-3 2-2-2-2 2-3-2-3 2z",
  calendar: "M8 7V3m8 4V3M4 11h16M5 5h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z",
  query: "M8 10h8M8 14h5M21 12c0 4.4-4 8-9 8a9.9 9.9 0 01-4-.8L3 20l1.3-3.9A7.5 7.5 0 013 12c0-4.4 4-8 9-8s9 3.6 9 8z",
  task: "M9 11l3 3 8-8M20 12v7a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1h11",
  form: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2M9 12h6M9 16h4",
  document: "M7 3h7l5 5v13a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1zm7 0v5h5M9 13h6M9 17h6",
  workflow: "M4 6h6v4H4zM14 14h6v4h-6zM7 10v4a2 2 0 002 2h5M17 14V8a2 2 0 00-2-2h-5",
  report: "M4 20h16M7 16V10m5 6V5m5 11v-4",
  pulse: "M3 12h4l3-8 4 16 3-8h4",
  megaphone: "M3 11v2a1 1 0 001 1h2l5 4V6L6 10H4a1 1 0 00-1 1zm13-3a5 5 0 010 8m3-11a9 9 0 010 14",
  mail: "M3 7l9 6 9-6M5 5h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2z",
  ledger: "M4 4h16v16H4zM4 9h16M9 9v11M14 13h3M14 16h3",
  coin: "M12 8c-2 0-3 .9-3 2s1 1.7 3 2 3 .9 3 2-1 2-3 2m0-8c1.1 0 2.1.4 2.6 1M12 8V6m0 10v2m0-2c-1.1 0-2.1-.4-2.6-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  box: "M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4",
  cart: "M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.3 2.3c-.6.6-.2 1.7.7 1.7H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z",
  van: "M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 100-4 2 2 0 000 4zm10 0a2 2 0 100-4 2 2 0 000 4z",
  receipt: "M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z",
  leave: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6",
  cog: "M10.3 4.3a1.7 1.7 0 013.4 0 1.7 1.7 0 002.6 1.1 1.7 1.7 0 012.4 2.4 1.7 1.7 0 001 2.5 1.7 1.7 0 010 3.4 1.7 1.7 0 00-1 2.6 1.7 1.7 0 01-2.4 2.4 1.7 1.7 0 00-2.6 1 1.7 1.7 0 01-3.4 0 1.7 1.7 0 00-2.5-1 1.7 1.7 0 01-2.4-2.4 1.7 1.7 0 00-1.1-2.6 1.7 1.7 0 010-3.4 1.7 1.7 0 001.1-2.5 1.7 1.7 0 012.4-2.4 1.7 1.7 0 002.5-1.1zM15 12a3 3 0 11-6 0 3 3 0 016 0z",
};

/** The menu, grouped by kind of work. Each entry shows only to users whose role allows it. */
const groups: Group[] = [
  {
    id: "home",
    items: [
      { href: "/", label: "Dashboard", icon: icons.home },
      {
        anyOf: ["invoices.approve", "quotations.approve", "purchases.approve", "expenses.approve", "leave.approve"],
        href: "/approvals",
        label: "Approvals",
        icon: icons.shield,
      },
      { permission: "ai.use", href: "/copilot", label: "Copilot", icon: icons.sparkle },
    ],
  },
  {
    id: "sales",
    label: "Sales & jobs",
    openByDefault: true,
    items: [
      { permission: "customers.view", href: "/customers", label: "Customers", icon: icons.users },
      { permission: "quotations.view", href: "/quotations", label: "Quotations", icon: icons.quote },
      { href: "/job-cards", label: "Job cards", icon: icons.jobcard },
      { permission: "invoices.view", href: "/invoices", label: "Invoices", icon: icons.invoice },
      { href: "/calendar", label: "Calendar", icon: icons.calendar },
    ],
  },
  {
    id: "work",
    label: "Work & team",
    openByDefault: true,
    items: [
      { permission: "tasks.view", href: "/tasks", label: "Tasks", icon: icons.task },
      { permission: "queries.view", href: "/queries", label: "Queries", icon: icons.query },
      { permission: "forms.fill", href: "/forms", label: "Forms", icon: icons.form },
      { permission: "documents.view", href: "/documents", label: "Documents", icon: icons.document },
      { permission: "leave.request", href: "/leave", label: "Leave", icon: icons.leave },
    ],
  },
  {
    id: "stock",
    label: "Stock",
    items: [
      { permission: "inventory.view", href: "/inventory", label: "Inventory", icon: icons.box },
      { permission: "purchases.view", href: "/purchase-orders", label: "Purchase orders", icon: icons.cart },
      { permission: "stock.use", hideWith: "inventory.view", href: "/inventory/van", label: "My van", icon: icons.van },
    ],
  },
  {
    id: "finance",
    label: "Finance",
    items: [
      { permission: "ledger.view", href: "/accounting", label: "Accounting", icon: icons.ledger },
      { permission: "expenses.manage", href: "/expenses", label: "Expenses", icon: icons.coin },
      { permission: "expenses.claim", href: "/claims", label: "Expense claims", icon: icons.receipt },
    ],
  },
  {
    id: "marketing",
    label: "Marketing",
    items: [
      { permission: "reports.view", href: "/marketing", label: "Overview", icon: icons.megaphone },
      { permission: "campaigns.edit", href: "/marketing/email", label: "Email campaigns", icon: icons.mail },
    ],
  },
  {
    id: "insights",
    label: "Reports & automation",
    items: [
      { permission: "reports.view", href: "/reports", label: "Reports", icon: icons.report },
      { permission: "reports.view", href: "/monitor", label: "Process monitor", icon: icons.pulse },
      { permission: "workflows.manage", href: "/workflows", label: "Workflows", icon: icons.workflow },
    ],
  },
];

const settingsItem: Item = { permission: "settings.manage", href: "/settings", label: "Settings", icon: icons.cog };

const STORAGE_KEY = "kudu.menu.open";

function allowed(access: Access, item: Item) {
  return (
    (!item.permission || can(access, item.permission)) &&
    (!item.anyOf || item.anyOf.some((p) => can(access, p))) &&
    !(item.hideWith && can(access, item.hideWith))
  );
}

/** The menu section and entry that the page at `path` belongs to. */
export function menuTrail(access: Access, path: string): { section?: string; page: string } | null {
  const entries = [...groups.flatMap((g) => g.items.filter((i) => allowed(access, i)).map((i) => ({ item: i, section: g.label }))), { item: settingsItem, section: undefined }];
  const hits = entries.filter(({ item }) => (item.href === "/" ? path === "/" : path === item.href || path.startsWith(`${item.href}/`)));
  const best = hits.sort((a, b) => b.item.href.length - a.item.href.length)[0];
  if (!best) return null;
  return { section: best.section, page: best.item.href === "/marketing" ? "Marketing" : best.item.label };
}

function Icon({ d, className = "h-[18px] w-[18px]" }: { d: string; className?: string }) {
  return (
    <svg className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={1.7} viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

export function Nav({
  access,
  badges = {},
  onNavigate,
}: {
  access: Access;
  badges?: Record<string, { count: number; alert?: boolean }>;
  onNavigate?: () => void;
}) {
  const path = usePathname();
  const visibleGroups = groups.map((g) => ({ ...g, items: g.items.filter((i) => allowed(access, i)) })).filter((g) => g.items.length > 0);
  const all = [...visibleGroups.flatMap((g) => g.items), ...(allowed(access, settingsItem) ? [settingsItem] : [])];

  // The most specific menu entry wins (Marketing overview vs Email campaigns).
  const matches = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
  const isActive = (item: Item) => matches(item.href) && !all.some((o) => o.href.length > item.href.length && o.href.startsWith(item.href) && matches(o.href));

  // Which sections are open: the user's own choice (kept on this device), else the defaults.
  const [open, setOpen] = useState<Record<string, boolean>>(() => Object.fromEntries(groups.map((g) => [g.id, !!g.openByDefault])));
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (saved && typeof saved === "object") setOpen((o) => ({ ...o, ...saved }));
    } catch {
      /* nothing saved */
    }
  }, []);
  const toggle = (id: string) =>
    setOpen((o) => {
      const next = { ...o, [id]: !o[id] };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* private mode */
      }
      return next;
    });

  const link = (item: Item) => {
    const active = isActive(item);
    const badge = badges[item.href];
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={`group relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13.5px] font-medium transition-colors ${
          active ? "bg-kudu-50 text-kudu-700" : "text-charcoal-600 hover:bg-charcoal-50 hover:text-charcoal-900"
        }`}
      >
        {active && <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-kudu-600" aria-hidden />}
        <Icon d={item.icon} className={`h-[18px] w-[18px] ${active ? "text-kudu-600" : "text-charcoal-400 group-hover:text-charcoal-600"}`} />
        <span className="truncate">{item.label}</span>
        {badge?.count ? (
          <span
            className={`ml-auto min-w-5 rounded-full px-1.5 py-px text-center text-[11px] font-semibold ${
              badge.alert ? "bg-kudu-600 text-white" : "bg-charcoal-100 text-charcoal-600"
            }`}
          >
            {badge.count}
          </span>
        ) : null}
      </Link>
    );
  };

  return (
    <nav className="flex flex-1 flex-col gap-1 px-3 pb-4" aria-label="Main menu">
      {visibleGroups.map((g) => {
        if (!g.label) return <div key={g.id} className="space-y-0.5 pb-2">{g.items.map(link)}</div>;
        const hasActive = g.items.some(isActive);
        const expanded = open[g.id] || hasActive;
        const hidden = g.items.reduce((n, i) => n + (badges[i.href]?.count ?? 0), 0);
        const hiddenAlert = g.items.some((i) => badges[i.href]?.alert);
        return (
          <div key={g.id} className="border-t border-charcoal-100 pt-2 pb-1">
            <button
              type="button"
              onClick={() => toggle(g.id)}
              aria-expanded={expanded}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-[11px] font-semibold tracking-[0.08em] text-charcoal-400 uppercase hover:text-charcoal-700"
            >
              {g.label}
              {!expanded && hidden > 0 && (
                <span className={`rounded-full px-1.5 text-[10px] tracking-normal ${hiddenAlert ? "bg-kudu-600 text-white" : "bg-charcoal-100 text-charcoal-600"}`}>{hidden}</span>
              )}
              <svg className={`ml-auto h-3.5 w-3.5 transition-transform ${expanded ? "" : "-rotate-90"}`} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
              </svg>
            </button>
            {expanded && <div className="mt-0.5 space-y-0.5">{g.items.map(link)}</div>}
          </div>
        );
      })}
      {allowed(access, settingsItem) && <div className="mt-auto border-t border-charcoal-100 pt-2">{link(settingsItem)}</div>}
    </nav>
  );
}
