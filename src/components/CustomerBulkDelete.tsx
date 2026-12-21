"use client";

// Tick boxes on the Customers list, with "Delete selected". The boxes sit in the table rows and
// belong to the form by its id.
import { useEffect, useState } from "react";

export const BULK_FORM_ID = "customer-bulk-delete";

export function BulkDeleteBar({ total }: { total: number }) {
  const [count, setCount] = useState(0);
  const [withDocs, setWithDocs] = useState(false);
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const f = () => setCount(document.querySelectorAll<HTMLInputElement>(`input[form=${BULK_FORM_ID}][name=ids]:checked`).length);
    document.addEventListener("change", f);
    f();
    return () => document.removeEventListener("change", f);
  }, []);
  if (!count) return <p className="mb-2 text-xs text-charcoal-500">Tick customers to delete several at once.</p>;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-3 rounded-lg border border-kudu-200 bg-kudu-50 px-3 py-2 text-sm" role="region" aria-label="Selected customers">
      <span className="font-medium">{count} of {total} selected</span>
      <label className="flex items-center gap-2">
        <input type="checkbox" form={BULK_FORM_ID} name="withDocuments" checked={withDocs} onChange={(e) => setWithDocs(e.target.checked)} className="h-4 w-4 accent-kudu-600" />
        Also delete their quotations, job cards and invoices
      </label>
      {withDocs && (
        <input form={BULK_FORM_ID} name="confirmText" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type DELETE" aria-label="Type DELETE to confirm" className="input w-36 py-1" />
      )}
      <button
        form={BULK_FORM_ID}
        className="btn-danger py-1"
        disabled={withDocs && typed.trim().toUpperCase() !== "DELETE"}
        onClick={(e) => {
          const what = withDocs
            ? "Their quotations, job cards, invoices, payments, calendar entries, contacts, assets, queries and portal logins are deleted too. Invoices already sent to your accounting package stay there."
            : "Their contacts, assets, queries and portal logins are deleted too. Customers with quotations, job cards or invoices are skipped.";
          if (!confirm(`Delete ${count} customer${count === 1 ? "" : "s"}? ${what} This cannot be undone.`)) e.preventDefault();
        }}
      >
        Delete selected
      </button>
      <button
        type="button"
        className="text-charcoal-600 hover:underline"
        onClick={() => {
          document.querySelectorAll<HTMLInputElement>(`input[form=${BULK_FORM_ID}]`).forEach((i) => (i.checked = false));
          setCount(0);
          setWithDocs(false);
          setTyped("");
        }}
      >
        Clear
      </button>
    </div>
  );
}

export function SelectAll() {
  return (
    <input
      type="checkbox"
      aria-label="Select all customers"
      className="h-4 w-4 accent-kudu-600"
      onChange={(e) => {
        document.querySelectorAll<HTMLInputElement>(`input[form=${BULK_FORM_ID}][name=ids]`).forEach((i) => (i.checked = e.target.checked));
        document.dispatchEvent(new Event("change"));
      }}
    />
  );
}
