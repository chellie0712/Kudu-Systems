import { InvoiceStatus } from "@prisma/client";
import type { TenantDb } from "@/lib/db";

/**
 * A job card's warranty number is its invoice number. Until the job is invoiced it is blank.
 *
 * This keeps job card `warrantyNo` in step with the job's invoices: it is set to the number of
 * the job's first invoice that is not cancelled (blank when there is none). A number typed in by
 * hand is kept; only blank values, the job number (the old default) and invoice numbers are
 * treated as automatic. Call it whenever an invoice is linked to, unlinked from, cancelled on or
 * deleted from a job card, and after a job card is saved. `deletedNumbers` are the numbers of
 * invoices just deleted, which also count as automatic.
 */
export async function syncWarrantyNo(db: TenantDb, jobCardIds: (string | null | undefined)[], deletedNumbers: string[] = []) {
  const ids = [...new Set(jobCardIds.filter((x): x is string => !!x))];
  for (const id of ids) {
    const jc = await db.jobCard.findUnique({ where: { id }, select: { number: true, warrantyNo: true } });
    if (!jc) continue;
    const current = jc.warrantyNo.trim();
    const automatic =
      !current || current === jc.number || deletedNumbers.includes(current) || !!(await db.invoice.findFirst({ where: { number: current }, select: { id: true } }));
    if (!automatic) continue;
    const inv = await db.invoice.findFirst({
      where: { jobCardId: id, status: { not: InvoiceStatus.CANCELLED } },
      orderBy: [{ issueDate: "asc" }, { createdAt: "asc" }],
      select: { number: true },
    });
    const next = inv?.number ?? "";
    if (next !== jc.warrantyNo) await db.jobCard.update({ where: { id }, data: { warrantyNo: next } });
  }
}
