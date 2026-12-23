import Link from "next/link";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { money } from "@/lib/format";
import { supplierBalances } from "@/lib/ledger/suppliers";
import { saveSupplier } from "@/app/actions/suppliers";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Empty, Flash, PageHeader, SectionTitle } from "@/components/ui";
import { SupplierFields } from "./SupplierFields";

export const metadata = { title: "Suppliers" };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ add?: string; q?: string; msg?: string; err?: string }> }) {
  const user = await requirePermission("bills.view");
  const db = await tenantDb();
  const sp = await searchParams;
  const settings = await getSettings();
  const m = (c: number) => money(c, settings.currencySymbol);
  const [suppliers, balances, accounts] = await Promise.all([
    db.supplier.findMany({ where: sp.q ? { name: { contains: sp.q, mode: "insensitive" } } : {}, orderBy: [{ active: "desc" }, { name: "asc" }] }),
    supplierBalances(db),
    db.ledgerAccount.findMany({ where: { active: true, isBank: false, type: { in: ["EXPENSE", "ASSET"] } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
  ]);
  const total = [...balances.values()].reduce((s, v) => s + v, 0);

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Accounting"
        subtitle={`Suppliers. Owed to suppliers in total: ${m(total)}.`}
        actions={can(user, "bills.edit") ? <Link href="/accounting/suppliers?add=1#add" className="btn-primary">+ Supplier</Link> : null}
      />
      <AccountingTabs active="/accounting/suppliers" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />
      {sp.add && can(user, "bills.edit") && (
        <form id="add" action={saveSupplier} className="card mb-6 p-5">
          <SectionTitle>New supplier</SectionTitle>
          <input type="hidden" name="back" value="/accounting/suppliers?add=1#add" />
          <SupplierFields accounts={accounts} />
          <div className="mt-3 flex gap-2"><button className="btn-primary">Save supplier</button><Link href="/accounting/suppliers" className="btn-outline">Cancel</Link></div>
        </form>
      )}
      <form className="mb-4 flex gap-2">
        <input name="q" defaultValue={sp.q} className="input w-64 py-1.5" placeholder="Search suppliers" />
        <button className="btn-dark py-1.5">Search</button>
      </form>
      <div className="card overflow-x-auto p-5">
        {suppliers.length === 0 ? (
          <Empty>No suppliers yet. They are also added when you capture a bill for a new supplier.</Empty>
        ) : (
          <table className="table">
            <thead><tr><th>Supplier</th><th>Contact</th><th>VAT number</th><th className="text-right">We owe them</th></tr></thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} className={s.active ? "" : "text-charcoal-400"}>
                  <td><Link href={`/accounting/suppliers/${s.id}`} className="text-kudu-600 hover:underline">{s.name}</Link>{!s.active && " (inactive)"}</td>
                  <td className="text-sm">{[s.contactPerson, s.phone, s.email].filter(Boolean).join(" · ")}</td>
                  <td className="text-sm">{s.vatNumber}</td>
                  <td className="text-right tabular-nums">{balances.get(s.id) ? m(balances.get(s.id)!) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
