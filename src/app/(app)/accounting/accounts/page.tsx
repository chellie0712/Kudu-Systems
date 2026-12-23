import Link from "next/link";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { money } from "@/lib/format";
import { TYPE_LABELS } from "@/lib/ledger/chart";
import { accountBalances } from "@/lib/ledger/reports";
import { deleteLedgerAccount, saveLedgerAccount } from "@/app/actions/ledger";
import { AccountingTabs } from "@/components/AccountingTabs";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Empty, Field, Flash, PageHeader, SectionTitle } from "@/components/ui";

export const metadata = { title: "Chart of accounts" };

const TYPES = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] as const;

export default async function ChartPage({ searchParams }: { searchParams: Promise<{ edit?: string; msg?: string; err?: string }> }) {
  const user = await requirePermission("ledger.view");
  const db = await tenantDb();
  const sp = await searchParams;
  const settings = await getSettings();
  const manage = can(user, "ledger.manage");
  const [rows, editing] = await Promise.all([accountBalances(db), sp.edit && manage ? db.ledgerAccount.findUnique({ where: { id: sp.edit } }) : null]);
  const m = (c: number) => money(c, settings.currencySymbol);

  return (
    <div className="max-w-5xl">
      <PageHeader title="Accounting" subtitle="Chart of accounts, with each account's balance today." />
      <AccountingTabs active="/accounting/accounts" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />

      {manage && (
        <form action={saveLedgerAccount} className="card mb-6 p-5" key={editing?.id ?? "new"} id="account-form">
          <SectionTitle>{editing ? `Edit ${editing.code} ${editing.name}` : "Add an account"}</SectionTitle>
          {editing && <input type="hidden" name="id" value={editing.id} />}
          <input type="hidden" name="back" value="/accounting/accounts" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <Field label="Code *"><input name="code" required maxLength={12} className="input" defaultValue={editing?.code} placeholder="6160" /></Field>
            <Field label="Name *" className="lg:col-span-3"><input name="name" required maxLength={120} className="input" defaultValue={editing?.name} /></Field>
            <Field label="Type *" className="lg:col-span-2">
              <select name="type" className="input" defaultValue={editing?.type ?? "EXPENSE"}>
                {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
              </select>
            </Field>
            <Field label="Description" className="lg:col-span-3"><input name="description" maxLength={500} className="input" defaultValue={editing?.description} /></Field>
            <Field label="Expense categories it takes (one per line)" className="lg:col-span-3">
              <textarea name="category" rows={2} className="input" defaultValue={editing?.category} placeholder="Only for expense accounts, e.g. Fuel" />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap gap-5 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="isBank" defaultChecked={editing?.isBank ?? false} /> Bank or cash account (asset)</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={editing?.active ?? true} /> Active</label>
          </div>
          <div className="mt-3 flex gap-2">
            <button className="btn-primary">{editing ? "Save changes" : "+ Add account"}</button>
            {editing && <Link href="/accounting/accounts" className="btn-outline">Cancel</Link>}
          </div>
        </form>
      )}

      <div className="card overflow-x-auto p-5">
        {rows.length === 0 ? (
          <Empty>No accounts yet. Set up the books first.</Empty>
        ) : (
          <table className="table">
            <thead><tr><th>Code</th><th>Account</th><th>Used for</th><th className="text-right">Balance</th><th /></tr></thead>
            <tbody>
              {TYPES.flatMap((type) => {
                const list = rows.filter((r) => r.type === type);
                if (!list.length) return [];
                return [
                  <tr key={type}><td colSpan={5} className="bg-charcoal-50 text-xs font-semibold uppercase tracking-wide text-charcoal-500">{TYPE_LABELS[type]}</td></tr>,
                  ...list.map((a) => (
                    <tr key={a.id} className={a.active ? "" : "text-charcoal-400"}>
                      <td className="tabular-nums">{a.code}</td>
                      <td>
                        <Link href={`/accounting/accounts/${a.id}`} className="hover:text-kudu-600 hover:underline">{a.name}</Link>
                        {!a.active && <span className="ml-2 text-xs">(off)</span>}
                      </td>
                      <td className="text-xs text-charcoal-500">{[a.system ? "Automatic postings" : "", a.isBank ? "Bank / cash" : ""].filter(Boolean).join(", ")}</td>
                      <td className="text-right tabular-nums">{a.debit || a.credit ? m(a.balance) : ""}</td>
                      <td className="whitespace-nowrap text-right">
                        {manage && <Link href={`/accounting/accounts?edit=${a.id}#account-form`} className="mr-3 text-sm text-kudu-600 hover:underline">Edit</Link>}
                        {manage && !a.system && !a.debit && !a.credit && (
                          <form action={deleteLedgerAccount} className="inline">
                            <input type="hidden" name="id" value={a.id} />
                            <ConfirmButton message={`Delete account ${a.code} ${a.name}?`} className="text-sm text-charcoal-400 hover:text-kudu-600">Delete</ConfirmButton>
                          </form>
                        )}
                      </td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
