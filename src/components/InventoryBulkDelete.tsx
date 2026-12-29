"use client";

// Tick boxes on the Inventory list, with "Delete selected". The boxes sit in the table rows and
// belong to the form by its id.
import { useEffect, useState } from "react";

export const INVENTORY_BULK_FORM_ID = "inventory-bulk-delete";
const boxes = (checked = false) =>
  document.querySelectorAll<HTMLInputElement>(`input[form=${INVENTORY_BULK_FORM_ID}][name=ids]${checked ? ":checked" : ""}`);

export function InventoryBulkDeleteBar({ total }: { total: number }) {
  const [count, setCount] = useState(0);
  const [typed, setTyped] = useState("");
  useEffect(() => {
    const f = () => setCount(boxes(true).length);
    document.addEventListener("change", f);
    f();
    return () => document.removeEventListener("change", f);
  }, []);
  if (!count) return null;
  const ok = typed.trim().toUpperCase() === "DELETE";
  return (
    <div className="mb-2 flex flex-wrap items-center gap-3 rounded-lg border border-kudu-200 bg-kudu-50 px-3 py-2 text-sm" role="region" aria-label="Selected items">
      <span className="font-medium">{count} of {total} selected</span>
      <input form={INVENTORY_BULK_FORM_ID} name="confirmText" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Type DELETE" aria-label="Type DELETE to confirm" className="input w-36 py-1" />
      <button
        form={INVENTORY_BULK_FORM_ID}
        className="btn-danger py-1"
        disabled={!ok}
        onClick={(e) => {
          if (
            !confirm(
              `Delete ${count} item${count === 1 ? "" : "s"} and their stock history? Lines on quotations, job cards and invoices keep their description and price but are no longer linked to the item. Items already billed on an invoice are made inactive instead. This cannot be undone.`,
            )
          )
            e.preventDefault();
        }}
      >
        Delete selected
      </button>
      <button
        type="button"
        className="text-charcoal-600 hover:underline"
        onClick={() => {
          boxes().forEach((i) => (i.checked = false));
          setCount(0);
          setTyped("");
        }}
      >
        Clear
      </button>
    </div>
  );
}

export function InventorySelectAll() {
  return (
    <input
      type="checkbox"
      aria-label="Select all items shown"
      className="h-4 w-4 accent-kudu-600"
      onChange={(e) => {
        boxes().forEach((i) => (i.checked = e.target.checked));
        document.dispatchEvent(new Event("change"));
      }}
    />
  );
}
