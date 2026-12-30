"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import type { DocEmailKind } from "@prisma/client";
import { requirePermission } from "@/auth";
import { currentCompany } from "@/lib/db";
import { str, num } from "@/lib/form";
import { getSettings } from "@/lib/settings";
import { MAIN_COMPANY_ID } from "@/lib/platform";
import { decryptSecret, encryptSecret } from "@/lib/secret";
import { approvalState, maySend, quoteApprovalState } from "@/lib/approval";
import { refreshInvoicePaid } from "@/lib/invoicePayments";
import { syncWarrantyNo } from "@/lib/warranty";
import { emit } from "@/lib/workflows/events";
import { autoSend } from "@/lib/accounting/sync";
import { pagePdf } from "@/lib/pdf";
import { siteUrl } from "@/lib/email/links";
import { buildMime } from "@/lib/email/mime";
import { MailError, forgetToken, sendRaw, smtpError, smtpTransport } from "@/lib/email/providers";
import {
  DEFAULT_TEMPLATES,
  KIND_LABELS,
  KIND_PATHS,
  companySendAccount,
  loadDocForEmail,
  parseAddresses,
  renderDocEmail,
  requireDocEmailPermission,
  rotateCompanySecret,
} from "@/lib/email/docEmail";

const enc = encodeURIComponent;
const settingsUrl = (q: string, hash = "mailbox") => `/settings/email?${q}#${hash}`;
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
const KINDS: DocEmailKind[] = ["QUOTE", "JOB_CARD", "INVOICE"];
const isKind = (v: string): v is DocEmailKind => (KINDS as string[]).includes(v);

// ---------- The company's sending address ----------

/** Connect (or update) the company address through SMTP. The connection is tested before saving. */
export async function saveCompanySmtp(fd: FormData) {
  const user = await requirePermission("settings.manage");
  const { db } = await currentCompany();
  const existing = await db.companyMailbox.findUnique({ where: { id: 1 } });
  const email = str(fd, "email").toLowerCase();
  const host = str(fd, "smtpHost").toLowerCase();
  const port = Math.round(num(fd, "smtpPort", 587));
  const secure = str(fd, "smtpSecurity") === "ssl";
  const smtpUser = str(fd, "smtpUser") || email;
  const typed = String(fd.get("smtpPassword") ?? "");
  const password = typed || (existing?.provider === "SMTP" ? decryptSecret(existing.secret) : "");
  if (!parseAddresses(email).ok.length) redirect(settingsUrl(`err=${enc("Enter the company email address, e.g. accounts@yourdomain.co.za.")}`));
  if (!host || !/^[a-z0-9.-]+$/.test(host)) redirect(settingsUrl(`err=${enc("Enter the mail server name, e.g. mail.yourdomain.co.za.")}`));
  if (!(port > 0 && port < 65536)) redirect(settingsUrl(`err=${enc("The port must be a number such as 465 or 587.")}`));
  if (!password) redirect(settingsUrl(`err=${enc("Enter the mailbox password.")}`));

  const transport = smtpTransport({ host, port, secure, user: smtpUser, password });
  try {
    await transport.verify();
  } catch (e) {
    redirect(settingsUrl(`err=${enc(smtpError(e).message)}`));
  } finally {
    transport.close();
  }
  const { company } = await currentCompany();
  forgetToken(`company-mailbox:${company.id}`);
  const data = { provider: "SMTP" as const, email, secret: encryptSecret(password), smtpHost: host, smtpPort: port, smtpSecure: secure, smtpUser, lastError: "", connectedBy: user.name || user.email };
  const settings = await getSettings();
  await db.companyMailbox.upsert({ where: { id: 1 }, update: data, create: { ...data, id: 1, fromName: settings.companyName } });
  revalidatePath("/settings/email");
  redirect(settingsUrl(`msg=${enc(`Connected. Quotations, job cards and invoices will be emailed from ${email}. Send yourself a test to check.`)}`));
}

