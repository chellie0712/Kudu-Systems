import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { fmtDate, fromLocalInput, money } from "@/lib/format";
import { balanceSheet, freshBooks } from "@/lib/ledger/statements";
import { Block } from "../Lines";
import { ReportFrame } from "../ReportFrame";
import { reportPeriod } from "../period";

export const metadata = { title: "Balance sheet" };

export default async function BalanceSheetPage({ searchParams }: { searchParams: Promise<{ to?: string }> }) {
  await requirePermission("ledger.view");
  const db = await tenantDb();
  const [sp, settings] = await Promise.all([searchParams, getSettings()]);
  const error = await freshBooks(db);
  const p = reportPeriod({ to: sp.to }, settings.ledgerYearEndMonth);
  const r = await balanceSheet(db, p.to, p.yearStart);
  const m = (c: number) => money(c, settings.currencySymbol);
  return (
    <ReportFrame path="/accounting/reports/balance-sheet" title="Balance sheet (statement of financial position)" subtitle={`at ${fmtDate(fromLocalInput(p.toDay))}`} period={p} atDateOnly company={settings.companyName} error={error}>
      <table className="table">
        <tbody>
          <Block title="Assets" rows={r.assets} total={r.totalAssets} m={m} />
          <Block title="Liabilities" rows={r.liabilities} total={r.totalLiabilities} m={m} />
          <Block title="Equity" rows={r.equity} total={r.totalEquity} m={m} />
          <tr className="font-semibold"><td className="pt-4">Liabilities and equity</td><td className="pt-4 text-right tabular-nums">{m(r.totalLiabilities + r.totalEquity)}</td></tr>
        </tbody>
      </table>
      <p className={`mt-4 text-sm ${r.difference === 0 ? "text-emerald-700" : "text-kudu-600"}`} data-testid="bs-check">
        {r.difference === 0 ? "Assets equal liabilities plus equity." : `Out of balance by ${m(r.difference)}: check the journals.`}
      </p>
    </ReportFrame>
  );
}
