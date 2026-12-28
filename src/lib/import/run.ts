// Imports rows from a CSV file (already matched to fields on the import page) and undoes an
// import. The page sends a big file in chunks; each chunk adds to the same ImportBatch.
//
// Rules: a blank cell never wipes what Kudu already has; rows that match a record already in
// Kudu are skipped or updated (the person chooses); workflows are NOT started for imported
// records, so an import of 2 000 old customers does not send 2 000 welcome emails.
import { CustomerType, type Prisma, type PrismaClient } from "@prisma/client";
import { ensurePrimary, syncPrimaryMirror } from "@/lib/contacts";
import { toCents } from "@/lib/format";
import { applyMovement, roundQty } from "@/lib/inventory";
import type { ImportKind, ImportProblem, ImportResult } from "./defs";

export type Row = Record<string, string>;
type Ctx = { db: PrismaClient; batchId: string; mode: "skip" | "update"; userId: string; userName: string };
type Outcome = "created" | "updated" | "skipped";
class RowError extends Error {}

const MAX_PROBLEMS = 500;
const lower = (s: string) => s.trim().toLowerCase();
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const clip = (s: string | undefined, max: number) => (s ?? "").trim().slice(0, max);
/** Only the fields that have a value, so blank cells leave existing data alone. */
const filled = <T extends Record<string, unknown>>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v !== undefined && v !== null)) as Partial<T>;

/** "Individual", "residential", "private", "home"… are individuals; anything else is a business. */
export function customerType(v: string): CustomerType | undefined {
  const t = lower(v);
  if (!t) return undefined;
  return /^(individual|person|personal|private|residential|residence|domestic|home|household|consumer|res)/.test(t) ? CustomerType.INDIVIDUAL : CustomerType.BUSINESS;
}

/**
 * A number like "1 250,50", "1,250.50", "1.250,50" or "R 20". When both , and . appear, the
 * last one is the decimal mark; a lone comma is a decimal comma unless exactly 3 digits follow.
 */