export async function updateCompanyMailbox(fd: FormData) {
  await requirePermission("settings.manage");
  const { db } = await currentCompany();
  const replyTo = str(fd, "replyTo");
  if (replyTo && !parseAddresses(replyTo).ok.length) redirect(settingsUrl(`err=${enc("The reply-to address is not a valid email address.")}`));
  await db.companyMailbox.update({ where: { id: 1 }, data: { fromName: str(fd, "fromName").slice(0, 100), replyTo: replyTo.toLowerCase() } });
  revalidatePath("/settings/email");
  redirect(settingsUrl(`msg=${enc("Saved.")}`));
}

export async function disconnectCompanyMailbox() {
  await requirePermission("settings.manage");
  const { db, company } = await currentCompany();
  forgetToken(`company-mailbox:${company.id}`);
  await db.companyMailbox.deleteMany({ where: { id: 1 } });
  revalidatePath("/settings/email");
  redirect(settingsUrl(`msg=${enc("Disconnected. Kudu no longer has access to that mailbox.")}`));
}

export async function sendCompanyMailboxTest() {
  const user = await requirePermission("settings.manage");
  const { db, company } = await currentCompany();
  const box = await db.companyMailbox.findUnique({ where: { id: 1 } });
  if (!box) redirect(settingsUrl(`err=${enc("Connect the company mailbox first.")}`));
  const settings = await getSettings();
  const body = `This is a test from Kudu.\n\nQuotations, job cards and invoices you email to customers will come from ${box.email}.`;
  const { html, text } = renderDocEmail(body, settings, null, null);
  const raw = buildMime({
    from: { email: box.email, name: box.fromName || settings.companyName },
    to: { email: user.email, name: user.name },
    ...(box.replyTo ? { replyTo: { email: box.replyTo } } : {}),
    subject: "Kudu test email",
    text,
    html,
    headers: { "X-Mailer": "Kudu CRM" },
  });
  try {
    await sendRaw(companySendAccount(box, company.id), raw, user.email, rotateCompanySecret(db));
  } catch (e) {
    await db.companyMailbox.update({ where: { id: 1 }, data: { lastError: why(e).slice(0, 500) } });
    redirect(settingsUrl(`err=${enc(`The test did not send: ${why(e)}`)}`));
  }
  await db.companyMailbox.update({ where: { id: 1 }, data: { lastError: "", lastUsedAt: new Date() } });
  redirect(settingsUrl(`msg=${enc(`Test sent from ${box.email} to ${user.email}. Check your inbox (and spam folder).`)}`));
}

// ---------- Templates ----------

export async function saveDocEmailTemplate(fd: FormData) {
  await requirePermission("settings.manage");
  const { db } = await currentCompany();
  const id = str(fd, "id");
  const kind = str(fd, "kind");
  if (!isKind(kind)) redirect(settingsUrl(`err=${enc("Unknown document type.")}`, "templates"));
  const data = {
    name: str(fd, "name").slice(0, 100) || DEFAULT_TEMPLATES[kind].name,
    subject: str(fd, "subject").slice(0, 250),
    body: String(fd.get("body") ?? "").replace(/\r\n?/g, "\n").slice(0, 20_000),
  };
  if (!data.subject || !data.body.trim()) redirect(settingsUrl(`err=${enc("A template needs a subject and a message.")}`, `tpl-${kind}`));
  const makeDefault = str(fd, "isDefault") === "on";
  const saved = await db.$transaction(async (tx) => {
    const t = id ? await tx.docEmailTemplate.update({ where: { id }, data }) : await tx.docEmailTemplate.create({ data: { ...data, kind } });
    const hasDefault = await tx.docEmailTemplate.count({ where: { kind, isDefault: true, id: { not: t.id } } });
    if (makeDefault || !hasDefault) {
      await tx.docEmailTemplate.updateMany({ where: { kind, id: { not: t.id } }, data: { isDefault: false } });
      await tx.docEmailTemplate.update({ where: { id: t.id }, data: { isDefault: true } });
    }
    return t;
  });
  revalidatePath("/settings/email");
  redirect(settingsUrl(`msg=${enc(`Template “${saved.name}” saved.`)}`, `tpl-${kind}`));
}

