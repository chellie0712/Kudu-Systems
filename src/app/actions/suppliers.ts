"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { num, parseJson, str } from "@/lib/form";
import { addDays, fromLocalInput, toCents } from "@/lib/format";
import { refreshBillPaid } from "@/lib/ledger/suppliers";
import { syncLedger } from "@/lib/ledger/sync";

const enc = encodeURIComponent;
const go = (path: string, key: "msg" | "err", text: string): never => {
  const [p, hash] = path.split("#");
  redirect(`${p}${p.includes("?") ? "&" : "?"}${key}=${enc(text)}${hash ? `#${hash}` : ""}`);
};
const backTo = (fd: FormData, fallback: string) => {
  const b = str(fd, "back");
  return b.startsWith("/") && !b.startsWith("//") ? b : fallback;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Post to the books straight away, so the overview is right; a failure here never loses the document. */
async function post(by: string) {
  try {
    await syncLedger(await tenantDb(), by);
  } catch {
    // shown on the Accounting overview the next time it opens
  }
  revalidatePath("/accounting");
}

// ---------- Suppliers ----------

export async function saveSupplier(fd: FormData) {
  await requirePermission("bills.edit");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/suppliers");
  const id = str(fd, "id");
  const data = {
    name: str(fd, "name").slice(0, 160),
    contactPerson: str(fd, "contactPerson").slice(0, 120),
    email: str(fd, "email").slice(0, 160),
    phone: str(fd, "phone").slice(0, 40),
    vatNumber: str(fd, "vatNumber").slice(0, 20),
    regNumber: str(fd, "regNumber").slice(0, 40),
    address: str(fd, "address").slice(0, 500),
    bankDetails: str(fd, "bankDetails").slice(0, 500),
    termsDays: Math.max(0, Math.min(365, Math.round(num(fd, "termsDays", 30)))),
    defaultAccountId: str(fd, "defaultAccountId") || null,
    notes: str(fd, "notes").slice(0, 2000),
    active: id ? fd.get("active") === "on" : true,
  };
  if (!data.name) go(back, "err", "The supplier needs a name.");
  if (data.vatNumber && !/^4\d{9}$/.test(data.vatNumber)) go(back, "err", "A South African VAT number has 10 digits and starts with 4.");
  const clash = await db.supplier.findUnique({ where: { name: data.name } });
  if (clash && clash.id !== id) go(back, "err", `There is already a supplier called ${data.name}.`);
  const s = id ? await db.supplier.update({ where: { id }, data }) : await db.supplier.create({ data });
  go(`/accounting/suppliers/${s.id}`, "msg", "Supplier saved.");
}

export async function deleteSupplier(fd: FormData) {
  await requirePermission("bills.edit");
  const db = await tenantDb();
  const id = str(fd, "id");
  const s = await db.supplier.findUnique({ where: { id }, include: { _count: { select: { bills: true, payments: true } } } });
  if (!s) go("/accounting/suppliers", "err", "Supplier not found.");
  if (s!._count.bills || s!._count.payments) go(`/accounting/suppliers/${id}`, "err", "This supplier has bills or payments, so it can't be deleted. Untick Active instead.");
  await db.supplier.delete({ where: { id } });
  go("/accounting/suppliers", "msg", `${s!.name} deleted.`);
}

// ---------- Bills and credit notes ----------

type FormLine = { accountId?: string; description?: string; amount?: string; vatAmount?: string };

export async function saveBill(fd: FormData) {
  const user = await requirePermission("bills.edit");
  const db = await tenantDb();
  const id = str(fd, "id");
  const back = backTo(fd, id ? `/accounting/bills/${id}/edit` : "/accounting/bills/new");
  let supplierId = str(fd, "supplierId");
  const newSupplier = str(fd, "newSupplier").slice(0, 160);
  const number = str(fd, "number").slice(0, 60);
  const day = str(fd, "date");
  const dueDay = str(fd, "dueDate");
  const isCredit = str(fd, "isCredit") === "1";
  if (!supplierId && !newSupplier) go(back, "err", "Pick the supplier, or type a new supplier's name.");
  if (!number) go(back, "err", "Enter the supplier's invoice or credit note number.");
  if (!DAY.test(day)) go(back, "err", "Pick the date on the supplier's document.");

  const accounts = new Set((await db.ledgerAccount.findMany({ where: { active: true }, select: { id: true } })).map((a) => a.id));
  const raw = parseJson<FormLine[]>(fd, "lines", []);
  const lines: { accountId: string; description: string; amount: number; vatAmount: number; sortOrder: number }[] = [];
  for (const l of Array.isArray(raw) ? raw.slice(0, 200) : []) {
    const amount = toCents(l.amount ?? "");
    const vatAmount = toCents(l.vatAmount ?? "");
    if (!amount && !vatAmount) continue;
    if (!l.accountId || !accounts.has(l.accountId)) go(back, "err", "Every line with an amount needs an account.");
    if (amount < 0 || vatAmount < 0) go(back, "err", "Amounts can't be negative. Capture a credit note for money the supplier gives back.");
    lines.push({ accountId: l.accountId!, description: String(l.description ?? "").slice(0, 300), amount, vatAmount, sortOrder: lines.length });
  }
  if (!lines.length) go(back, "err", "Add at least one line with an amount.");
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const vatAmount = lines.reduce((s, l) => s + l.vatAmount, 0);

  if (!supplierId) {
    const existing = await db.supplier.findUnique({ where: { name: newSupplier } });
    supplierId = existing?.id ?? (await db.supplier.create({ data: { name: newSupplier } })).id;
  }
  const supplier = await db.supplier.findUnique({ where: { id: supplierId } });
  if (!supplier) go(back, "err", "Supplier not found.");
  const date = fromLocalInput(day)!;
  const dueDate = DAY.test(dueDay) ? fromLocalInput(dueDay)! : addDays(date, supplier!.termsDays);
  const data = {
    supplierId,
    number,
    isCredit,
    date,
    dueDate,
    reference: str(fd, "reference").slice(0, 80),
    notes: str(fd, "notes").slice(0, 2000),
    poId: str(fd, "poId") || null,
    subtotal,
    vatAmount,
    total: subtotal + vatAmount,
  };
  let billId = id;
  try {
    if (id) {
      const current = await db.supplierBill.findUnique({ where: { id } });
      if (!current) go("/accounting/bills", "err", "Bill not found.");
      if (current!.amountPaid > data.total) go(back, "err", "More has been paid on this bill than the new total. Delete a payment first.");
      await db.$transaction([db.supplierBillLine.deleteMany({ where: { billId: id } }), db.supplierBill.update({ where: { id }, data: { ...data, lines: { create: lines } } })]);
    } else {
      billId = (await db.supplierBill.create({ data: { ...data, createdBy: user.name || user.email, lines: { create: lines } } })).id;
    }
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") go(back, "err", `${supplier!.name} already has a document numbered ${number}.`);
    throw e;
  }
  await post(user.name || user.email);
  go(`/accounting/bills/${billId}`, "msg", `${isCredit ? "Credit note" : "Bill"} saved and posted.`);
}

export async function deleteBill(fd: FormData) {
  const user = await requirePermission("bills.edit");
  const db = await tenantDb();
  const id = str(fd, "id");
  const bill = await db.supplierBill.findUnique({ where: { id }, include: { _count: { select: { payments: true } } } });
  if (!bill) go("/accounting/bills", "err", "Bill not found.");
  if (bill!._count.payments) go(`/accounting/bills/${id}`, "err", "Delete the payments on this bill first.");
  await db.supplierBill.delete({ where: { id } });
  await post(user.name || user.email);
  go("/accounting/bills", "msg", `${bill!.number} deleted. A reversal was posted to the books.`);
}

// ---------- Supplier payments ----------

export async function recordSupplierPayment(fd: FormData) {
  const user = await requirePermission("bills.edit");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/bills");
  const supplierId = str(fd, "supplierId");
  const billId = str(fd, "billId") || null;
  const day = str(fd, "date");
  const amount = toCents(str(fd, "amount"));
  const paidFromId = str(fd, "paidFromId");
  if (!DAY.test(day)) go(back, "err", "Pick the payment date.");
  if (amount <= 0) go(back, "err", "Enter the amount paid.");
  if (!(await db.ledgerAccount.findFirst({ where: { id: paidFromId, isBank: true } }))) go(back, "err", "Pick the bank or cash account it was paid from.");
  if (!(await db.supplier.findUnique({ where: { id: supplierId } }))) go(back, "err", "Supplier not found.");
  if (billId) {
    const bill = await db.supplierBill.findUnique({ where: { id: billId } });
    if (!bill || bill.supplierId !== supplierId || bill.isCredit) go(back, "err", "That bill isn't this supplier's.");
    if (amount > bill!.total - bill!.amountPaid) go(back, "err", `Only ${((bill!.total - bill!.amountPaid) / 100).toFixed(2)} is still owed on ${bill!.number}. Pay the rest on account.`);
  }
  await db.$transaction(async (tx) => {
    await tx.supplierPayment.create({
      data: { supplierId, billId, date: fromLocalInput(day)!, amount, paidFromId, method: str(fd, "method").slice(0, 30) || "EFT", reference: str(fd, "reference").slice(0, 80), createdBy: user.name || user.email },
    });
    await refreshBillPaid(tx, billId);
  });
  await post(user.name || user.email);
  go(back, "msg", "Payment recorded and posted.");
}

export async function deleteSupplierPayment(fd: FormData) {
  const user = await requirePermission("bills.edit");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/bills");
  const p = await db.supplierPayment.findUnique({ where: { id: str(fd, "id") } });
  if (!p) go(back, "err", "Payment not found.");
  await db.$transaction(async (tx) => {
    await tx.supplierPayment.delete({ where: { id: p!.id } });
    await refreshBillPaid(tx, p!.billId);
  });
  await post(user.name || user.email);
  go(back, "msg", "Payment deleted. A reversal was posted to the books.");
}
