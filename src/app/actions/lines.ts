"use server";

import { requireUser } from "@/auth";
import { tenantDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { copyLine, type LineItemInput } from "@/lib/totals";

export type LastLinesKind = "quote" | "jobcard" | "invoice";
export type LastLinesResult = { ok: true; number: string; items: Required<LineItemInput>[] } | { ok: false; error: string };

const label = { quote: "quotation", jobcard: "job card", invoice: "invoice" } as const;

/** The lines of the customer's most recent quotation, job card or invoice ("Use last quote detail"). */
export async function lastLinesFor(kind: LastLinesKind, customerId: string, excludeId = ""): Promise<LastLinesResult> {
  const user = await requireUser();
  const need = kind === "quote" ? "quotations.view" : "invoices.view";
  if (!can(user, need)) return { ok: false, error: "You may not see prices on earlier documents." };
  if (!customerId) return { ok: false, error: "Choose the customer first." };
  const db = await tenantDb();
  const where = { customerId, ...(excludeId ? { id: { not: excludeId } } : {}) };
  const args = { where, orderBy: { createdAt: "desc" as const }, include: { items: { orderBy: { sortOrder: "asc" as const } } } };
  const doc =
    kind === "quote" ? await db.quotation.findFirst(args) : kind === "invoice" ? await db.invoice.findFirst(args) : await db.jobCard.findFirst(args);
  if (!doc) return { ok: false, error: `This customer has no earlier ${label[kind]}.` };
  if (!doc.items.length) return { ok: false, error: `${doc.number} has no lines.` };
  return { ok: true, number: doc.number, items: doc.items.map((i) => copyLine(i) as Required<LineItemInput>) };
}
