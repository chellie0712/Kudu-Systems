"use client";

// "Delete customer" on the customer page. A customer with quotations, job cards or invoices is
// deleted with all of them, so their name must be typed first.
import { useState } from "react";
import { deleteCustomer } from "@/app/actions/customers";

export function DeleteCustomerButton({ id, name, quotations, jobCards, invoices }: { id: string; name: string; quotations: number; jobCards: number; invoices: number }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const docs = quotations + jobCards + invoices;
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  return (
    <>
      <button type="button" className="btn-danger w-full" onClick={() => setOpen(true)}>Delete customer</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setOpen(false)}>
          <form action={deleteCustomer} role="dialog" aria-label="Delete customer" className="w-full max-w-md space-y-3 rounded-xl bg-white p-5 text-sm shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <input type="hidden" name="id" value={id} />
            <h3 className="text-lg font-semibold">Delete {name}?</h3>
            {docs > 0 ? (
              <>
                <p>
                  This also deletes, for good: <strong>{quotations} quotation{quotations === 1 ? "" : "s"}, {jobCards} job card{jobCards === 1 ? "" : "s"} and {invoices} invoice{invoices === 1 ? "" : "s"}</strong> with their payments, plus the customer&apos;s calendar entries, contacts, assets, queries, documents and portal logins.
                </p>
                <p className="text-charcoal-600">Invoices already sent to your accounting package stay there. Issued invoices are VAT records; download or print any you need to keep first. Archive keeps everything but hides the customer.</p>
                <label className="block">
                  <span className="label">Type the customer&apos;s name to confirm</span>
                  <input name="confirmName" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={name} className="input" autoFocus autoComplete="off" />
                </label>
              </>
            ) : (
              <p>Their contacts, assets, queries, documents and portal logins are deleted too. This cannot be undone.</p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn-outline" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn-danger" disabled={docs > 0 && norm(typed) !== norm(name)}>Delete for good</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
