"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { CustomerType } from "@prisma/client";
import { requirePermission } from "@/auth";
import { tenantDb, type TenantDb } from "@/lib/db";
import { str } from "@/lib/form";
import { customersForPicker, ensurePrimary, type CustomerWithContacts } from "@/lib/contacts";
import { currentBranchId } from "@/lib/branch";
import { emit } from "@/lib/workflows/events";

async function validBranch(db: TenantDb, id: string): Promise<string | null> {
  if (!id) return null;
  return (await db.branch.findUnique({ where: { id }, select: { id: true } }))?.id ?? null;
}

export async function saveCustomer(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("customers.edit");
  const id = str(fd, "id");
  const data = {
    type: str(fd, "type") === "INDIVIDUAL" ? CustomerType.INDIVIDUAL : CustomerType.BUSINESS,
    name: str(fd, "name"),
    vatNumber: str(fd, "vatNumber"),
    regNumber: str(fd, "regNumber"),
    billingAddress: str(fd, "billingAddress"),
    siteAddress: str(fd, "siteAddress"),
    notes: str(fd, "notes"),
    leadSource: str(fd, "leadSource").slice(0, 80),
    leadCampaign: str(fd, "leadCampaign").slice(0, 200),
    // Only when the form shows the branch field (i.e. branches exist).
    ...(fd.has("branchId") ? { branchId: (await validBranch(db, str(fd, "branchId"))) } : {}),
  };
  if (!data.name) throw new Error("Customer name is required");
  // The contact fields on the customer form are the primary contact's.
  const primary = { name: str(fd, "contactPerson"), email: str(fd, "email"), phone: str(fd, "phone"), mobile: str(fd, "altPhone") };
  const customer = await db.$transaction(async (tx) => {
    const c = id ? await tx.customer.update({ where: { id }, data }) : await tx.customer.create({ data });
    const existing = await tx.customerContact.findFirst({ where: { customerId: c.id, isPrimary: true } });
    if (existing) await tx.customerContact.update({ where: { id: existing.id }, data: primary });
    else if (Object.values(primary).some(Boolean)) await tx.customerContact.create({ data: { ...primary, customerId: c.id, isPrimary: true } });
    await ensurePrimary(tx, c.id);
    return c;
  });
  if (!id) await emit(db, "customer.created", customer.id);
  revalidatePath("/customers");
  redirect(`/customers/${customer.id}?msg=Customer+saved`);
}

export async function setCustomerArchived(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("customers.edit");
  const id = str(fd, "id");
  const archived = str(fd, "archived") === "true";
  await db.customer.update({ where: { id }, data: { archived } });
  revalidatePath("/customers");
  redirect(`/customers/${id}?msg=${archived ? "Customer+archived" : "Customer+restored"}`);
}

export async function deleteCustomer(fd: FormData) {
  const db = await tenantDb();
  await requirePermission("customers.delete");
  const id = str(fd, "id");
  const counts = await db.customer.findUniqueOrThrow({
    where: { id },
    select: { _count: { select: { quotations: true, jobCards: true, invoices: true } } },
  });
  const { quotations, jobCards, invoices } = counts._count;
  if (quotations + jobCards + invoices > 0) {
    redirect(`/customers/${id}?err=This+customer+has+documents.+Archive+them+instead+of+deleting.`);
  }
  await db.customer.delete({ where: { id } });
  revalidatePath("/customers");
  redirect("/customers?msg=Customer+deleted");
}

export type QuickCustomerInput = {
  type: "BUSINESS" | "INDIVIDUAL";
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  altPhone: string;
  siteAddress: string;
  billingAddress: string;
  vatNumber: string;
  /** Add it even though a customer with the same name or email exists. */
  force?: boolean;
};

export type QuickCustomerResult = {
  customer?: CustomerWithContacts;
  duplicate?: { id: string; name: string };
  error?: string;
};

/**
 * Adds a customer from the customer picker on a quotation, job card or invoice, without
 * leaving the form. Answers with the customer as the picker lists it, so it can be chosen at once.
 */
export async function quickAddCustomer(input: QuickCustomerInput): Promise<QuickCustomerResult> {
  const user = await requirePermission("customers.edit");
  const db = await tenantDb();
  const t = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const contact = { name: t(input.contactPerson, 200), email: t(input.email, 200), phone: t(input.phone, 50), mobile: t(input.altPhone, 50) };
  const name = t(input.name, 200) || contact.name;
  if (!name) return { error: "Give the customer's name (or the person's name)." };
  if (contact.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) return { error: `"${contact.email}" is not an email address.` };
  if (!input.force) {
    const same = await db.customer.findFirst({
      where: { OR: [{ name: { equals: name, mode: "insensitive" } }, ...(contact.email ? [{ email: { equals: contact.email, mode: "insensitive" as const } }] : [])] },
      select: { id: true, name: true },
    });
    if (same) return { duplicate: same };
  }
  const branch = await currentBranchId();
  const c = await db.customer.create({
    data: {
      type: input.type === "INDIVIDUAL" ? CustomerType.INDIVIDUAL : CustomerType.BUSINESS,
      name,
      siteAddress: t(input.siteAddress, 1000),
      billingAddress: t(input.billingAddress, 1000) || t(input.siteAddress, 1000),
      vatNumber: t(input.vatNumber, 50),
      ...(branch ? { branchId: branch } : user.branchId ? { branchId: await validBranch(db, user.branchId) } : {}),
      // The customer's own contact fields copy the primary contact (src/lib/contacts.ts).
      contactPerson: contact.name,
      email: contact.email,
      phone: contact.phone,
      altPhone: contact.mobile,
      ...(Object.values(contact).some(Boolean) ? { contacts: { create: { ...contact, isPrimary: true } } } : {}),
    },
  });
  await emit(db, "customer.created", c.id);
  revalidatePath("/customers");
  const [customer] = await customersForPicker(db, { id: c.id });
  return { customer };
}
