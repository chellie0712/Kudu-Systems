import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { PROVIDER_LABELS, providerConfigured } from "@/lib/email/providers";
import { DOC_MERGE_FIELDS, KIND_LABELS, templatesFor } from "@/lib/email/docEmail";
import {
  deleteDocEmailTemplate,
  disconnectCompanyMailbox,
  saveCompanySmtp,
  saveDocEmailTemplate,
  sendCompanyMailboxTest,
  updateCompanyMailbox,
} from "@/app/actions/docEmail";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Field, Flash, PageHeader, SectionTitle } from "@/components/ui";
import type { DocEmailKind } from "@prisma/client";

export const metadata = { title: "Email to customers" };

const KINDS: DocEmailKind[] = ["QUOTE", "JOB_CARD", "INVOICE"];

export default async function DocEmailSettingsPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  await requirePermission("settings.manage");
  const { msg, err } = await searchParams;
  const db = await tenantDb();
  const [box, ...lists] = await Promise.all([db.companyMailbox.findUnique({ where: { id: 1 } }), ...KINDS.map((k) => templatesFor(db, k))]);
  const templates = Object.fromEntries(KINDS.map((k, i) => [k, lists[i]])) as Record<DocEmailKind, Awaited<ReturnType<typeof templatesFor>>>;
  const gmail = providerConfigured("GOOGLE");
  const ms = providerConfigured("MICROSOFT");
  const smtp = box?.provider === "SMTP" ? box : null;

  const templateFields = (kind: DocEmailKind, t?: { id: string; name: string; subject: string; body: string; isDefault: boolean }) => (
    <form action={saveDocEmailTemplate} className="space-y-3">
      <input type="hidden" name="kind" value={kind} />
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Template name">
          <input name="name" className="input" defaultValue={t?.name ?? ""} placeholder="e.g. Follow-up quotation" maxLength={100} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" name="isDefault" defaultChecked={t?.isDefault ?? false} /> Standard (used first) for {KIND_LABELS[kind].toLowerCase()}s
        </label>
      </div>
      <Field label="Subject">
        <input name="subject" className="input" defaultValue={t?.subject ?? ""} required maxLength={250} />
      </Field>
      <Field label="Message">
        <textarea name="body" className="input leading-relaxed" rows={12} defaultValue={t?.body ?? ""} required />
      </Field>
      <button className="btn-primary">{t ? "Save template" : "Add template"}</button>
    </form>
  );

  return (
    <div className="max-w-4xl">
      <PageHeader
        back={{ href: "/settings", label: "Settings" }}
        title="Email to customers"
        subtitle="The company address quotations, job cards and invoices are emailed from, and the standard email for each."
      />
      <Flash message={msg} />
      <Flash message={err} tone="error" />

      <div className="space-y-5">
        <div id="mailbox" className="card space-y-5 p-6">
          <SectionTitle>Company email address</SectionTitle>
          <p className="text-sm text-charcoal-600">
            Every quotation, job card and invoice emailed from Kudu goes out from this one address, whoever presses Send, so customers always see
            your company address and replies come back to it. Use whichever email platform your company has: Google Workspace or Gmail, Microsoft 365
            or Outlook, or any other provider (your website host, Afrihost, Xneelo, Zoho Mail…) through SMTP. This is separate from the personal mailboxes
            people connect on My profile for email campaigns.
          </p>

          {box ? (
            <>
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                Connected: <strong>{box.email}</strong> via {PROVIDER_LABELS[box.provider]}
                {box.provider === "SMTP" && <> ({box.smtpHost}:{box.smtpPort})</>}
                {box.connectedBy && <>, by {box.connectedBy}</>}.{box.lastUsedAt && <> Last used {fmtDateTime(box.lastUsedAt)}.</>}
              </div>
              {box.lastError && <p className="rounded-md bg-kudu-50 p-3 text-sm text-kudu-800">Last problem: {box.lastError}</p>}
              <form action={updateCompanyMailbox} className="grid gap-4 sm:grid-cols-3 sm:items-end">
                <Field label="Name customers see">
                  <input name="fromName" className="input" defaultValue={box.fromName} maxLength={100} placeholder="e.g. Kudu Pest Control" />
                </Field>
                <Field label="Replies go to (optional)">
                  <input name="replyTo" type="email" className="input" defaultValue={box.replyTo} placeholder={box.email} />
                </Field>
                <button className="btn-outline">Save</button>
              </form>
              <div className="flex flex-wrap gap-2">
                <form action={sendCompanyMailboxTest}><button className="btn-primary">Send me a test email</button></form>
                <form action={disconnectCompanyMailbox}>
                  <ConfirmButton message="Disconnect the company email address? Nobody can email quotations, job cards or invoices until one is connected again." className="btn-danger">
                    Disconnect
                  </ConfirmButton>
                </form>
              </div>
            </>
          ) : (
            <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">No company address connected yet. Choose your email platform:</p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-md border border-charcoal-200 p-4">
              <div className="font-semibold">Google Workspace / Gmail</div>
              <p className="mb-3 text-xs text-charcoal-500">Sign in as the company mailbox (e.g. accounts@yourcompany.co.za) and allow &quot;Send email on your behalf&quot;.</p>
              {gmail ? (
                <a href="/api/mailbox/google/connect?for=company" className={box?.provider === "GOOGLE" ? "btn-outline" : "btn-primary"}>
                  {box?.provider === "GOOGLE" ? "Reconnect Google" : "Connect Google"}
                </a>
              ) : (
                <p className="text-xs text-charcoal-500">Not set up on this server yet (the Kudu administrator adds a Google OAuth client). Use SMTP below with a Google app password meanwhile.</p>
              )}
            </div>
            <div className="rounded-md border border-charcoal-200 p-4">
              <div className="font-semibold">Microsoft 365 / Outlook</div>
              <p className="mb-3 text-xs text-charcoal-500">Sign in as the company mailbox and allow Kudu to send mail.</p>
              {ms ? (
                <a href="/api/mailbox/microsoft/connect?for=company" className={box?.provider === "MICROSOFT" ? "btn-outline" : "btn-primary"}>
                  {box?.provider === "MICROSOFT" ? "Reconnect Microsoft" : "Connect Microsoft"}
                </a>
              ) : (
                <p className="text-xs text-charcoal-500">Not set up on this server yet (the Kudu administrator registers a Microsoft app).</p>
              )}
            </div>
          </div>

          <details className="rounded-md border border-charcoal-200 p-4" open={!box && !gmail && !ms}>
            <summary className="cursor-pointer font-semibold">Any other provider (SMTP): website hosting mail, Afrihost, Xneelo, Zoho, Gmail app password…</summary>
            <form action={saveCompanySmtp} className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Company email address" className="sm:col-span-2">
                <input name="email" type="email" required className="input" defaultValue={smtp?.email} placeholder="accounts@yourcompany.co.za" />
              </Field>
              <Field label="Mail server (SMTP host)">
                <input name="smtpHost" required className="input" defaultValue={smtp?.smtpHost} placeholder="mail.yourcompany.co.za" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Port">
                  <input name="smtpPort" type="number" required className="input" defaultValue={smtp?.smtpPort ?? 465} />
                </Field>
                <Field label="Security">
                  <select name="smtpSecurity" className="input" defaultValue={smtp ? (smtp.smtpSecure ? "ssl" : "starttls") : "ssl"}>
                    <option value="ssl">SSL/TLS (465)</option>
                    <option value="starttls">STARTTLS (587)</option>
                  </select>
                </Field>
              </div>
              <Field label="Username (usually the email address)">
                <input name="smtpUser" className="input" defaultValue={smtp?.smtpUser} autoComplete="off" />
              </Field>
              <Field label={smtp ? "Password (leave blank to keep the saved one)" : "Password"}>
                <input name="smtpPassword" type="password" className="input" autoComplete="new-password" required={!smtp} />
              </Field>
              <div className="sm:col-span-2">
                <p className="mb-3 text-xs text-charcoal-500">
                  Your email host lists these under &quot;email client settings&quot; or &quot;outgoing server&quot;. Kudu tests the connection before saving and
                  stores the password encrypted. Mail sent through SMTP does not appear in the mailbox&apos;s Sent folder; Kudu keeps a record on each document instead.
                </p>
                <button className="btn-primary">{smtp ? "Update and test" : "Connect and test"}</button>
              </div>
            </form>
          </details>
        </div>

        <div id="templates" className="card space-y-4 p-6">
          <SectionTitle>Standard emails</SectionTitle>
          <p className="text-sm text-charcoal-600">
            When someone presses Email on a quotation, job card or invoice, the standard email for it is filled in with that customer&apos;s details. They
            can change the wording before sending. Add more templates (for example a reminder or a follow-up) and pick one when sending.
          </p>
          <details className="rounded-md border border-charcoal-200 p-3 text-sm">
            <summary className="cursor-pointer font-medium">Fields you can use</summary>
            <table className="mt-2 w-full text-[13px]">
              <tbody>
                {DOC_MERGE_FIELDS.map((f) => (
                  <tr key={f.tag} className="border-t border-charcoal-100">
                    <td className="py-1 pr-3 font-mono text-kudu-700">{f.tag}</td>
                    <td className="py-1 pr-3">{f.help}</td>
                    <td className="py-1 text-charcoal-500">{f.kinds ? f.kinds.map((k) => KIND_LABELS[k]).join(", ") : "All"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-charcoal-500">Formatting: blank line = new paragraph, **bold**, a line starting with - is a bullet.</p>
          </details>

          {KINDS.map((kind) => (
            <section key={kind} id={`tpl-${kind}`} className="rounded-md border border-charcoal-200 p-4">
              <h3 className="mb-3 font-semibold">{KIND_LABELS[kind]}s</h3>
              <div className="space-y-3">
                {templates[kind].map((t) => (
                  <details key={t.id} className="rounded-md border border-charcoal-100 p-3" open={templates[kind].length === 1}>
                    <summary className="cursor-pointer text-sm font-medium">
                      {t.name} {t.isDefault && <span className="ml-1 rounded-full bg-kudu-50 px-2 py-px text-[11px] text-kudu-700">Standard</span>}
                    </summary>
                    <div className="mt-3">{templateFields(kind, t)}</div>
                    {templates[kind].length > 1 && (
                      <form action={deleteDocEmailTemplate} className="mt-2 text-right">
                        <input type="hidden" name="id" value={t.id} />
                        <ConfirmButton message={`Delete the template “${t.name}”?`}>Delete template</ConfirmButton>
                      </form>
                    )}
                  </details>
                ))}
                <details className="rounded-md border border-dashed border-charcoal-200 p-3">
                  <summary className="cursor-pointer text-sm font-medium text-kudu-700">+ Add another {KIND_LABELS[kind].toLowerCase()} template</summary>
                  <div className="mt-3">{templateFields(kind)}</div>
                </details>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
