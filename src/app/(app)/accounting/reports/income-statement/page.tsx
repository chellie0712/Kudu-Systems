import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { fmtDate, fromLocalInput, money } from "@/lib/format";
import { freshBooks, incomeStatement } from "@/lib/ledger/statements";
import { Block } from "../Lines";
import { ReportFrame } from "../ReportFrame";
import { reportPeriod } from "../period";

export const metadata = { title: "Income statement" };

export default async function IncomeStatementPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePermission("ledger.view");
  const db = await tenantDb();
  const [sp, settings] = await Promise.all([searchParams, getSettings()]);
  const error = await freshBooks(db);
  const p = reportPeriod(sp, settings.ledgerYearEndMonth);
  const r = await incomeStatement(db, p.from, p.to);
  const m = (c: number) => money(c, settings.currencySymbol);
  return (
    <ReportFrame path="/accounting/reports/income-statement" title="Income statement (profit and loss)" subtitle={`${fmtDate(p.from)} to ${fmtDate(fromLocalInput(p.toDay))}`} period={p} company={settings.companyName} error={error}>
      <table className="table">
        <tbody>
          <Block title="Income" rows={r.income} total={r.revenue} m={m} />
          {r.cos.length > 0 && <Block title="Cost of sales" rows={r.cos} total={r.costOfSales} m={m} />}
          <tr className="font-semibold"><td className="pt-4">Gross profit</td><td className="pt-4 text-right tabular-nums">{m(r.grossProfit)}</td></tr>
          <Block title="Expenses" rows={r.expenses} total={r.totalExpenses} m={m} />
          <tr className="text-lg font-bold"><td className="pt-4">{r.netProfit >= 0 ? "Net profit" : "Net loss"} before tax</td><td className="pt-4 text-right tabular-nums" data-testid="net-profit">{m(r.netProfit)}</td></tr>
        </tbody>
      </table>
      <p className="mt-4 text-xs text-charcoal-500">Amounts excl. VAT. Accounts 5000–5999 are cost of sales. Income tax is not calculated.</p>
    </ReportFrame>
  );
}