export function parseNumber(v: string): number | null {
  let s = v.replace(/[R\s\u00a0']/gi, "");
  if (!s) return null;
  const comma = s.lastIndexOf(",");
  const dot = s.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (comma >= 0) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/** 2026-03-15, 15/03/2026, 15-03-2026, 15.03.2026 (day first, as in South Africa) or 15 Mar 2026. */
export function parseDate(v: string): Date | null {
  const s = v.trim();
  if (!s) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return utcNoon(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
  if (m) return utcNoon(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}
function utcNoon(y: number, mo: number, d: number): Date | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, mo - 1, d, 10)); // 12:00 in South Africa, so the date never shifts
  return date.getUTCDate() === d ? date : null; // 31/02 is not a date
}

const yes = (v: string) => /^(y|yes|true|1|x|primary|main)$/i.test(v.trim());

// ---------- Customers ----------

type CustomerIndex = { byEmail: Map<string, string>; byName: Map<string, string> };

async function customerIndex(db: PrismaClient): Promise<CustomerIndex> {
  const all = await db.customer.findMany({ select: { id: true, name: true, email: true, contacts: { select: { email: true } } }, orderBy: [{ archived: "asc" }, { createdAt: "asc" }] });
  const byEmail = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const c of all) {
    for (const e of [c.email, ...c.contacts.map((x) => x.email)]) if (e && !byEmail.has(lower(e))) byEmail.set(lower(e), c.id);
    if (!byName.has(lower(c.name))) byName.set(lower(c.name), c.id);
  }
  return { byEmail, byName };
}

function findCustomer(ix: CustomerIndex, nameOrEmail: string): string | undefined {
  const v = lower(nameOrEmail);
  return ix.byName.get(v) ?? ix.byEmail.get(v);
}

async function importCustomer(ctx: Ctx, r: Row, ix: CustomerIndex, branches: Map<string, string>, warn: (m: string) => void): Promise<Outcome> {
  const contactName = clip(r.contactPerson, 200);
  const name = clip(r.name, 200) || contactName;
  if (!name) throw new RowError("No customer name (and no contact person).");
  const email = clip(r.email, 200);
  if (email && !isEmail(email)) throw new RowError(`"${email}" is not an email address.`);
  let branchId: string | undefined;
  if (r.branch?.trim()) {
    branchId = branches.get(lower(r.branch));
    if (!branchId) warn(`Branch "${r.branch.trim()}" is not in Settings, so no branch was set.`);
  }
  const fields = filled({
    type: customerType(r.type ?? ""),
    vatNumber: clip(r.vatNumber, 50),
    regNumber: clip(r.regNumber, 50),
    billingAddress: clip(r.billingAddress, 1000),
    siteAddress: clip(r.siteAddress, 1000),
    notes: clip(r.notes, 5000),
    leadSource: clip(r.leadSource, 80),
    branchId,
  });
  const contact = filled({ name: contactName, role: clip(r.contactRole, 120), email, phone: clip(r.phone, 50), mobile: clip(r.altPhone, 50) });

  const byEmail = email ? ix.byEmail.get(lower(email)) : undefined;
  const existing = byEmail || ix.byName.get(lower(name));
  if (existing) {
    if (ctx.mode === "skip") return "skipped";
    // Matched by email: the file may have a corrected name. Matched by name: keep Kudu's spelling.
    const rename = byEmail && r.name?.trim() && ix.byName.get(lower(name)) !== existing;
    await ctx.db.$transaction(async (tx) => {
      await tx.customer.update({ where: { id: existing }, data: { ...fields, ...(rename ? { name } : {}) } });
      if (Object.keys(contact).length) {
        const primary = await tx.customerContact.findFirst({ where: { customerId: existing, isPrimary: true } });
        if (primary) await tx.customerContact.update({ where: { id: primary.id }, data: contact });
        else await tx.customerContact.create({ data: { ...contact, customerId: existing, isPrimary: true, importBatchId: ctx.batchId } });
        await syncPrimaryMirror(tx, existing);
      }
    });
    if (rename) ix.byName.set(lower(name), existing);
    return "updated";
  }
  const c = await ctx.db.customer.create({
    data: {
      ...fields,
      name,
      leadSource: fields.leadSource || "CSV import",
      importBatchId: ctx.batchId,
      // The customer's own contact fields copy the primary contact (src/lib/contacts.ts).
      contactPerson: contact.name ?? "",
      email: contact.email ?? "",
      phone: contact.phone ?? "",
      altPhone: contact.mobile ?? "",
      ...(Object.keys(contact).length ? { contacts: { create: { ...contact, isPrimary: true, importBatchId: ctx.batchId } } } : {}),
    },
  });
  ix.byName.set(lower(name), c.id);
  if (email) ix.byEmail.set(lower(email), c.id);
  return "created";
}

// ---------- Contacts ----------

async function importContact(ctx: Ctx, r: Row, ix: CustomerIndex): Promise<Outcome> {
  const customerId = findCustomer(ix, r.customer ?? "");
  if (!customerId) throw new RowError(r.customer?.trim() ? `No customer called "${r.customer.trim()}" in Kudu. Import the customer first, or check the spelling.` : "No customer given.");
  const name = clip(r.name, 200);
  const email = clip(r.email, 200);
  if (!name && !email) throw new RowError("No contact name or email.");
  if (email && !isEmail(email)) throw new RowError(`"${email}" is not an email address.`);
  const data = filled({ name, role: clip(r.role, 120), email, phone: clip(r.phone, 50), mobile: clip(r.mobile, 50), notes: clip(r.notes, 2000) });
  const primary = yes(r.primary ?? "");
  return ctx.db.$transaction(async (tx) => {
    const same = await tx.customerContact.findFirst({
      where: { customerId, archived: false, OR: [...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : []), ...(name ? [{ name: { equals: name, mode: "insensitive" as const } }] : [])] },
    });
    let id: string;
    let outcome: Outcome;
    if (same) {
      if (ctx.mode === "skip") return "skipped";
      await tx.customerContact.update({ where: { id: same.id }, data });
      id = same.id;
      outcome = "updated";
    } else {
      const hasPrimary = await tx.customerContact.count({ where: { customerId, isPrimary: true, archived: false } });
      const c = await tx.customerContact.create({ data: { ...data, customerId, isPrimary: !hasPrimary, importBatchId: ctx.batchId } });
      id = c.id;
      outcome = "created";
    }
    if (primary) {
      await tx.customerContact.updateMany({ where: { customerId, isPrimary: true, id: { not: id } }, data: { isPrimary: false } });
      await tx.customerContact.update({ where: { id }, data: { isPrimary: true } });
    }
    await syncPrimaryMirror(tx, customerId);
    if (email) ix.byEmail.set(lower(email), customerId);
    return outcome;
  });
}

