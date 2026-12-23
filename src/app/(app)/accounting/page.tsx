import Link from "next/link";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { addDays, dayKey, fmtDate, fromLocalInput, money } from "@/lib/format";
import { TYPE_LABELS } from "@/lib/ledger/chart";
import { accountBalances, financialYear, trialBalance } from "@/lib/ledger/reports";
import { syncLedger } from "@/lib/ledger/sync";
import { syncLedgerNow } from "@/app/actions/ledger";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Flash, PageHeader, SectionTitle } from "@/components/ui";

export const metadata = { title: "Accounting" };

export default async function AccountingPage({ searchParams }: { searchParams: Promise<{ to?: string; msg?: string; err?: string }> }) {
  const user = await requirePermission("ledger.view");
  const db = await tenantDb();
  const sp = await searchParams;
  const settings = await getSettings();
  const m = (c: number) => money(c, settings.currencySymbol);

  if (!settings.ledgerStartDate) {
    return (
      <div className="max-w-4xl">
        <PageHeader title="Accounting" subtitle="The company's books: general ledger, journals and trial balance." />
        <AccountingTabs active="/accounting" />
        <div className="card p-6">
          <SectionTitle>The books are not set up yet</SectionTitle>
          <p className="mb-4 text-sm text-charcoal-600">
            Pick the date the books start and your financial year end. Kudu then adds a South African chart of accounts and posts every invoice, payment and expense from that date
            automatically. Enter what was owed and owned on that date as an opening-balance journal.
          </p>
          {can(user, "ledger.manage") ? <Link href="/accounting/setup" className="btn-primary">Set up the books</Link> : <p className="text-sm text-charcoal-500">Ask an admin to set up the books.</p>}
        </div>
      </div>
    );
  }

  let syncError = "";
  try {
    await syncLedger(db, "Automatic");
  } catch (e) {
    syncError = e instanceof Error ? e.message : String(e);
  }

  const today = dayKey(new Date());
  const toDay = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today;
  const toEx = addDays(fromLocalInput(toDay)!, 1);
  const fy = financialYear(toDay, settings.ledgerYearEndMonth);
  const [tb, all, year] = await Promise.all([
    trialBalance(db, toEx),
    accountBalances(db, { to: toEx }),
    accountBalances(db, { from: fromLocalInput(fy.from)!, to: toEx }),
  ]);
  const bySystem = (k: string) => all.find((a) => a.system === k)?.balance ?? 0;
  const money_ = all.filter((a) => a.isBank).reduce((s, a) => s + a.balance, 0);
  const vatDue = bySystem("VAT_OUTPUT") - bySystem("VAT_INPUT");
  const income = year.filter((a) => a.type === "INCOME").reduce((s, a) => s + a.balance, 0);
  const expenses = year.filter((a) => a.type === "EXPENSE").reduce((s, a) => s + a.balance, 0);
  const balanced = tb.totalDr === tb.totalCr;

  const tiles = [
    { label: "Bank and cash", value: money_, href: "/accounting/accounts" },
    { label: "Debtors (customers owe)", value: bySystem("AR"), href: `/accounting/accounts/${all.find((a) => a.system === "AR")?.id}` },
    { label: "Creditors (we owe suppliers)", value: bySystem("AP"), href: "/accounting/bills" },
    { label: vatDue >= 0 ? "VAT owed to SARS" : "VAT refund due from SARS", value: Math.abs(vatDue), href: `/accounting/accounts/${all.find((a) => a.system === "VAT_OUTPUT")?.id}` },
    { label: `Profit ${fy.label} to date`, value: income - expenses, href: "/accounting/accounts" },
  ];

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Accounting"
        subtitle={`Books from ${fmtDate(settings.ledgerStartDate)}${settings.ledgerLockedUntil ? `, locked up to ${fmtDate(settings.ledgerLockedUntil)}` : ""}.`}
        actions={
          <>
            {can(user, "ledger.post") && <Link href="/accounting/journals/new" className="btn-primary">+ Journal</Link>}
            <form action={syncLedgerNow}>
              <input type="hidden" name="back" value="/accounting" />
              <button className="btn-outline">Post latest changes</button>
            </form>
          </>
        }
      />
      <AccountingTabs active="/accounting" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />
      {syncError && <Flash message={`Automatic posting failed: ${syncError}`} tone="error" />}

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="card p-4 hover:ring-kudu-300">
            <div className="text-xs font-semibold uppercase tracking-wide text-charcoal-500">{t.label}</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-charcoal-800">{m(t.value)}</div>
          </Link>
        ))}
      </div>

      <div className="card overflow-x-auto p-5">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <SectionTitle>Trial balance</SectionTitle>
            <p className="text-sm text-charcoal-500">At the end of {fmtDate(fromLocalInput(toDay))}. {balanced ? "Debits equal credits." : "Debits and credits differ: check the journals."}</p>
          </div>
          <form className="flex items-end gap-2">
            <label className="block"><span className="label">At</span><input type="date" name="to" defaultValue={toDay} className="input w-40 py-1.5" /></label>
            <button className="btn-dark py-1.5">Show</button>
          </form>
        </div>
        {syncError || tb.lines.length ? null : <p className="text-sm text-charcoal-500">Nothing posted yet.</p>}
        {tb.lines.length > 0 && (
          <table className="table">
            <thead><tr><th>Code</th><th>Account</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr></thead>
            <tbody>
              {(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] as const).flatMap((type) => {
                const rows = tb.lines.filter((l) => l.type === type);
                if (!rows.length) return [];
                return [
                  <tr key={type}><td colSpan={4} className="bg-charcoal-50 text-xs font-semibold uppercase tracking-wide text-charcoal-500">{TYPE_LABELS[type]}</td></tr>,
                  ...rows.map((l) => (
                    <tr key={l.id}>
                      <td className="tabular-nums">{l.code}</td>
                      <td><Link href={`/accounting/accounts/${l.id}?to=${toDay}`} className="hover:text-kudu-600 hover:underline">{l.name}</Link></td>
                      <td className="text-right tabular-nums">{l.dr ? m(l.dr) : ""}</td>
                      <td className="text-right tabular-nums">{l.cr ? m(l.cr) : ""}</td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td />
                <td>Total</td>
                <td className="text-right tabular-nums">{m(tb.totalDr)}</td>
                <td className={`text-right tabular-nums ${balanced ? "" : "text-kudu-600"}`}>{m(tb.totalCr)}</td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </div>
  );
}
