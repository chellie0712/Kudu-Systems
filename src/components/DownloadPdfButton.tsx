"use client";

// "Download PDF": saves the document straight to the Downloads folder, named after its number
// (e.g. QUO-0001.pdf). Hidden inside the mobile app, where Print offers Save as PDF.
import { useState } from "react";

export function DownloadPdfButton({ path, name }: { path: string; name: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const file = name.replace(/[^A-Za-z0-9 ._-]/g, "").trim() || "document";
  return (
    <span className="web-only inline-flex flex-col items-end">
      <button
        type="button"
        className="btn-outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const res = await fetch(`/api/pdf?${new URLSearchParams({ path, name: file })}`);
            if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Download failed (${res.status}).`);
            const url = URL.createObjectURL(await res.blob());
            const a = document.createElement("a");
            a.href = url;
            a.download = `${file}.pdf`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10_000);
          } catch (e) {
            setError(e instanceof Error ? e.message : "Download failed.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Preparing PDF…" : "Download PDF"}
      </button>
      {error && <span role="alert" className="mt-1 max-w-64 text-right text-xs text-red-700">{error}</span>}
    </span>
  );
}