// ---------- Stock items ----------

async function importStock(ctx: Ctx, r: Row, locations: { byName: Map<string, string>; first?: string }, warn: (m: string) => void): Promise<Outcome> {
  const name = clip(r.name, 200);
  if (!name) throw new RowError("No item name.");
  const sku = clip(r.sku, 60);
  const money = (key: string, label: string) => {
    const v = r[key]?.trim();
    if (!v) return undefined;
    const n = parseNumber(v);
    if (n === null || Number.isNaN(n) || n < 0) throw new RowError(`${label} "${v}" is not an amount.`);
    return toCents(n);
  };
  const reorder = r.reorderLevel?.trim() ? parseNumber(r.reorderLevel) : null;
  if (reorder !== null && (Number.isNaN(reorder) || reorder < 0)) throw new RowError(`Reorder level "${r.reorderLevel}" is not a number.`);
  const qty = r.quantity?.trim() ? parseNumber(r.quantity) : null;
  if (qty !== null && Number.isNaN(qty)) throw new RowError(`Quantity "${r.quantity}" is not a number.`);
  const kind = r.kind?.trim() ? (/^serv/i.test(r.kind.trim()) ? "SERVICE" : "PRODUCT") : undefined;
  if (kind === "SERVICE" && qty) warn("Quantity ignored: no stock is kept for a service.");
  const data = filled({ kind, sku, unit: clip(r.unit, 20), costPrice: money("costPrice", "Cost price"), sellPrice: money("sellPrice", "Selling price"), reorderLevel: reorder ?? undefined, lineNotes: clip(r.lineNotes, 5000), notes: clip(r.notes, 2000) });

  const existing = (sku && (await ctx.db.stockItem.findFirst({ where: { sku: { equals: sku, mode: "insensitive" } }, select: { id: true } }))) || (await ctx.db.stockItem.findFirst({ where: { name: { equals: name, mode: "insensitive" } }, select: { id: true } }));
  if (existing) {
    if (ctx.mode === "skip") return "skipped";
    await ctx.db.stockItem.update({ where: { id: existing.id }, data: { ...data, name } });
    if (qty) warn("Quantity not changed: it is only booked in for new items. Use a stock count on the Inventory page to correct an existing item.");
    return "updated";
  }
  let locationId: string | undefined;
  if (qty && kind !== "SERVICE") {
    locationId = r.location?.trim() ? locations.byName.get(lower(r.location)) : locations.first;
    if (!locationId) throw new RowError(r.location?.trim() ? `No stock location called "${r.location.trim()}".` : "There is no stock location to book the quantity into. Add a warehouse on the Inventory page first.");
  }
  await ctx.db.$transaction(async (tx) => {
    const item = await tx.stockItem.create({ data: { ...data, name, importBatchId: ctx.batchId } });
    if (qty && locationId && kind !== "SERVICE") await applyMovement(tx, { itemId: item.id, kind: "ADJUST", quantity: roundQty(qty), toLocationId: locationId, note: "Opening stock (CSV import)", userId: ctx.userId, userName: ctx.userName });
  });
  return "created";
}

// ---------- Customer assets ----------

