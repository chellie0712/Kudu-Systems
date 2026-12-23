import type { Prisma, PrismaClient } from "@prisma/client";
import { ageBucket, AGE_BUCKETS } from "@/lib/reports";

type Db = PrismaClient | Prisma.TransactionClient;

/** Keep a bill's amountPaid equal to the payments against it. */
export async function refreshBillPaid(db: Db, billId: string | null | undefined) {
  if (!billId) return;
  const sum = await db.supplierPayment.aggregate({ where: { billId }, _sum: { amount: true } });
  await db.supplierBill.update({ where: { id: billId }, data: { amountPaid: sum._sum.amount ?? 0 } });
}

/** What the company owes each supplier: bills less credit notes less payments. */
export async function supplierBalances(db: Db): Promise<Map<string, number>> {
  const [bills, payments] = await Promise.all([
    db.supplierBill.groupBy({ by: ["supplierId", "isCredit"], _sum: { total: true } }),
    db.supplierPayment.groupBy({ by: ["supplierId"], _sum: { amount: true } }),
  ]);
  const out = new Map<string, number>();
  for (const b of bills) out.set(b.supplierId, (out.get(b.supplierId) ?? 0) + (b.isCredit ? -1 : 1) * (b._sum.total ?? 0));
  for (const p of payments) out.set(p.supplierId, (out.get(p.supplierId) ?? 0) - (p._sum.amount ?? 0));
  return out;
}

export type OpenBill = { id: string; number: string; supplierId: string; supplierName: string; date: Date; dueDate: Date; total: number; outstanding: number; bucket: number };

/** Unpaid bills (credit notes excluded) with what is still owed and how overdue. */
export async function openBills(db: Db, supplierId?: string, now = new Date()): Promise<OpenBill[]> {
  const bills = await db.supplierBill.findMany({
    where: { isCredit: false, ...(supplierId ? { supplierId } : {}) },
    select: { id: true, number: true, supplierId: true, date: true, dueDate: true, total: true, amountPaid: true, supplier: { select: { name: true } } },
    orderBy: { dueDate: "asc" },
  });
  return bills
    .filter((b) => b.total > b.amountPaid)
    .map((b) => ({ id: b.id, number: b.number, supplierId: b.supplierId, supplierName: b.supplier.name, date: b.date, dueDate: b.dueDate, total: b.total, outstanding: b.total - b.amountPaid, bucket: ageBucket(b.dueDate, now) }));
}

/** Aged creditors: per supplier, what is owed in each age bucket (unallocated payments and credits not spread). */
export function agedCreditors(bills: OpenBill[]) {
  const rows = new Map<string, { supplierId: string; name: string; buckets: number[]; total: number }>();
  for (const b of bills) {
    const r = rows.get(b.supplierId) ?? { supplierId: b.supplierId, name: b.supplierName, buckets: AGE_BUCKETS.map(() => 0), total: 0 };
    r.buckets[b.bucket] += b.outstanding;
    r.total += b.outstanding;
    rows.set(b.supplierId, r);
  }
  const list = [...rows.values()].sort((a, b) => b.total - a.total);
  const totals = AGE_BUCKETS.map((_, i) => list.reduce((s, r) => s + r.buckets[i], 0));
  return { rows: list, totals, total: totals.reduce((s, v) => s + v, 0) };
}
