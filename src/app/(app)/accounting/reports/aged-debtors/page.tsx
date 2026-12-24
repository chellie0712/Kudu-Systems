import Link from "next/link";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { fmtDate, money } from "@/lib/format";
import { AGE_BUCKETS, ageBucket } from "@/lib/reports";
import { agedDebtors } from "@/lib/ledger/statements";
import { ReportFrame } from "../ReportFrame";

export const metadata = { title: "Aged debtors" };

export default async function AgedDebtorsPage() {
  await requirePermission("ledger.view");
  const db = await tenantDb();
  const settings = await getSettings();
  const now = new Date();
  const r = await agedDebtors(db, (d) => ageBucket(d, now), AGE_BUCKETS.length);
  const m = (c: number) => money(c, settings.currencySymbol);
  return (
    <ReportFrame path="/accounting/reports/aged-debtors" title="Aged debtors" subtitle={`at ${fmtDate(now)}, by invoice due date`} company={settings.companyName}>
      {r.rows.length === 0 ? (
        <p className="text-sm text-charcoal-500">No customer owes anything.</p>
      ) : (
        <table className="table text-sm">
          <thead><tr><th>Customer</th>{AGE_BUCKETS.map((b) => <th key={b} className="text-right">{b === "1–30 days" ? "1–30 days overdue" : b}</th>)}<th className="text-right">Total</th></tr></thead>
          <tbody>
            {r.rows.map((row) => (
              <tr key={row.customerId}>
                <td><Link href={`/customers/${row.customerId}?tab=invoices`} className="hover:text-kudu-600 hover:underline">{row.name}</Link></td>
                {row.buckets.map((v, i) => <td key={i} className={`text-right tabular-nums ${i >= 2 && v ? "text-kudu-600" : ""}`}>{v ? m(v) : ""}</td>)}
                <td className="text-right font-semibold tabular-nums">{m(row.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="font-semibold"><td>Total</td>{r.totals.map((v, i) => <td key={i} className="text-right tabular-nums">{v ? m(v) : ""}</td>)}<td className="text-right tabular-nums">{m(r.total)}</td></tr></tfoot>
        </table>
      )}
      <p className="mt-4 text-xs text-charcoal-500">Sent and part-paid invoices. Aged creditors are on the Bills page.</p>
    </ReportFrame>
  );
}
