// Making one document from another: a job card from a quotation, an invoice from a job card.
// Used by the buttons on the documents and by workflows, so both do exactly the same thing.
import { QuotationStatus, type PrismaClient, type Settings } from "@prisma/client";
import { nextNumberIn } from "./settings";
import { addDays } from "./format";
import { contactForDoc, jobCardContactFields } from "./contacts";
import { logStatusChange } from "./statusLog";
import { labourLines, unbilled } from "./labour";
import { computeTotals, copyLine } from "./totals";
import { emit } from "./workflows/events";
import { syncWarrantyNo } from "./warranty";

/** Marks a draft or sent quotation accepted, e.g. once work or an invoice is made from it. */
export async function markQuoteAccepted(db: PrismaClient, id: string) {
  const n = await db.quotation.updateMany({
    where: { id, status: { in: [QuotationStatus.DRAFT, QuotationStatus.SENT] } },
    data: { status: QuotationStatus.ACCEPTED },
  });
  if (n.count) await emit(db, "quote.status", id, { status: QuotationStatus.ACCEPTED });
}

/** A job card pre-filled from the quotation: customer, contact, site, the title as the scope and the quoted lines. */
export async function jobCardFromQuote(db: PrismaClient, quoteId: string, byName: string) {
  const q = await db.quotation.findUniqueOrThrow({
    where: { id: quoteId },
    include: { customer: true, contact: true, items: { orderBy: { sortOrder: "asc" } } },
  });
  // The quoted lines are copied onto the job card as its items, so the scope is just the quote's title.
  const scope = q.title;
  const jc = await db.jobCard.create({
    data: {
      number: await nextNumberIn(db, "jobCard"),
      customerId: q.customerId,
      quotationId: q.id,
      contactId: q.contactId ?? (await contactForDoc(db, q.customerId, "")),
      siteAddress: q.siteAddress || q.customer.siteAddress || q.customer.billingAddress,
      ...jobCardContactFields(q.customer, q.contact),
      scopeOfWork: scope,
      items: q.items.length ? { create: q.items.map((i) => ({ ...copyLine(i), sortOrder: i.sortOrder })) } : undefined,
    },
  });
  await logStatusChange(db, jc.id, null, { status: jc.status, statusId: jc.statusId }, byName);
  await markQuoteAccepted(db, q.id);
  return jc;
}

/** A draft invoice from a job card: the quotation's lines plus labour not billed yet. */
export async function invoiceFromJobCard(db: PrismaClient, jobCardId: string, settings: Settings) {
  const jc = await db.jobCard.findUniqueOrThrow({
    where: { id: jobCardId },
    include: { items: { orderBy: { sortOrder: "asc" } }, quotation: { include: { items: { orderBy: { sortOrder: "asc" } } } }, timeEntries: true },
  });
  const q = jc.quotation;
  const open = unbilled(jc.timeEntries);
  const users = await db.user.findMany({
    where: { id: { in: open.map((e) => e.userId).filter((x): x is string => !!x) } },
    select: { id: true, labourRate: true },
  });
  const labour = labourLines(open, users, settings);
  const items = [
    // The job card's own lines; older job cards (made before job cards had lines) use the quotation's.
    ...(jc.items.length ? jc.items : (q?.items ?? [])).map(copyLine),
    ...labour,
  ];
  const vatRate = q?.vatRate ?? settings.vatRate;
  const discount = q?.discount ?? 0;
  const now = new Date();
  const invoice = await db.invoice.create({
    data: {
      number: await nextNumberIn(db, "invoice"),
      customerId: jc.customerId,
      contactId: jc.contactId ?? q?.contactId ?? (await contactForDoc(db, jc.customerId, "")),
      jobCardId: jc.id,
      quotationId: q?.id ?? null,
      issueDate: now,
      dueDate: addDays(now, settings.invoiceDueDays),
      reference: [q?.number, jc.number].filter(Boolean).join(" / "),
      terms: settings.invoiceTerms,
      vatRate,
      discount,
      ...computeTotals(items, vatRate, discount),
      items: items.length ? { create: items.map((i, n) => ({ ...i, sortOrder: n })) } : undefined,
    },
  });
  await syncWarrantyNo(db, [jc.id]);
  if (open.length) await db.timeEntry.updateMany({ where: { id: { in: open.map((e) => e.id) } }, data: { invoiceId: invoice.id } });
  await emit(db, "invoice.created", invoice.id);
  return { invoice, itemCount: items.length, withLabour: labour.length > 0 };
}
