"use client";

import { useState } from "react";
import type { CustomerWithContacts } from "@/lib/contacts";
import { quickAddCustomer, type QuickCustomerInput } from "@/app/actions/customers";
import { Field } from "./ui";

const label = (c: CustomerWithContacts["contacts"][number]) =>
  [c.name || c.email || c.phone || c.mobile || "Unnamed contact", c.role].filter(Boolean).join(" – ") + (c.isPrimary ? " (primary)" : "");

const primaryOf = (cu?: CustomerWithContacts) => cu?.contacts.find((c) => c.isPrimary)?.id ?? cu?.contacts[0]?.id ?? "";

/**
 * Customer and contact selects for quotations, job cards and invoices. Choosing a customer
 * picks its primary contact; the contact can then be changed to anyone at that customer.
 * With `jobCard`, it also shows the job card's site contact and number, filled from the contact.
 */
export function CustomerContactPicker({
  customers,
  customerId: initialCustomer = "",
  contactId: initialContact,
  disabled = false,
  customerLabel = "Customer *",
  customerClassName = "",
  contactClassName = "",
  jobCard,
  canAddCustomer = false,
}: {
  customers: CustomerWithContacts[];
  /** Show "+ New customer", which adds a customer without leaving the form. */
  canAddCustomer?: boolean;
  customerId?: string;
  /** The document's contact; when not given, the customer's primary contact. */
  contactId?: string | null;
  disabled?: boolean;
  customerLabel?: string;
  customerClassName?: string;
  contactClassName?: string;
  jobCard?: { siteContact: string; contactNumber: string };
}) {
  const [added, setAdded] = useState<CustomerWithContacts[]>([]);
  const all = added.length ? [...customers, ...added].sort((a, b) => a.name.localeCompare(b.name)) : customers;
  const [customerId, setCustomerId] = useState(initialCustomer);
  const [adding, setAdding] = useState(false);
  const customer = all.find((c) => c.id === customerId);
  const [contactId, setContactId] = useState(initialContact ?? primaryOf(customer));
  const [siteContact, setSiteContact] = useState(jobCard?.siteContact ?? "");
  const [contactNumber, setContactNumber] = useState(jobCard?.contactNumber ?? "");

  function fillFrom(cu: CustomerWithContacts | undefined, id: string) {
    if (!jobCard) return;
    const c = cu?.contacts.find((x) => x.id === id);
    setSiteContact(c ? c.name || (cu?.type === "INDIVIDUAL" ? cu.name : "") : cu?.type === "INDIVIDUAL" ? cu.name : "");
    setContactNumber(c ? c.phone || c.mobile : "");
  }

  const contacts = customer?.contacts ?? [];
  return (
    <>
      <Field label={customerLabel} className={customerClassName}>
        <select
          name="customerId"
          required
          className="input"
          value={customerId}
          disabled={disabled}
          onChange={(e) => {
            const cu = all.find((c) => c.id === e.target.value);
            const next = primaryOf(cu);
            setCustomerId(e.target.value);
            setContactId(next);
            fillFrom(cu, next);
          }}
        >
          <option value="" disabled>Choose a customer…</option>
          {all.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {canAddCustomer && !disabled && (
          <button type="button" className="mt-1 text-xs font-medium text-kudu-700 hover:underline" onClick={() => setAdding(true)}>
            + New customer
          </button>
        )}
      </Field>
      {adding && (
        <NewCustomerDialog
          onClose={() => setAdding(false)}
          canUse={(id) => all.some((c) => c.id === id)}
          onUse={(id) => {
            const cu = all.find((c) => c.id === id);
            const next = primaryOf(cu);
            setCustomerId(id);
            setContactId(next);
            fillFrom(cu, next);
            setAdding(false);
          }}
          onAdded={(cu) => {
            setAdded((a) => [...a, cu]);
            const next = primaryOf(cu);
            setCustomerId(cu.id);
            setContactId(next);
            fillFrom(cu, next);
            setAdding(false);
          }}
        />
      )}
      <Field label="Contact" className={contactClassName}>
        <select
          name="contactId"
          className="input"
          value={contactId}
          disabled={disabled || !contacts.length}
          onChange={(e) => {
            setContactId(e.target.value);
            fillFrom(customer, e.target.value);
          }}
        >
          {!contacts.length && <option value="">{customer ? "No contacts on file" : "Choose a customer first"}</option>}
          {contacts.map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}
        </select>
      </Field>
      {jobCard && (
        <>
          <Field label="Contact number">
            <input name="contactNumber" type="tel" className="input" value={contactNumber} onChange={(e) => setContactNumber(e.target.value)} placeholder="e.g. 082 123 4567" disabled={disabled} />
          </Field>
          <Field label="Site contact person">
            <input name="siteContact" className="input" value={siteContact} onChange={(e) => setSiteContact(e.target.value)} disabled={disabled} />
          </Field>
        </>
      )}
    </>
  );
}

const EMPTY: QuickCustomerInput = { type: "BUSINESS", name: "", contactPerson: "", email: "", phone: "", altPhone: "", siteAddress: "", billingAddress: "", vatNumber: "" };

/**
 * A small window for adding a customer from inside a quotation, job card or invoice form. Its
 * inputs have no name, so they are never sent with the form around it, and Enter saves the
 * customer rather than the document.
 */
function NewCustomerDialog({
  onClose,
  onAdded,
  canUse,
  onUse,
}: {
  onClose: () => void;
  onAdded: (c: CustomerWithContacts) => void;
  /** Whether an existing customer is in this form's list, so it can be chosen instead. */
  canUse: (id: string) => boolean;
  onUse: (id: string) => void;
}) {
  const [v, setV] = useState<QuickCustomerInput>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState<{ id: string; name: string } | null>(null);
  const set = (k: keyof QuickCustomerInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setV((x) => ({ ...x, [k]: e.target.value }));
    setDuplicate(null);
  };
  const individual = v.type === "INDIVIDUAL";

  async function save(force = false) {
    setBusy(true);
    setError("");
    try {
      const r = await quickAddCustomer({ ...v, force });
      if (r.customer) onAdded(r.customer);
      else if (r.duplicate) setDuplicate(r.duplicate);
      else setError(r.error ?? "The customer could not be added.");
    } catch {
      setError("The customer could not be added. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    if (e.key === "Enter" && !(e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault(); // don't submit the quotation / job card / invoice form
      if (!busy) save();
    }
  };
  const input = (k: keyof QuickCustomerInput, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="label">{label}</span>
      <input className="input" value={String(v[k] ?? "")} onChange={set(k)} {...props} />
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-charcoal-900/40 p-4 sm:items-center" onKeyDown={keys}>
      <div role="dialog" aria-modal="true" aria-labelledby="new-customer-title" className="w-full max-w-lg rounded-lg bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="new-customer-title" className="text-lg font-semibold text-charcoal-800">New customer</h2>
          <button type="button" className="text-charcoal-400 hover:text-charcoal-700" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="label">Type</span>
            <select className="input" value={v.type} onChange={set("type")}>
              <option value="BUSINESS">Business</option>
              <option value="INDIVIDUAL">Individual (home owner, tenant)</option>
            </select>
          </label>
          <div className="sm:col-span-2">{input("name", individual ? "Full name *" : "Company name *", { autoFocus: true, maxLength: 200 })}</div>
          {!individual && input("contactPerson", "Contact person", { maxLength: 200 })}
          {input("email", "Email", { type: "email", maxLength: 200 })}
          {input("phone", "Phone", { type: "tel", maxLength: 50 })}
          {input("altPhone", "Mobile", { type: "tel", maxLength: 50 })}
          {!individual && input("vatNumber", "VAT number", { maxLength: 50 })}
          <label className="block sm:col-span-2">
            <span className="label">Site address</span>
            <textarea className="input" rows={2} value={v.siteAddress} onChange={set("siteAddress")} maxLength={1000} />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Billing address</span>
            <textarea className="input" rows={2} value={v.billingAddress} onChange={set("billingAddress")} maxLength={1000} placeholder="Leave blank if it is the same as the site address" />
          </label>
        </div>
        <p className="mt-3 text-xs text-charcoal-500">You can add more contacts, notes and the rest of the details on the customer&apos;s page later.</p>
        {duplicate && (
          <div className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900" role="alert">
            <strong>{duplicate.name}</strong> is already in Kudu with this name or email. {canUse(duplicate.id) ? "Use that customer, or add this one anyway." : "It is archived or in another branch; add this one anyway, or cancel and check the customer list."}
          </div>
        )}
        {error && <p className="mt-3 rounded-md bg-kudu-50 p-3 text-sm text-kudu-700" role="alert">{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          {duplicate && canUse(duplicate.id) && (
            <button type="button" className="btn-outline" onClick={() => onUse(duplicate.id)} disabled={busy}>Use {duplicate.name}</button>
          )}
          {duplicate ? (
            <button type="button" className="btn-primary" onClick={() => save(true)} disabled={busy}>{busy ? "Adding…" : "Add anyway"}</button>
          ) : (
            <button type="button" className="btn-primary" onClick={() => save()} disabled={busy || !(v.name.trim() || v.contactPerson.trim())}>{busy ? "Adding…" : "Add customer"}</button>
          )}
        </div>
      </div>
    </div>
  );
}
