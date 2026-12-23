import { requirePermission } from "@/auth";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { dayKey, fmtDate, toDateInput } from "@/lib/format";
import { MONTHS } from "@/lib/ledger/chart";
import { financialYear } from "@/lib/ledger/reports";
import { setLedgerLock, setupLedger } from "@/app/actions/ledger";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Field, Flash, PageHeader, SectionTitle } from "@/components/ui";

export const metadata = { title: "Accounting setup" };

export default async function AccountingSetupPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const user = await requirePermission("ledger.view");
  const sp = await searchParams;
  const s = await getSettings();
  const manage = can(user, "ledger.manage");
  const today = dayKey(new Date());
  const suggestedStart = financialYear(today, s.ledgerYearEndMonth).from;

  return (
    <div className="max-w-3xl">
      <PageHeader title="Accounting" subtitle="Setup" />
      <AccountingTabs active="/accounting/setup" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />

      <form action={setupLedger} className="card mb-6 p-5">
        <SectionTitle>Books</SectionTitle>
        <input type="hidden" name="back" value="/accounting/setup" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Books start on *">
            <input type="date" name="startDate" required disabled={!manage} className="input" defaultValue={s.ledgerStartDate ? toDateInput(s.ledgerStartDate) : suggestedStart} />
          </Field>
          <Field label="Financial year ends in *">
            <select name="yearEndMonth" disabled={!manage} className="input" defaultValue={s.ledgerYearEndMonth}>
              {MONTHS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}
            </select>
          </Field>
        </div>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-charcoal-600">
          <li>Invoices (once sent), payments, approved expenses and expense claims dated on or after the start date are posted automatically. Drafts and cancelled invoices are not.</li>
          <li>Anything before the start date goes in as an <strong>opening balance journal</strong> on the start date: bank balances, what customers and suppliers owed, VAT, equipment, loans.</li>
          <li>The first time you save, a South African chart of accounts is added. You can rename accounts and add your own afterwards.</li>
          <li>Moving the start date later reverses postings of documents before it; moving it earlier posts them.</li>
        </ul>
        {manage && <button className="btn-primary mt-4">{s.ledgerStartDate ? "Save" : "Set up the books"}</button>}
      </form>

      {s.ledgerStartDate && (
        <form action={setLedgerLock} className="card mb-6 p-5">
          <SectionTitle>Lock a closed period</SectionTitle>
          <input type="hidden" name="back" value="/accounting/setup" />
          <p className="mb-3 text-sm text-charcoal-600">
            Once a VAT return is submitted or a year is closed, lock the books up to its last day. Nothing can then be posted on or before that date: if an invoice, payment or expense in
            a locked period changes, the correction is posted on the first open day instead, so the figures you gave SARS stay as they were.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Locked up to and including">
              <input type="date" name="lockedUntil" disabled={!manage} className="input" defaultValue={toDateInput(s.ledgerLockedUntil)} max={today} />
            </Field>
            {manage && <button className="btn-dark">Save lock</button>}
          </div>
          <p className="mt-2 text-xs text-charcoal-500">{s.ledgerLockedUntil ? `Currently locked up to ${fmtDate(s.ledgerLockedUntil)}. Clear the date to unlock.` : "Nothing is locked."}</p>
        </form>
      )}

      <div className="card p-5 text-sm text-charcoal-600">
        <SectionTitle>Records and SARS</SectionTitle>
        <ul className="list-disc space-y-1 pl-5">
          <li>Posted journals can never be edited or deleted (the database refuses it). Mistakes are corrected with a reversal or a new journal, so every change leaves a trail.</li>
          <li>Keep the books for at least five years after the return they support (Tax Administration Act, section 29).</li>
          <li>SARS does not approve or certify accounting software. VAT201 and other returns are still submitted by you on eFiling, using the figures from these books.</li>
        </ul>
      </div>
    </div>
  );
}
