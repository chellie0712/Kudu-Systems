import { InvoiceStatus, type PrismaClient } from "@prisma/client";

/** Keep an invoice's amountPaid and paid status in step with its payments. */
export async function refreshInvoicePaid(db: PrismaClient, invoiceId: string) {
  const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { payments: true } });
  const amountPaid = inv.payments.reduce((s, p) => s + p.amount, 0);
  let status = inv.status;
  if (inv.status !== InvoiceStatus.CANCELLED) {
    if (amountPaid >= inv.total && inv.total > 0) status = InvoiceStatus.PAID;
    else if (amountPaid > 0) status = InvoiceStatus.PARTIALLY_PAID;
    else if (inv.status === InvoiceStatus.PAID || inv.status === InvoiceStatus.PARTIALLY_PAID) status = InvoiceStatus.SENT;
  }
  await db.invoice.update({ where: { id: invoiceId }, data: { amountPaid, status } });
}
