"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { StockLocationType } from "@prisma/client";
import { requirePermission, requireUser } from "@/auth";
import { tenantDb, type TenantDb } from "@/lib/db";
import { num, str } from "@/lib/form";
import { toCents } from "@/lib/format";
import { can, canAccessJobCard } from "@/lib/permissions";
import { applyMovement, fmtQty, roundQty, serviceStockError } from "@/lib/inventory";
import { computeTotals } from "@/lib/totals";

const go = (path: string, kind: "msg" | "err", text: string, hash = ""): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(text)}${hash}`);

const back = (fd: FormData, fallback: string) => {
  const to = str(fd, "returnTo");
  return to.startsWith("/") ? to : fallback;
};

// ---------- Items and locations ----------

export async function saveStockItem(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("inventory.manage");
  const id = str(fd, "id");
  const data = {
    name: str(fd, "name"),
    kind: str(fd, "kind") === "SERVICE" ? "SERVICE" : "PRODUCT",
    sku: str(fd, "sku"),
    unit: str(fd, "unit") || "each",
    costPrice: Math.max(0, toCents(str(fd, "costPrice"))),
    sellPrice: Math.max(0, toCents(str(fd, "sellPrice"))),
    reorderLevel: Math.max(0, num(fd, "reorderLevel", 0)),
    notes: str(fd, "notes"),
    lineNotes: str(fd, "lineNotes").slice(0, 5000),
    active: id ? fd.get("active") === "on" : true,
  };
  if (!data.name) go(back(fd, id ? `/inventory/${id}` : "/inventory/new"), "err", "The item needs a name.");
  if (data.kind === "SERVICE") {
    // A service never holds stock, so it can't keep quantities from when it was a product.
    data.reorderLevel = 0;
    if (id) {
      const held = await db.stockLevel.findMany({ where: { itemId: id, NOT: { quantity: 0 } }, include: { location: { select: { name: true } } } });
      if (held.length)
        go(
          `/inventory/${id}`,
          "err",
          `This item still has stock on hand (${held.map((l) => `${l.location.name}: ${fmtQty(l.quantity)}`).join(", ")}). Do a stock count to 0 at each location first, then change it to a service.`,
        );
    }
  }
  const item = id ? await db.stockItem.update({ where: { id }, data }) : await db.stockItem.create({ data });
  revalidatePath("/inventory");
  go(id ? `/inventory/${item.id}` : "/inventory", "msg", "Item saved");
}

export async function deleteStockItem(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("inventory.delete");
  const id = str(fd, "id");
  const billed = await db.stockMovement.count({ where: { itemId: id, invoiceId: { not: null } } });
  if (billed) go(`/inventory/${id}`, "err", "This item is on invoices, so it can't be deleted. Untick “Active” to hide it.");
  await db.stockItem.delete({ where: { id } });
  go("/inventory", "msg", "Item deleted");
}

/** Deletes the ticked items on the Inventory list. Items already billed on an invoice are kept (made inactive instead). */
export async function deleteStockItems(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("inventory.delete");
  const returnTo = back(fd, "/inventory");
  const ids = [...new Set(fd.getAll("ids").map(String).filter(Boolean))];
  if (!ids.length) go(returnTo, "err", "Tick the items you want to delete first.");
  if (str(fd, "confirmText").toUpperCase() !== "DELETE") go(returnTo, "err", "Type DELETE to confirm.");
  const billed = await db.stockMovement.groupBy({ by: ["itemId"], where: { itemId: { in: ids }, invoiceId: { not: null } } });
  const keep = new Set(billed.map((b) => b.itemId));
  const del = ids.filter((id) => !keep.has(id));
  const { count } = await db.stockItem.deleteMany({ where: { id: { in: del } } }); // levels and movements go with them
  if (keep.size) await db.stockItem.updateMany({ where: { id: { in: [...keep] } }, data: { active: false } });
  revalidatePath("/inventory");
  go(
    returnTo,
    "msg",
    `${count} item${count === 1 ? "" : "s"} deleted.` +
      (keep.size ? ` ${keep.size} item${keep.size === 1 ? " is" : "s are"} on invoices, so ${keep.size === 1 ? "it was" : "they were"} made inactive instead of deleted.` : ""),
  );
}

export async function saveStockLocation(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("inventory.manage");
  const id = str(fd, "id");
  const type = str(fd, "type") === "VAN" ? StockLocationType.VAN : StockLocationType.WAREHOUSE;
  const data = {
    name: str(fd, "name"),
    type,
    userId: type === "VAN" ? str(fd, "userId") || null : null,
    active: id ? fd.get("active") === "on" : true,
  };
  if (!data.name) go("/inventory?tab=locations", "err", "The location needs a name.");
  if (id) await db.stockLocation.update({ where: { id }, data });
  else await db.stockLocation.create({ data });
  go("/inventory?tab=locations", "msg", "Location saved");
}

// ---------- Stock movements ----------

async function refuseService(db: TenantDb, itemId: string, path: string, hash = "") {
  const msg = await serviceStockError(db, itemId);
  if (msg) go(path, "err", msg, hash);
}

function qtyFrom(fd: FormData): number {
  return roundQty(num(fd, "quantity", 0));
}

export async function receiveStock(fd: FormData) {
  const db = await tenantDb();
  const user = await requirePermission("inventory.manage");
  const to = back(fd, "/inventory");
  const itemId = str(fd, "itemId");
  const locationId = str(fd, "locationId");
  const quantity = qtyFrom(fd);
  if (!itemId || !locationId || quantity <= 0) go(to, "err", "Choose an item, a location and a quantity above 0.");
  await refuseService(db, itemId, to);
  const cost = str(fd, "costPrice");
  await db.$transaction(async (tx) => {
    await applyMovement(tx, { itemId, kind: "RECEIVE", quantity, toLocationId: locationId, note: str(fd, "note"), userId: user.id, userName: user.name });
    // Receiving at a new price updates the item's cost price.
    if (cost) await tx.stockItem.update({ where: { id: itemId }, data: { costPrice: Math.max(0, toCents(cost)) } });
  });
  revalidatePath("/inventory");
  go(to, "msg", "Stock received");
}

export async function transferStock(fd: FormData) {
  const db = await tenantDb();
  const user = await requirePermission("inventory.manage");
  const to = back(fd, "/inventory");
  const itemId = str(fd, "itemId");
  const fromLocationId = str(fd, "fromLocationId");
  const toLocationId = str(fd, "toLocationId");
  const quantity = qtyFrom(fd);
  if (!itemId || !fromLocationId || !toLocationId || quantity <= 0) go(to, "err", "Choose an item, both locations and a quantity above 0.");
  if (fromLocationId === toLocationId) go(to, "err", "Choose two different locations.");
  await refuseService(db, itemId, to);
  await db.$transaction((tx) => applyMovement(tx, { itemId, kind: "TRANSFER", quantity, fromLocationId, toLocationId, note: str(fd, "note"), userId: user.id, userName: user.name }));
  revalidatePath("/inventory");
  go(to, "msg", "Stock transferred");
}

/** Stock count: sets the level at a location to what was counted, recording the difference. */
export async function adjustStock(fd: FormData) {
  const db = await tenantDb();
  const user = await requirePermission("inventory.manage");
  const to = back(fd, "/inventory");
  const itemId = str(fd, "itemId");
  const locationId = str(fd, "locationId");
  const raw = str(fd, "counted");
  if (!itemId || !locationId || raw === "") go(to, "err", "Choose an item and a location, and enter the counted quantity.");
  await refuseService(db, itemId, to);
  const counted = roundQty(num(fd, "counted", 0));
  const level = await db.stockLevel.findUnique({ where: { itemId_locationId: { itemId, locationId } } });
  const delta = roundQty(counted - (level?.quantity ?? 0));
  if (delta === 0) go(to, "msg", "Count matches; nothing changed.");
  await db.$transaction((tx) => applyMovement(tx, { itemId, kind: "ADJUST", quantity: delta, toLocationId: locationId, note: str(fd, "note") || "Stock count", userId: user.id, userName: user.name }));
  revalidatePath("/inventory");
  go(to, "msg", "Stock count saved");
}

// ---------- Stock used on job cards ----------

export async function useStockOnJob(fd: FormData) {
  const db = await tenantDb();
  const user = await requirePermission("stock.use");
  const jobCardId = str(fd, "jobCardId");
  const path = `/job-cards/${jobCardId}`;
  const jc = await db.jobCard.findUnique({ where: { id: jobCardId }, select: { id: true, technicianId: true } });
  if (!jc) redirect("/job-cards");
  if (!canAccessJobCard(user, jc)) redirect("/no-access?need=jobcards.viewAll");
  const itemId = str(fd, "itemId");
  const locationId = str(fd, "locationId");
  const quantity = qtyFrom(fd);
  if (!itemId || !locationId || quantity <= 0) go(path, "err", "Choose a product, where it came from, and a quantity above 0.", "#stock");
  await refuseService(db, itemId, path, "#stock");
  if (!can(user, "inventory.manage")) {
    // Technicians book stock out of their own van only.
    const van = await db.stockLocation.findFirst({ where: { id: locationId, type: "VAN", userId: user.id } });
    if (!van) go(path, "err", "You can only use stock from your own van.", "#stock");
  }
  await db.$transaction((tx) =>
    applyMovement(tx, { itemId, kind: "USE", quantity, fromLocationId: locationId, jobCardId, note: str(fd, "note"), userId: user.id, userName: user.name }),
  );
  revalidatePath(path);
  go(path, "msg", "Stock recorded", "#stock");
}

/** Takes back a "used on job" entry that has not been billed, returning the stock to where it came from. */
export async function undoStockUse(fd: FormData) {
  const db = await tenantDb();
  const user = await requirePermission("stock.use");
  const m = await db.stockMovement.findUnique({ where: { id: str(fd, "id") }, include: { jobCard: { select: { id: true, technicianId: true } } } });
  if (!m || m.kind !== "USE" || !m.jobCard) redirect("/job-cards");
  const path = `/job-cards/${m.jobCard.id}`;
  if (!canAccessJobCard(user, m.jobCard)) redirect("/no-access?need=jobcards.viewAll");
  if (!can(user, "inventory.manage") && m.userId !== user.id) go(path, "err", "You can only remove stock you recorded yourself.", "#stock");
  if (m.invoiceId) go(path, "err", "This stock is already on an invoice.", "#stock");
  await db.$transaction(async (tx) => {
    if (m.fromLocationId) {
      await tx.stockLevel.upsert({
        where: { itemId_locationId: { itemId: m.itemId, locationId: m.fromLocationId } },
        update: { quantity: { increment: m.quantity } },
        create: { itemId: m.itemId, locationId: m.fromLocationId, quantity: m.quantity },
      });
    }
    await tx.stockMovement.delete({ where: { id: m.id } });
  });
  revalidatePath(path);
  go(path, "msg", "Stock entry removed and returned", "#stock");
}

/** Adds the job's unbilled materials (at each item's sell price) to its newest draft invoice. */
export async function billMaterialsToDraft(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("materials.bill");
  const jobCardId = str(fd, "jobCardId");
  const path = `/job-cards/${jobCardId}`;
  const invoice = await db.invoice.findFirst({
    where: { jobCardId, status: "DRAFT" },
    orderBy: { createdAt: "desc" },
    include: { items: true },
  });
  if (!invoice) go(path, "err", "There is no draft invoice for this job card. Create the invoice first, then add the materials.", "#stock");
  const used = await db.stockMovement.findMany({ where: { jobCardId, kind: "USE", invoiceId: null }, include: { item: true } });
  if (!used.length) go(path, "err", "There are no unbilled materials on this job card.", "#stock");
  // One line per product.
  const byItem = new Map<string, { description: string; quantity: number; unit: string; unitPrice: number; stockItemId: string }>();
  for (const m of used) {
    const line = byItem.get(m.itemId) ?? { description: m.item.name, quantity: 0, unit: m.item.unit, unitPrice: m.item.sellPrice, stockItemId: m.itemId };
    line.quantity = roundQty(line.quantity + m.quantity);
    byItem.set(m.itemId, line);
  }
  const inv = invoice!;
  const lines = [...byItem.values()];
  const totals = computeTotals([...inv.items, ...lines], inv.vatRate, inv.discount);
  await db.$transaction([
    db.invoiceItem.createMany({ data: lines.map((l, i) => ({ ...l, invoiceId: inv.id, sortOrder: inv.items.length + i })) }),
    db.invoice.update({ where: { id: inv.id }, data: { ...totals, approvedAt: null, approvedBy: "" } }),
    db.stockMovement.updateMany({ where: { id: { in: used.map((m) => m.id) } }, data: { invoiceId: inv.id } }),
  ]);
  revalidatePath(`/invoices/${inv.id}`);
  redirect(`/invoices/${inv.id}?msg=${encodeURIComponent(`Materials added from the job card (${lines.length} line${lines.length === 1 ? "" : "s"})`)}`);
}

// ---------- Add to inventory from a quotation or invoice line ----------

export type QuickStockInput = { name: string; kind: "PRODUCT" | "SERVICE"; sku: string; unit: string; sellPrice: number; costPrice: number; lineNotes?: string };
export type QuickStockResult =
  | { ok: true; existing: boolean; item: { id: string; name: string; sku: string; unit: string; sellPrice: number; kind: string; lineNotes: string } }
  | { ok: false; error: string };

/** Saves a product or service typed on a quotation or invoice into the inventory. Prices in cents. */
export async function quickAddStockItem(input: QuickStockInput): Promise<QuickStockResult> {
  const user = await requireUser();
  if (!can(user, "inventory.manage")) return { ok: false, error: "You may not add items to the inventory." };
  const db = await tenantDb();
  const name = String(input.name ?? "").trim().slice(0, 200);
  if (!name) return { ok: false, error: "Give it a name." };
  const select = { id: true, name: true, sku: true, unit: true, sellPrice: true, kind: true, lineNotes: true } as const;
  const same = await db.stockItem.findFirst({ where: { name: { equals: name, mode: "insensitive" }, active: true }, select });
  if (same) return { ok: true, existing: true, item: same };
  const kind = input.kind === "SERVICE" ? "SERVICE" : "PRODUCT";
  const money = (v: unknown) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
  const item = await db.stockItem.create({
    data: { name, kind, sku: String(input.sku ?? "").trim().slice(0, 80), unit: String(input.unit ?? "").trim().slice(0, 40) || "each", sellPrice: money(input.sellPrice), costPrice: money(input.costPrice), lineNotes: String(input.lineNotes ?? "").slice(0, 5000) },
    select,
  });
  revalidatePath("/inventory");
  return { ok: true, existing: false, item };
}