async function importAsset(ctx: Ctx, r: Row, ix: CustomerIndex): Promise<Outcome> {
  const customerId = findCustomer(ix, r.customer ?? "");
  if (!customerId) throw new RowError(r.customer?.trim() ? `No customer called "${r.customer.trim()}" in Kudu. Import the customer first, or check the spelling.` : "No customer given.");
  const name = clip(r.name, 120);
  if (!name) throw new RowError("No asset type / name.");
  let installedAt: Date | undefined;
  if (r.installedAt?.trim()) {
    const d = parseDate(r.installedAt);
    if (!d) throw new RowError(`"${r.installedAt.trim()}" is not a date. Use e.g. 2026-03-15 or 15/03/2026.`);
    installedAt = d;
  }
  const months = r.serviceMonths?.trim() ? parseNumber(r.serviceMonths) : null;
  if (months !== null && (Number.isNaN(months) || months < 0 || months > 120)) throw new RowError(`Service interval "${r.serviceMonths}" is not a number of months.`);
  const code = clip(r.code, 60);
  const data = filled({ code, location: clip(r.location, 200), serialNumber: clip(r.serialNumber, 100), installedAt, serviceMonths: months === null ? undefined : Math.round(months), notes: clip(r.notes, 2000) });
  const existing = code ? await ctx.db.customerAsset.findFirst({ where: { customerId, code: { equals: code, mode: "insensitive" } }, select: { id: true } }) : null;
  if (existing) {
    if (ctx.mode === "skip") return "skipped";
    await ctx.db.customerAsset.update({ where: { id: existing.id }, data: { ...data, name } });
    return "updated";
  }
  await ctx.db.customerAsset.create({ data: { ...data, name, customerId, importBatchId: ctx.batchId } });
  return "created";
}

// ---------- Pest control products ----------

async function importProduct(ctx: Ctx, r: Row): Promise<Outcome> {
  const name = clip(r.name, 200);
  if (!name) throw new RowError("No product name.");
  const data = filled({ activeIngredient: clip(r.activeIngredient, 200), regNumber: clip(r.regNumber, 60) });
  const existing = await ctx.db.product.findFirst({ where: { name: { equals: name, mode: "insensitive" } }, select: { id: true } });
  if (existing) {
    if (ctx.mode === "skip") return "skipped";
    await ctx.db.product.update({ where: { id: existing.id }, data });
    return "updated";
  }
  const last = await ctx.db.product.aggregate({ _max: { sortOrder: true } });
  await ctx.db.product.create({ data: { ...data, name, sortOrder: (last._max.sortOrder ?? 0) + 1, importBatchId: ctx.batchId } });
  return "created";
}

// ---------- Running a chunk ----------

/**
 * Imports one chunk of rows into the batch. `firstRow` is the spreadsheet row number of rows[0]
 * (the heading is row 1), so problems point at the row the person sees in Excel.
 */
export async function importChunk(ctx: Ctx, kind: ImportKind, rows: Row[], firstRow: number): Promise<ImportResult> {
  const res: ImportResult = { batchId: ctx.batchId, created: 0, updated: 0, skipped: 0, failed: 0, problems: [] };
  const needsCustomers = kind.key === "customers" || kind.key === "contacts" || kind.key === "assets";
  const ix = needsCustomers ? await customerIndex(ctx.db) : { byEmail: new Map(), byName: new Map() };
  const branches = kind.key === "customers" ? new Map((await ctx.db.branch.findMany({ select: { id: true, name: true } })).map((b) => [lower(b.name), b.id])) : new Map<string, string>();
  const locs = kind.key === "stock" ? await ctx.db.stockLocation.findMany({ where: { active: true }, select: { id: true, name: true, type: true }, orderBy: { name: "asc" } }) : [];
  const locations = { byName: new Map(locs.map((l) => [lower(l.name), l.id])), first: (locs.find((l) => l.type === "WAREHOUSE") ?? locs[0])?.id };

  for (let i = 0; i < rows.length; i++) {
    const row = firstRow + i;
    const warn = (message: string) => res.problems.push({ row, message, warning: true });
    try {
      const r = rows[i];
      const outcome =
        kind.key === "customers" ? await importCustomer(ctx, r, ix, branches, warn)
        : kind.key === "contacts" ? await importContact(ctx, r, ix)
        : kind.key === "stock" ? await importStock(ctx, r, locations, warn)
        : kind.key === "assets" ? await importAsset(ctx, r, ix)
        : await importProduct(ctx, r);
      res[outcome]++;
    } catch (e) {
      res.failed++;
      if (!(e instanceof RowError)) console.error("CSV import row failed", row, e);
      res.problems.push({ row, message: e instanceof RowError ? e.message : "Could not be saved (the value may be too long or invalid)." });
    }
  }

  const batch = await ctx.db.importBatch.findUniqueOrThrow({ where: { id: ctx.batchId }, select: { problems: true } });
  const problems = [...((batch.problems as ImportProblem[] | null) ?? []), ...res.problems].slice(0, MAX_PROBLEMS);
  await ctx.db.importBatch.update({
    where: { id: ctx.batchId },
    data: { created: { increment: res.created }, updated: { increment: res.updated }, skipped: { increment: res.skipped }, failed: { increment: res.failed }, problems: problems as Prisma.InputJsonValue },
  });
  return res;
}

