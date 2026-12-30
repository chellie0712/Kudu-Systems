// Emailing quotations, job cards and invoices to customers, from the company's own address
// (Settings → Email to customers), with standard templates that are filled in per document and
// can be changed before sending.
import type { CompanyMailbox, DocEmailKind, PrismaClient, Settings } from "@prisma/client";
import { encryptSecret } from "@/lib/secret";
import { fmtDate, money } from "@/lib/format";
import { requirePermission, type AppUser } from "@/auth";
import { bodyHtml, bodyText, firstName } from "./render";
import type { SendAccount } from "./providers";

export const KIND_LABELS: Record<DocEmailKind, string> = { QUOTE: "Quotation", JOB_CARD: "Job card", INVOICE: "Invoice" };
export const KIND_SLUGS: Record<DocEmailKind, string> = { QUOTE: "quote", JOB_CARD: "job-card", INVOICE: "invoice" };
export const KIND_PATHS: Record<DocEmailKind, string> = { QUOTE: "/quotations", JOB_CARD: "/job-cards", INVOICE: "/invoices" };

/** Who may email each kind: whoever may edit it (job cards: office staff, not technicians). */
const PERMISSION = { QUOTE: "quotations.edit", INVOICE: "invoices.edit", JOB_CARD: "jobcards.viewAll" } as const;

export function requireDocEmailPermission(kind: DocEmailKind): Promise<AppUser> {
  return requirePermission(PERMISSION[kind]);
}

export function kindFromSlug(slug: string): DocEmailKind | null {
  return (Object.entries(KIND_SLUGS).find(([, s]) => s === slug)?.[0] as DocEmailKind | undefined) ?? null;
}

export const DOC_MERGE_FIELDS: { tag: string; help: string; kinds?: DocEmailKind[] }[] = [
  { tag: "{{first_name}}", help: "Contact's first name (\"there\" if unknown)" },
  { tag: "{{contact_name}}", help: "Contact's full name" },
  { tag: "{{customer_name}}", help: "Customer name" },
  { tag: "{{doc_number}}", help: "Document number, e.g. QT-0012" },
  { tag: "{{issue_date}}", help: "Date of the quotation or invoice", kinds: ["QUOTE", "INVOICE"] },
  { tag: "{{total}}", help: "Total incl. VAT", kinds: ["QUOTE", "INVOICE"] },
  { tag: "{{title}}", help: "Quotation title", kinds: ["QUOTE"] },
  { tag: "{{valid_until}}", help: "Date the quotation is valid until", kinds: ["QUOTE"] },
  { tag: "{{due_date}}", help: "Invoice due date", kinds: ["INVOICE"] },
  { tag: "{{balance_due}}", help: "Amount still owed on the invoice", kinds: ["INVOICE"] },
  { tag: "{{reference}}", help: "Customer's order number / reference", kinds: ["INVOICE"] },
  { tag: "{{bank_details}}", help: "Your bank details (from Settings), several lines", kinds: ["INVOICE", "QUOTE"] },
  { tag: "{{job_date}}", help: "Date of the job", kinds: ["JOB_CARD"] },
  { tag: "{{job_type}}", help: "Type of job", kinds: ["JOB_CARD"] },
  { tag: "{{technician}}", help: "Technician's name", kinds: ["JOB_CARD"] },
  { tag: "{{site_address}}", help: "Site address" },
  { tag: "{{company_name}}", help: "Your company name" },
  { tag: "{{company_phone}}", help: "Your phone number" },
  { tag: "{{company_email}}", help: "Your email address (from Settings)" },
  { tag: "{{sender_name}}", help: "Name of the person sending the email" },
];

const SIGN_OFF = "Kind regards\n{{sender_name}}\n{{company_name}}\n{{company_phone}}";

