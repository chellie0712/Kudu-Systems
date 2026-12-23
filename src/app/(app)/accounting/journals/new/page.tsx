import { redirect } from "next/navigation";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { dayKey, toDateInput } from "@/lib/format";
import { postManualJournal } from "@/app/actions/ledger";
import { AccountingTabs } from "@/components/AccountingTabs";
import { JournalLines } from "@/components/JournalForm";
import { Field, Flash, PageHeader } from "@/components/ui";

export const metadata = { title: "New journal" };

export default async function NewJournalPage({ searchParams }: { searchParams: Promise<{ kind?: string; err?: string }> }) {
  await requirePermission("ledger.post");
  const db = await tenantDb();
  const sp = await searchParams;
  const settings = await getSettings();
  if (!settings.ledgerStartDate) redirect("/accounting/setup");
  const opening = sp.kind === "OPENING";
  const accounts = await db.ledgerAccount.findMany({ where: { active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });

  return (
    <div className="max-w-5xl">
      <PageHeader title={opening ? "Opening balances" : "New journal"} back={{ href: "/accounting/journals", label: "Journals" }} />
      <AccountingTabs active="/accounting/journals" />
      <Flash message={sp.err} tone="error" />
      <form action={postManualJournal} className="card p-5">
        <input type="hidden" name="back" value={`/accounting/journals/new${opening ? "?kind=OPENING" : ""}`} />
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <Field label="Type">
            <select name="kind" className="input" defaultValue={opening ? "OPENING" : "MANUAL"}>
              <option value="MANUAL">Manual journal</option>
              <option value="OPENING">Opening balances</option>
            </select>
          </Field>
          <Field label="Date *"><input type="date" name="date" required className="input" defaultValue={opening ? toDateInput(settings.ledgerStartDate) : dayKey(new Date())} /></Field>
          <Field label="What is it for? *" className="sm:col-span-2"><input name="memo" required maxLength={300} className="input" defaultValue={opening ? "Opening balances" : ""} placeholder="e.g. Depreciation for February" /></Field>
        </div>
        {opening && (
          <p className="mb-4 rounded bg-charcoal-50 p-3 text-sm text-charcoal-600">
            Enter each balance on the start date: bank and cash, what customers owed (Trade debtors), stock, equipment as debits; what you owed suppliers, SARS and lenders as credits.
            Put the difference on <strong>3200 Opening balances</strong> so the journal balances. Invoices issued before the start date that are still unpaid belong in Trade debtors here,
            not as separate invoices.
          </p>
        )}
        <JournalLines accounts={accounts} />
        <p className="mt-3 text-xs text-charcoal-500">A posted journal can&apos;t be changed afterwards, only reversed.</p>
      </form>
    </div>
  );
}