// ---------- Undo ----------

/**
 * Removes the records an import added, except those already used since (a customer with
 * quotations, job cards, invoices, queries or documents; a stock item that has moved since;
 * an asset that has been checked; a contact on a document). Updates to records that were
 * already in Kudu are not undone. Returns what was removed and what was kept.
 */
export async function undoImport(db: PrismaClient, batchId: string): Promise<{ removed: number; kept: number }> {
  let removed = 0;
  let kept = 0;
  const tally = (r: number, all: number) => {
    removed += r;
    kept += all - r;
  };

  // Records added to customers that were already in Kudu (a NULL batch id never equals "not x" in SQL).
  const notThisBatch = { OR: [{ importBatchId: null }, { importBatchId: { not: batchId } }] };

  const contacts = await db.customerContact.findMany({
    where: { importBatchId: batchId, customer: notThisBatch },
    select: { id: true, customerId: true, _count: { select: { quotations: true, jobCards: true, invoices: true } } },
  });
  const freeContacts = contacts.filter((c) => !c._count.quotations && !c._count.jobCards && !c._count.invoices);
  if (freeContacts.length) {
    await db.customerContact.deleteMany({ where: { id: { in: freeContacts.map((c) => c.id) } } });
    for (const customerId of new Set(freeContacts.map((c) => c.customerId))) await ensurePrimary(db, customerId);
  }
  tally(freeContacts.length, contacts.length);

  const assets = await db.customerAsset.findMany({ where: { importBatchId: batchId, customer: notThisBatch }, select: { id: true, _count: { select: { checks: true } } } });
  const freeAssets = assets.filter((a) => !a._count.checks);
  await db.customerAsset.deleteMany({ where: { id: { in: freeAssets.map((a) => a.id) } } });
  tally(freeAssets.length, assets.length);

  const customers = await db.customer.findMany({
    where: { importBatchId: batchId },
    select: { id: true, _count: { select: { quotations: true, jobCards: true, invoices: true, queries: true, documents: true, tasks: true, formSubmissions: true, assets: true, portalUsers: true } } },
  });
  const freeCustomers = customers.filter((c) => Object.values(c._count).every((n) => n === 0));
  await db.customer.deleteMany({ where: { id: { in: freeCustomers.map((c) => c.id) } } }); // their contacts go with them
  tally(freeCustomers.length, customers.length);

  const items = await db.stockItem.findMany({ where: { importBatchId: batchId }, select: { id: true, _count: { select: { movements: true, poLines: true } } } });
  const freeItems = items.filter((i) => i._count.poLines === 0 && i._count.movements <= 1);
  // The one movement allowed is the opening stock this import booked in.
  const opening = await db.stockMovement.groupBy({ by: ["itemId"], where: { itemId: { in: freeItems.map((i) => i.id) }, note: { not: "Opening stock (CSV import)" } }, _count: true });
  const moved = new Set(opening.map((o) => o.itemId));
  const deletable = freeItems.filter((i) => !moved.has(i.id)).map((i) => i.id);
  await db.stockItem.deleteMany({ where: { id: { in: deletable } } }); // levels and movements go with them
  tally(deletable.length, items.length);

  const products = await db.product.deleteMany({ where: { importBatchId: batchId } });
  tally(products.count, products.count);

  return { removed, kept };
}