export const DEFAULT_TEMPLATES: Record<DocEmailKind, { name: string; subject: string; body: string }> = {
  QUOTE: {
    name: "Standard quotation email",
    subject: "Quotation {{doc_number}} from {{company_name}}",
    body:
      "Dear {{first_name}},\n\nThank you for your enquiry. Please find attached our quotation {{doc_number}} for {{total}} (incl. VAT).\n\n" +
      "The quotation is valid until {{valid_until}}. To accept it, simply reply to this email or call us on {{company_phone}}.\n\n" +
      SIGN_OFF,
  },
  JOB_CARD: {
    name: "Standard job card email",
    subject: "Job card {{doc_number}} from {{company_name}}",
    body:
      "Dear {{first_name}},\n\nPlease find attached job card and service warranty {{doc_number}} for the work done at {{site_address}} on {{job_date}}.\n\n" +
      "Please keep it for your records. If you notice any activity during the warranty period, let us know and we will arrange a follow-up.\n\n" +
      SIGN_OFF,
  },
  INVOICE: {
    name: "Standard invoice email",
    subject: "Invoice {{doc_number}} from {{company_name}}",
    body:
      "Dear {{first_name}},\n\nPlease find attached invoice {{doc_number}} for {{total}}, due on {{due_date}}.\n\n" +
      "Please use {{doc_number}} as your payment reference.\n\n{{bank_details}}\n\n" +
      "Thank you for your business.\n\n" +
      SIGN_OFF,
  },
};

/** The kind's templates, default first. The standard one is created the first time it's needed. */
export async function templatesFor(db: PrismaClient, kind: DocEmailKind) {
  let list = await db.docEmailTemplate.findMany({ where: { kind }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });
  if (!list.length) {
    await db.docEmailTemplate.create({ data: { kind, ...DEFAULT_TEMPLATES[kind], isDefault: true } });
    list = await db.docEmailTemplate.findMany({ where: { kind }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });
  }
  return list;
}

export type MergeValues = Record<string, string>;

/** Replaces {{field}} with its value; unknown fields are left as typed so they stand out. */
export function mergeDoc(text: string, values: MergeValues): string {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, key: string) => (key.toLowerCase() in values ? values[key.toLowerCase()] : m));
}

function bankLines(s: Settings): string {
  if (!s.bankName && !s.bankAccountNumber) return "";
  return [
    "Our banking details:",
    s.bankAccountName && `Account name: ${s.bankAccountName}`,
    s.bankName && `Bank: ${s.bankName}`,
    s.bankAccountNumber && `Account number: ${s.bankAccountNumber}`,
    s.bankBranchCode && `Branch code: ${s.bankBranchCode}`,
  ]
    .filter(Boolean)
    .join("\n");
}

type DocCustomer = { name: string; type: string; contactPerson: string; email: string; siteAddress: string; billingAddress: string };
type DocContact = { name: string; email: string } | null;

export type DocForEmail = {
  kind: DocEmailKind;
  id: string;
  number: string;
  status: string;
  customerId: string;
  customer: DocCustomer;
  contact: DocContact;
  values: MergeValues;
};

function common(s: Settings, customer: DocCustomer, contact: DocContact, number: string, siteAddress: string, senderName: string): MergeValues {
  const contactName = contact?.name || customer.contactPerson;
  return {
    first_name: firstName({ contactPerson: contactName, customerName: customer.name, customerType: customer.type }),
    contact_name: contactName || customer.name,
    customer_name: customer.name,
    doc_number: number,
    site_address: (siteAddress || customer.siteAddress || customer.billingAddress).replace(/\s*\n\s*/g, ", "),
    company_name: s.companyName,
    company_phone: s.phone,
    company_email: s.email,
    sender_name: senderName,
    bank_details: bankLines(s),
  };
}

