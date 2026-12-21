import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { IMPORT_KINDS, importKind, type ImportProblem } from "@/lib/import/defs";
import { undoImportBatch } from "@/app/actions/import";
import { ConfirmButton } from "@/components/ConfirmButton";
import { CsvImport } from "@/components/CsvImport";
import { Empty, Flash, PageHeader, SectionTitle } from "@/components/ui";

export const metadata = { title: "Import from CSV" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; kind?: string }> }) {
  const user = await requirePermission("data.import");
  const { msg, err, kind } = await searchParams;
  const db = await tenantDb();
  const batches = await db.importBatch.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
  const allowed = IMPORT_KINDS.filter((k) => can(user, k.permission)).map((k) => k.key);

  return (
    <div>
      <PageHeader
        back={{ href: "/settings", label: "Settings" }}
        title="Import from CSV"
        subtitle="Bring customers, contacts, stock items, customer assets and pest control products into Kudu from a spreadsheet or another system. Save the sheet as a CSV file, choose it here, match the columns, check the preview and import. You can undo an import below."
      />
      <Flash message={msg} />
      <Flash message={err} tone="error" />

      <CsvImport allowed={allowed} initialKind={importKind(kind ?? "")?.key} />

      <div className="card mt-6 p-6">
        <SectionTitle>Import history</SectionTitle>
        <p className="mb-3 text-sm text-charcoal-500">
          Undo removes the records an import added, unless they have been used since (for example a customer with a quotation or job card, or a stock item that has moved). Changes an import made to records that were already in Kudu are not reversed.
        </p>
        <div className="divide-y divide-charcoal-100 rounded-md border border-charcoal-100">
          {batches.length === 0 ? (
            <Empty>Nothing imported yet.</Empty>
          ) : (
            batches.map((b) => {
              const problems = (b.problems as ImportProblem[] | null) ?? [];
              const failedRows = problems.filter((p) => !p.warning);
              return (
                <div key={b.id} className={`flex flex-wrap items-start justify-between gap-3 p-3 text-sm ${b.undoneAt ? "opacity-60" : ""}`}>
                  <div className="min-w-0">
                    <div className="font-semibold">
                      {importKind(b.kind)?.label ?? b.kind} · <span className="font-normal break-all">{b.fileName || "file"}</span>
                    </div>
                    <div className="text-xs text-charcoal-500">
                      {fmtDateTime(b.createdAt)} by {b.createdBy || "?"} · {b.created} added, {b.updated} updated, {b.skipped} skipped, {b.failed} not imported
                      {b.undoneAt ? ` · undone ${fmtDateTime(b.undoneAt)} by ${b.undoneBy}` : ""}
                    </div>
                    {failedRows.length > 0 && (
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer text-kudu-700">Rows not imported</summary>
                        <ul className="mt-1 space-y-0.5 text-charcoal-600">
                          {failedRows.slice(0, 50).map((p, i) => (
                            <li key={i}>
                              Row {p.row}: {p.message}
                            </li>
                          ))}
                          {failedRows.length > 50 && <li>…and {failedRows.length - 50} more</li>}
                        </ul>
                      </details>
                    )}
                  </div>
                  {!b.undoneAt && b.created > 0 && (
                    <form action={undoImportBatch}>
                      <input type="hidden" name="id" value={b.id} />
                      <ConfirmButton className="btn-outline py-1 text-xs" message={`Undo this import? The ${b.created} record(s) it added will be removed, unless they have been used since.`}>
                        Undo
                      </ConfirmButton>
                    </form>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
