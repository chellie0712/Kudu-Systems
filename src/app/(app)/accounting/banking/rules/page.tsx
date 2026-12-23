import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { deleteBankRule, saveBankRule } from "@/app/actions/banking";
import { AccountingTabs } from "@/components/AccountingTabs";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Empty, Field, Flash, PageHeader, SectionTitle } from "@/components/ui";

export const metadata = { title: "Bank rules" };

const DIR: Record<string, string> = { ANY: "In or out", IN: "Money in", OUT: "Money out" };

export default async function RulesPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requirePermission("banking.manage");
  const db = await tenantDb();
  const sp = await searchParams;
  const [rules, accounts] = await Promise.all([
    db.bankRule.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { account: { select: { code: true, name: true } } } }),
    db.ledgerAccount.findMany({ where: { active: true, isBank: false }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
  ]);

  return (
    <div className="max-w-4xl">
      <PageHeader title="Bank rules" subtitle="Statement lines that contain the text go to the account automatically when imported. Lines that match a payment already in the books are matched first." back={{ href: "/accounting/banking", label: "Banking" }} />
      <AccountingTabs active="/accounting/banking" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />
      <form action={saveBankRule} className="card mb-6 grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-5">
        <input type="hidden" name="back" value="/accounting/banking/rules" />
        <Field label="Line contains *"><input name="contains" required minLength={2} maxLength={80} className="input" placeholder="e.g. MONTHLY FEE" /></Field>
        <Field label="Direction">
          <select name="direction" className="input" defaultValue="OUT">{Object.entries(DIR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        <Field label="Post to *" className="lg:col-span-2">
          <select name="accountId" required className="input" defaultValue=""><option value="">Pick an account…</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select>
        </Field>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" name="withVat" /> includes VAT</label>
        <div className="lg:col-span-5"><button className="btn-primary">+ Add rule</button></div>
      </form>
      <div className="card p-5">
        <SectionTitle>Rules</SectionTitle>
        {rules.length === 0 ? (
          <Empty>No rules yet. You can also make one while posting a line.</Empty>
        ) : (
          <table className="table">
            <thead><tr><th>Contains</th><th>Direction</th><th>Account</th><th>VAT</th><th /></tr></thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id}>
                  <td>&ldquo;{r.contains}&rdquo;</td><td>{DIR[r.direction]}</td><td>{r.account.code} {r.account.name}</td><td>{r.withVat ? "Yes" : "No"}</td>
                  <td className="text-right">
                    <form action={deleteBankRule}><input type="hidden" name="id" value={r.id} /><ConfirmButton message={`Delete the rule for “${r.contains}”?`} className="text-sm text-charcoal-400 hover:text-kudu-600">Delete</ConfirmButton></form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
