import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { fmtDate, fromLocalInput, money } from "@/lib/format";
import { cashFlow, freshBooks } from "@/lib/ledger/statements";
import { ReportFrame } from "../ReportFrame";
import { reportPeriod } from "../period";

export const metadata = { title: "Cash flow" };

export default async function CashFlowPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePermission("ledger.view");
  const db = await tenantDb();
  const [sp, settings] = await Promise.all([searchParams, getSettings()]);
  const error = await freshBooks(db);
  const p = reportPeriod(sp, settings.ledgerYearEndMonth);
  const r = await cashFlow(db, p.from, p.to);
  const m = (c: number) => money(c, settings.currencySymbol);
  return (
    <ReportFrame path="/accounting/reports/cash-flow" title="Cash flow" subtitle={`${fmtDate(p.from)} to ${fmtDate(fromLocalInput(p.toDay))}, all bank and cash accounts`} period={p} company={settings.companyName} error={error}>
      <table className="table">
        <tbody>
          <tr className="font-semibold"><td>Bank and cash at the start</td><td className="text-right tabular-nums">{m(r.openingCash)}</td></tr>
          {r.groups.map((g) => <tr key={g.key}><td className="pl-4">{g.label}</td><td className="text-right tabular-nums">{m(g.amount)}</td></tr>)}
          {r.groups.length === 0 && <tr><td className="pl-4 text-charcoal-400">No money in or out</td><td /></tr>}
          <tr className="font-semibold"><td>Net {r.net >= 0 ? "increase" : "decrease"} in cash</td><td className="border-t text-right tabular-nums">{m(r.net)}</td></tr>
          <tr className="text-lg font-bold"><td>Bank and cash at the end</td><td className="text-right tabular-nums" data-testid="closing-cash">{m(r.closingCash)}</td></tr>
        </tbody>
      </table>
      <p className="mt-4 text-xs text-charcoal-500">Direct method: each bank or cash movement grouped by the other side of its journal. Transfers between your own accounts cancel out.</p>
    </ReportFrame>
  );
}
