import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { fmtDate, fromLocalInput, money } from "@/lib/format";
import { freshBooks, vat201 } from "@/lib/ledger/statements";
import { ReportFrame } from "../ReportFrame";
import { reportPeriod } from "../period";

export const metadata = { title: "VAT201 worksheet" };

export default async function Vat201Page({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePermission("ledger.view");
  const db = await tenantDb();
  const [sp, settings] = await Promise.all([searchParams, getSettings()]);
  const error = await freshBooks(db);
  const p = reportPeriod(sp, settings.ledgerYearEndMonth);
  const r = await vat201(db, p.from, p.to, settings.vatRate);
  const m = (c: number) => money(c, settings.currencySymbol);
  const Row = ({ f, label, v, bold }: { f: string; label: string; v: number; bold?: boolean }) => (
    <tr className={bold ? "font-semibold" : ""}><td className="w-16 text-charcoal-500">{f}</td><td>{label}</td><td className="text-right tabular-nums">{m(v)}</td></tr>
  );
  return (
    <ReportFrame path="/accounting/reports/vat201" title="VAT201 worksheet" subtitle={`VAT period ${fmtDate(p.from)} to ${fmtDate(fromLocalInput(p.toDay))}${settings.vatNumber ? ` · VAT no. ${settings.vatNumber}` : ""}`} period={p} company={settings.companyName} error={error}>
      <table className="table">
        <thead><tr><th>Field</th><th>Description</th><th className="text-right">Amount</th></tr></thead>
        <tbody>
          <tr><td colSpan={3} className="pt-3 font-semibold text-charcoal-800">Output tax</td></tr>
          <Row f="1" label={`Standard-rated supplies (incl. VAT at ${settings.vatRate}%)`} v={r.field1} />
          <Row f="4" label="Output tax on standard-rated supplies" v={r.field4} />
          <Row f="2 / 3" label="Sales without VAT (zero-rated, exports or exempt: split them on the return)" v={r.salesNoVat} />
          <Row f="13" label="Total output tax" v={r.field13} bold />
          <tr><td colSpan={3} className="pt-3 font-semibold text-charcoal-800">Input tax</td></tr>
          <Row f="14" label="Capital goods and services supplied to you" v={r.field14} />
          <Row f="15" label="Other goods and services supplied to you" v={r.field15} />
          <Row f="19" label="Total input tax" v={r.field19} bold />
          <tr><td colSpan={3} /></tr>
          <tr className="text-lg font-bold"><td>20</td><td>{r.field20 >= 0 ? "VAT payable to SARS" : "VAT refundable by SARS"}</td><td className="text-right tabular-nums" data-testid="vat-20">{m(Math.abs(r.field20))}</td></tr>
        </tbody>
      </table>
      <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-charcoal-500">
        <li>From the VAT input and VAT output accounts for journals dated in the period (invoice basis). Field 1 is worked back from the output tax.</li>
        <li>Input tax counts as capital goods when the same journal buys an asset in accounts 1400–1499 (equipment and vehicles).</li>
        <li>Check each figure against the VAT201 on SARS eFiling before you submit, and submit it there yourself; then lock the books up to the end of the period in Setup.</li>
      </ul>
    </ReportFrame>
  );
}
