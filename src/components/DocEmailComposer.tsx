"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { sendDocumentEmail, type SendDocState } from "@/app/actions/docEmail";

type Template = { id: string; name: string; subject: string; body: string };
type Contact = { name: string; email: string; role: string };

export function DocEmailComposer({
  kind,
  id,
  docLabel,
  from,
  defaultTo,
  contacts,
  templates,
  showMarkSent,
  backHref,
}: {
  kind: string;
  id: string;
  docLabel: string;
  from: string;
  defaultTo: string;
  contacts: Contact[];
  templates: Template[];
  showMarkSent: boolean;
  backHref: string;
}) {
  const [state, action, pending] = useActionState<SendDocState, FormData>(sendDocumentEmail, {});
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [subject, setSubject] = useState(templates[0]?.subject ?? "");
  const [body, setBody] = useState(templates[0]?.body ?? "");
  const [to, setTo] = useState(defaultTo);
  const [edited, setEdited] = useState(false);

  const pick = (tid: string) => {
    const t = templates.find((x) => x.id === tid);
    if (!t) return;
    if (edited && !window.confirm("Switching template replaces the subject and message you changed. Continue?")) return;
    setTemplateId(tid);
    setSubject(t.subject);
    setBody(t.body);
    setEdited(false);
  };
  const addTo = (email: string) => {
    const list = to.split(/[,;\s]+/).filter(Boolean);
    if (list.some((e) => e.toLowerCase() === email.toLowerCase())) return;
    setTo([...list, email].join(", "));
  };

  return (
    <form action={action} className="card space-y-4 p-5">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />

      <div className="grid gap-1 text-sm sm:grid-cols-[110px_1fr] sm:items-center">
        <span className="text-charcoal-500">From</span>
        <span className="font-medium text-charcoal-900">{from}</span>
      </div>

      <label className="grid gap-1 sm:grid-cols-[110px_1fr] sm:items-start">
        <span className="pt-2 text-sm text-charcoal-500">To</span>
        <span>
          <input name="to" className="input" value={to} onChange={(e) => setTo(e.target.value)} placeholder="client@example.co.za" required />
          {contacts.length > 0 && (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {contacts.map((c) => (
                <button
                  type="button"
                  key={c.email}
                  onClick={() => addTo(c.email)}
                  className="rounded-full border border-charcoal-200 px-2 py-0.5 text-xs text-charcoal-600 hover:border-kudu-300 hover:text-kudu-700"
                  title={`Add ${c.email}`}
                >
                  + {c.name || c.email}{c.role ? ` (${c.role})` : ""}
                </button>
              ))}
            </span>
          )}
        </span>
      </label>

      <label className="grid gap-1 sm:grid-cols-[110px_1fr] sm:items-center">
        <span className="text-sm text-charcoal-500">Cc</span>
        <input name="cc" className="input" placeholder="Optional, separate addresses with commas" />
      </label>

      {templates.length > 1 && (
        <label className="grid gap-1 sm:grid-cols-[110px_1fr] sm:items-center">
          <span className="text-sm text-charcoal-500">Template</span>
          <select className="input" value={templateId} onChange={(e) => pick(e.target.value)}>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </label>
      )}

      <label className="grid gap-1 sm:grid-cols-[110px_1fr] sm:items-center">
        <span className="text-sm text-charcoal-500">Subject</span>
        <input name="subject" className="input" value={subject} onChange={(e) => { setSubject(e.target.value); setEdited(true); }} required maxLength={250} />
      </label>

      <label className="block">
        <span className="label">Message</span>
        <textarea
          name="body"
          className="input font-[inherit] leading-relaxed"
          rows={16}
          value={body}
          onChange={(e) => { setBody(e.target.value); setEdited(true); }}
          required
        />
        <span className="mt-1 block text-xs text-charcoal-500">
          Filled in from the template. Change anything before sending; the template itself stays as it is. Blank line = new paragraph, **bold**, - bullet.
        </span>
      </label>

      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="attachPdf" defaultChecked /> Attach {docLabel} as PDF
        </label>
        {showMarkSent && (
          <label className="flex items-center gap-2">
            <input type="checkbox" name="markSent" defaultChecked /> Mark as sent
          </label>
        )}
      </div>

      {state.error && <p className="rounded-md bg-kudu-50 p-3 text-sm text-kudu-800">{state.error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Sending… (making the PDF can take a few seconds)" : "Send email"}</button>
        <Link href={backHref} className="btn-outline">Cancel</Link>
      </div>
    </form>
  );
}