export async function deleteDocEmailTemplate(fd: FormData) {
  await requirePermission("settings.manage");
  const { db } = await currentCompany();
  const t = await db.docEmailTemplate.findUnique({ where: { id: str(fd, "id") } });
  if (!t) redirect(settingsUrl("", "templates"));
  if ((await db.docEmailTemplate.count({ where: { kind: t.kind } })) <= 1) {
    redirect(settingsUrl(`err=${enc(`Keep at least one ${KIND_LABELS[t.kind].toLowerCase()} template. Change its wording instead.`)}`, `tpl-${t.kind}`));
  }
  await db.$transaction(async (tx) => {
    await tx.docEmailTemplate.delete({ where: { id: t.id } });
    if (t.isDefault) {
      const next = await tx.docEmailTemplate.findFirst({ where: { kind: t.kind }, orderBy: { name: "asc" } });
      if (next) await tx.docEmailTemplate.update({ where: { id: next.id }, data: { isDefault: true } });
    }
  });
  revalidatePath("/settings/email");
  redirect(settingsUrl(`msg=${enc(`Template “${t.name}” deleted.`)}`, `tpl-${t.kind}`));
}

// ---------- Sending a document ----------

export type SendDocState = { error?: string };

/** The address this request came in on, so the PDF renderer can open the page with the same sign-in. */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "localhost:3000";
  const proto = h.get("x-forwarded-proto")?.split(",")[0] || (/^(localhost|127\.)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

export async function sendDocumentEmail(_prev: SendDocState, fd: FormData): Promise<SendDocState> {
  const kind = str(fd, "kind");
  if (!isKind(kind)) return { error: "Unknown document type." };
  const user = await requireDocEmailPermission(kind);
  const { db, company } = await currentCompany();
  const settings = await getSettings();
  const id = str(fd, "id");
  const doc = await loadDocForEmail(db, kind, id, settings, user.name || user.email);
  if (!doc) return { error: "That document no longer exists." };

  const box = await db.companyMailbox.findUnique({ where: { id: 1 } });
  if (!box) return { error: "No company email address is connected yet. An admin connects it in Settings → Email to customers." };

  const to = parseAddresses(str(fd, "to"));
  const cc = parseAddresses(str(fd, "cc"));
  if (to.bad.length || cc.bad.length) return { error: `Not a valid email address: ${[...to.bad, ...cc.bad].join(", ")}` };
  if (!to.ok.length) return { error: "Add at least one address to send to." };
  if (to.ok.length + cc.ok.length > 20) return { error: "Send to at most 20 addresses at a time." };
  const subject = str(fd, "subject").slice(0, 250);
  const body = String(fd.get("body") ?? "").replace(/\r\n?/g, "\n").slice(0, 20_000);
  if (!subject) return { error: "Add a subject." };
  if (!body.trim()) return { error: "Write a message." };
  if (/\{\{\s*[a-z_]+\s*\}\}/i.test(subject + body)) return { error: "The email still has a {{field}} that could not be filled in. Replace it with the right wording." };
  const attach = str(fd, "attachPdf") === "on";
  const markSent = str(fd, "markSent") === "on";

  // Quotations and invoices that need approval can't go to the customer before they have it.
  if (kind === "QUOTE" && doc.status === "DRAFT") {
    const q = await db.quotation.findUniqueOrThrow({ where: { id } });
    if (!maySend(quoteApprovalState(q, settings))) return { error: "This quotation needs approval before it can be sent to the customer." };
  }
  if (kind === "INVOICE" && doc.status === "DRAFT") {
    const inv = await db.invoice.findUniqueOrThrow({ where: { id } });
    if (!maySend(approvalState(inv, settings))) return { error: "This invoice needs approval before it can be sent to the customer." };
  }
  if (kind === "INVOICE" && doc.status === "CANCELLED") return { error: "This invoice is cancelled." };

  let pdf: Uint8Array | null = null;
  const fileName = `${doc.number.replace(/[^A-Za-z0-9 ._-]/g, "").trim() || "document"}.pdf`;
  if (attach) {
    try {
      const h = await headers();
      pdf = await pagePdf(`${await requestOrigin()}${KIND_PATHS[kind]}/${id}`, h.get("cookie") ?? "");
    } catch (e) {
      console.error("Document email: PDF failed", kind, id, e);
      return { error: `The PDF could not be made (${why(e)}). Try again, or untick "Attach PDF" and send without it.` };
    }
  }

  const base = await siteUrl();
  const logoUrl = settings.logo || company.id === MAIN_COMPANY_ID ? `${base}/api/email/logo/${enc(company.id)}` : null;
  const { html, text } = renderDocEmail(body, settings, logoUrl, pdf ? fileName : null);
  const contactName = doc.contact?.name || doc.customer.contactPerson;
  const raw = buildMime({
    from: { email: box.email, name: box.fromName || settings.companyName },
    to: to.ok.map((email, i) => ({ email, name: i === 0 && to.ok.length === 1 ? contactName : "" })),
    cc: cc.ok.map((email) => ({ email })),
    ...(box.replyTo ? { replyTo: { email: box.replyTo } } : {}),
    subject,
    text,
    html,
    headers: { "X-Mailer": "Kudu CRM" },
    attachments: pdf ? [{ filename: fileName, contentType: "application/pdf", content: pdf }] : [],
  });

  try {
    await sendRaw(companySendAccount(box, company.id), raw, [...to.ok, ...cc.ok], rotateCompanySecret(db));
  } catch (e) {
    const msg = e instanceof MailError ? e.message : why(e);
    await db.companyMailbox.update({ where: { id: 1 }, data: { lastError: msg.slice(0, 500) } });
    return { error: `The email was not sent: ${msg}` };
  }

  await db.companyMailbox.update({ where: { id: 1 }, data: { lastError: "", lastUsedAt: new Date() } });
  await db.docEmail.create({
    data: {
      kind, docId: id, docNumber: doc.number, customerId: doc.customerId,
      to: to.ok.join(", "), cc: cc.ok.join(", "), subject, body, attachedPdf: !!pdf,
      fromEmail: box.email, sentById: user.id, sentByName: user.name || user.email,
    },
  });

  // Mark a draft as sent, with the same follow-on steps as the "Mark as sent" button.
  let marked = false;
  if (markSent && kind === "QUOTE" && doc.status === "DRAFT") {
    await db.quotation.update({ where: { id }, data: { status: "SENT" } });
    await emit(db, "quote.status", id, { status: "SENT" });
    marked = true;
  }
  if (markSent && kind === "INVOICE" && doc.status === "DRAFT") {
    const updated = await db.invoice.update({ where: { id }, data: { status: "SENT" } });
    await syncWarrantyNo(db, [updated.jobCardId]);
    await refreshInvoicePaid(db, id);
    const now = await db.invoice.findUnique({ where: { id }, select: { status: true } });
    if (now && now.status !== "DRAFT") await emit(db, "invoice.status", id, { status: now.status });
    await autoSend(db, id);
    marked = true;
  }

  revalidatePath(`${KIND_PATHS[kind]}/${id}`);
  const all = [...to.ok, ...cc.ok];
  redirect(`${KIND_PATHS[kind]}/${id}?msg=${enc(`Emailed to ${all.join(", ")} from ${box.email}${pdf ? ` with ${fileName} attached` : ""}.${marked ? " Marked as sent." : ""}`)}`);
}
