import Link from "next/link";
import { notFound } from "next/navigation";
import { can } from "@/lib/permissions";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { KIND_LABELS, KIND_PATHS, kindFromSlug, loadDocForEmail, mergeDoc, requireDocEmailPermission, templatesFor } from "@/lib/email/docEmail";
import { DocEmailComposer } from "@/components/DocEmailComposer";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Email to customer" };

/** Write the email for a quotation, job card or invoice: template filled in, editable, then sent. */
export default async function EmailDocumentPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind: slug, id } = await params;
  const kind = kindFromSlug(slug);
  if (!kind) notFound();
  const user = await requireDocEmailPermission(kind);
  const db = await tenantDb();
  const settings = await getSettings();
  const doc = await loadDocForEmail(db, kind, id, settings, user.name || user.email);
  if (!doc) notFound();
  const [box, templates, contacts] = await Promise.all([
    db.companyMailbox.findUnique({ where: { id: 1 }, select: { email: true, fromName: true } }),
    templatesFor(db, kind),
    db.customerContact.findMany({
      where: { customerId: doc.customerId, archived: false, email: { not: "" } },
      orderBy: [{ isPrimary: "desc" }, { name: "asc" }],
      select: { name: true, email: true, role: true },
    }),
  ]);
  const label = KIND_LABELS[kind];
  const backHref = `${KIND_PATHS[kind]}/${id}`;
  const defaultTo = doc.contact?.email || doc.customer.email || contacts[0]?.email || "";

  return (
    <div className="max-w-3xl">
      <PageHeader
        back={{ href: backHref, label: `${label} ${doc.number}` }}
        title={`Email ${label.toLowerCase()} ${doc.number}`}
        subtitle={`To ${doc.customer.name}. The standard template is filled in for this ${label.toLowerCase()}; change anything before you send.`}
      />
      {!box ? (
        <div className="card space-y-3 p-5 text-sm">
          <p className="rounded-md bg-amber-50 p-3 text-amber-900">
            No company email address is connected yet. Quotations, job cards and invoices are sent from your company&apos;s own address (for example
            accounts@yourcompany.co.za), which an admin connects once in Settings.
          </p>
          {can(user, "settings.manage") ? (
            <Link href="/settings/email#mailbox" className="btn-primary">Connect the company email address</Link>
          ) : (
            <p className="text-charcoal-600">Ask an admin to connect it under Settings → Email to customers.</p>
          )}
        </div>
      ) : (
        <DocEmailComposer
          kind={kind}
          id={id}
          docLabel={`${label.toLowerCase()} ${doc.number}`}
          from={box.fromName ? `${box.fromName} <${box.email}>` : box.email}
          defaultTo={defaultTo}
          contacts={contacts.filter((c) => c.email.toLowerCase() !== defaultTo.toLowerCase())}
          templates={templates.map((t) => ({ id: t.id, name: t.name, subject: mergeDoc(t.subject, doc.values), body: mergeDoc(t.body, doc.values).replace(/\n{3,}/g, "\n\n") }))}
          showMarkSent={(kind === "QUOTE" || kind === "INVOICE") && doc.status === "DRAFT"}
          backHref={backHref}
        />
      )}
      {can(user, "settings.manage") && (
        <p className="mt-3 text-xs text-charcoal-500">
          Change the standard wording in <Link href={`/settings/email#tpl-${kind}`} className="text-kudu-600 hover:underline">Settings → Email to customers</Link>.
        </p>
      )}
    </div>
  );
}
