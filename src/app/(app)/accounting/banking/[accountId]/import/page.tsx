import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { importStatement, undoImport } from "@/app/actions/banking";
import { AccountingTabs } from "@/components/AccountingTabs";
import { ConfirmButton } from "@/components/ConfirmButton";
import { StatementImport } from "@/components/StatementImport";
import { Flash, PageHeader, SectionTitle } from "@/components/ui";

export const metadata = { title: "Import bank statement" };

export default async function ImportPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requirePermission("banking.manage");
  const db = await tenantDb();
  const [{ accountId }, sp] = await Promise.all([params, searchParams]);
  const account = await db.ledgerAccount.findFirst({ where: { id: accountId, isBank: true } });
  if (!account) notFound();
  const imports = await db.bankImport.findMany({ where: { accountId }, orderBy: { createdAt: "desc" }, take: 20 });

  return (
    <div className="max-w-5xl">
      <PageHeader title={`Import statement · ${account.name}`} back={{ href: `/accounting/banking/${accountId}`, label: account.name }} />
      <AccountingTabs active="/accounting/banking" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />
      <div className="card mb-6 p-5">
        <StatementImport accountId={accountId} action={importStatement} />
      </div>
      <div className="card mb-6 p-5 text-sm text-charcoal-600">
        <SectionTitle>Getting the file from your bank</SectionTitle>
        <ul className="list-disc space-y-1 pl-5">
          <li>In internet banking, open the account&apos;s transaction history and look for <strong>Download</strong> or <strong>Export</strong>.</li>
          <li>Choose <strong>OFX</strong> if offered (sometimes listed as Money, Quicken or QFX): it carries the bank&apos;s own transaction IDs, so nothing is ever imported twice. CSV and QIF work too.</li>
          <li>Pick the period since your last import. Overlap is fine.</li>
        </ul>
      </div>
      {imports.length > 0 && (
        <div className="card p-5">
          <SectionTitle>Earlier imports</SectionTitle>
          <table className="table text-sm">
            <thead><tr><th>When</th><th>File</th><th className="text-right">Added</th><th className="text-right">Already there</th><th /></tr></thead>
            <tbody>
              {imports.map((i) => (
                <tr key={i.id}>
                  <td>{fmtDateTime(i.createdAt)} · {i.createdBy}</td><td>{i.fileName} ({i.format})</td><td className="text-right">{i.added}</td><td className="text-right">{i.skipped}</td>
                  <td className="text-right">
                    <form action={undoImport}>
                      <input type="hidden" name="id" value={i.id} />
                      <ConfirmButton message="Take this import's lines back out? Only possible while none of them is matched." className="text-sm text-charcoal-400 hover:text-kudu-600">Undo</ConfirmButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