/** Loads a document with what its email needs. null when it doesn't exist. */
export async function loadDocForEmail(db: PrismaClient, kind: DocEmailKind, id: string, s: Settings, senderName: string): Promise<DocForEmail | null> {
  const sym = s.currencySymbol;
  if (kind === "QUOTE") {
    const q = await db.quotation.findUnique({ where: { id }, include: { customer: true, contact: true } });
    if (!q) return null;
    return {
      kind, id, number: q.number, status: q.status, customerId: q.customerId, customer: q.customer, contact: q.contact,
      values: {
        ...common(s, q.customer, q.contact, q.number, q.siteAddress, senderName),
        issue_date: fmtDate(q.issueDate),
        total: money(q.total, sym),
        title: q.title,
        valid_until: fmtDate(q.validUntil),
      },
    };
  }
  if (kind === "INVOICE") {
    const inv = await db.invoice.findUnique({ where: { id }, include: { customer: true, contact: true } });
    if (!inv) return null;
    return {
      kind, id, number: inv.number, status: inv.status, customerId: inv.customerId, customer: inv.customer, contact: inv.contact,
      values: {
        ...common(s, inv.customer, inv.contact, inv.number, "", senderName),
        issue_date: fmtDate(inv.issueDate),
        total: money(inv.total, sym),
        due_date: fmtDate(inv.dueDate),
        balance_due: money(Math.max(0, inv.total - inv.amountPaid), sym),
        reference: inv.reference,
      },
    };
  }
  const j = await db.jobCard.findUnique({ where: { id }, include: { customer: true, contact: true } });
  if (!j) return null;
  return {
    kind, id, number: j.number, status: j.status, customerId: j.customerId, customer: j.customer, contact: j.contact,
    values: {
      ...common(s, j.customer, j.contact, j.number, j.siteAddress, senderName),
      job_date: fmtDate(j.jobDate ?? j.scheduledStart),
      job_type: j.jobType,
      technician: j.technician,
    },
  };
}

// ---------- The message ----------

const CRIMSON = "#9b1530";
const CHARCOAL = "#1f2530";
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** HTML and plain text of a document email. The body is the (already filled-in) text the user approved. */
export function renderDocEmail(body: string, s: Pick<Settings, "companyName" | "address" | "phone" | "email" | "website">, logoUrl: string | null, attachmentName: string | null) {
  const contactBits = [s.phone, s.email, s.website].filter(Boolean);
  const header = logoUrl
    ? `<img src="${esc(logoUrl)}" alt="${esc(s.companyName)}" height="56" style="display:block;height:56px;width:auto;max-width:260px;border:0">`
    : `<span style="font-size:20px;font-weight:800;color:${CHARCOAL}">${esc(s.companyName)}</span>`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:8px;overflow:hidden">
<tr><td style="padding:20px 28px;border-bottom:3px solid ${CRIMSON}">${header}</td></tr>
<tr><td style="padding:28px 28px 12px">
${bodyHtml(body)}
${attachmentName ? `<p style="margin:0 0 16px;font-size:13px;color:#5d6676">Attached: ${esc(attachmentName)}</p>` : ""}
</td></tr>
<tr><td style="background:${CHARCOAL};padding:18px 28px;font-size:12px;line-height:1.6;color:#cdd1d8">
<strong style="color:#ffffff">${esc(s.companyName)}</strong>${s.address ? `<br>${esc(s.address).replace(/\n/g, ", ")}` : ""}${contactBits.length ? `<br>${contactBits.map(esc).join(" &middot; ")}` : ""}
</td></tr>
</table>
</td></tr></table>
</body></html>`;
  const text = [bodyText(body), attachmentName ? `\nAttached: ${attachmentName}` : "", "--", s.companyName, s.address.replace(/\n/g, ", "), contactBits.join(" | ")]
    .filter((l) => l !== "")
    .join("\n");
  return { html, text };
}

// ---------- The company mailbox ----------

/** The company mailbox in the shape sending needs. The id keys the access-token cache, so it names the company. */
export function companySendAccount(m: CompanyMailbox, companyId: string): SendAccount {
  return { id: `company-mailbox:${companyId}`, provider: m.provider, email: m.email, secret: m.secret, smtpHost: m.smtpHost, smtpPort: m.smtpPort, smtpSecure: m.smtpSecure, smtpUser: m.smtpUser };
}

export function rotateCompanySecret(db: PrismaClient) {
  return async (refreshToken: string) => {
    await db.companyMailbox.update({ where: { id: 1 }, data: { secret: encryptSecret(refreshToken) } });
  };
}

const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** Splits "a@x.co.za, b@y.com; c@z.com" into checked addresses. */
export function parseAddresses(raw: string): { ok: string[]; bad: string[] } {
  const parts = raw.split(/[,;\s]+/).map((p) => p.trim().replace(/^<|>$/g, "")).filter(Boolean);
  const ok: string[] = [];
  const bad: string[] = [];
  for (const p of parts) {
    if (EMAIL_RE.test(p)) {
      if (!ok.some((o) => o.toLowerCase() === p.toLowerCase())) ok.push(p);
    } else bad.push(p);
  }
  return { ok, bad };
}
