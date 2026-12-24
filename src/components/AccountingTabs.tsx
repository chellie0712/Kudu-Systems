import Link from "next/link";

const TABS = [
  { href: "/accounting", label: "Overview" },
  { href: "/accounting/accounts", label: "Chart of accounts" },
  { href: "/accounting/journals", label: "Journals" },
  { href: "/accounting/suppliers", label: "Suppliers" },
  { href: "/accounting/bills", label: "Bills" },
  { href: "/accounting/banking", label: "Banking" },
  { href: "/accounting/reports", label: "Reports" },
  { href: "/accounting/setup", label: "Setup" },
];

/** Sub-menu for the Accounting pages. */
export function AccountingTabs({ active }: { active: string }) {
  return (
    <div className="no-print mb-6 flex flex-wrap gap-1 border-b border-charcoal-200">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${active === t.href || (t.href === "/accounting/reports" && active.startsWith(t.href)) ? "border-kudu-600 text-kudu-700" : "border-transparent text-charcoal-500 hover:text-charcoal-800"}`}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
