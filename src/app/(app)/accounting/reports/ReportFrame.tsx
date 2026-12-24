import Link from "next/link";
import { AccountingTabs } from "@/components/AccountingTabs";
import { PrintButton } from "@/components/ConfirmButton";
import { Flash, PageHeader } from "@/components/ui";
import type { ReportPeriod } from "./period";

export const REPORTS = [
  { href: "/accounting/reports/income-statement", label: "Income statement" },
  { href: "/accounting/reports/balance-sheet", label: "Balance sheet" },
  { href: "/accounting/reports/cash-flow", label: "Cash flow" },
  { href: "/accounting/reports/vat201", label: "VAT201 worksheet" },
  { href: "/accounting/reports/aged-debtors", label: "Aged debtors" },
];

/** Page frame for an accounting report: title, report switcher, period choice, print. */
export function ReportFrame({ path, title, subtitle, period, atDateOnly, company, error, children }: { path: string; title: string; subtitle: string; period?: ReportPeriod; atDateOnly?: boolean; company: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="max-w-5xl">
      <PageHeader title="Accounting" subtitle="Reports from the books." actions={<PrintButton />} />
      <AccountingTabs active="/accounting/reports" />
      {error && <Flash message={`Latest changes could not be posted: ${error}`} tone="error" />}
      <div className="no-print mb-4 flex flex-wrap gap-2">
        {REPORTS.map((r) => (
          <Link key={r.href} href={r.href} className={`rounded-full px-3 py-1 text-sm font-medium ${r.href === path ? "bg-charcoal-800 text-white" : "bg-white text-charcoal-600 ring-1 ring-charcoal-200 hover:text-kudu-600"}`}>{r.label}</Link>
        ))}
      </div>
      {period && (
        <div className="no-print mb-6 flex flex-wrap items-end gap-2">
          {!atDateOnly && period.presets.map((p) => (
            <Link key={p.label} href={`${path}?from=${p.from}&to=${p.to}`} className={`rounded-full px-3 py-1 text-xs font-medium ${p.from === period.fromDay && p.to === period.toDay ? "bg-kudu-600 text-white" : "bg-white text-charcoal-600 ring-1 ring-charcoal-200"}`}>{p.label}</Link>
          ))}
          <form className="ml-auto flex flex-wrap items-end gap-2">
            {!atDateOnly && <label className="block"><span className="label">From</span><input type="date" name="from" defaultValue={period.fromDay} className="input w-40 py-1.5" /></label>}
            <label className="block"><span className="label">{atDateOnly ? "At" : "To"}</span><input type="date" name="to" defaultValue={period.toDay} className="input w-40 py-1.5" /></label>
            <button className="btn-dark py-1.5">Show</button>
          </form>
        </div>
      )}
      <div className="card p-6">
        <h2 className="text-xl font-bold text-charcoal-800">{company}</h2>
        <p className="mb-4 text-sm text-charcoal-600">{title} · {subtitle}</p>
        {children}
      </div>
    </div>
  );
}
