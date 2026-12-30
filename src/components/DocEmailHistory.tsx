import Link from "next/link";
import type { DocEmailKind, PrismaClient } from "@prisma/client";
import { fmtDateTime } from "@/lib/format";
import { KIND_SLUGS } from "@/lib/email/docEmail";

/** "Email" button for a document's header. */
export function EmailDocButton({ kind, id }: { kind: DocEmailKind; id: string }) {
  return (
    <Link href={`/email/${KIND_SLUGS[kind]}/${id}`} className="btn-outline">
      Email
    </Link>
  );
}

/** The emails this document was sent in, newest first. */
export async function DocEmailHistory({ db, kind, docId, className = "" }: { db: PrismaClient; kind: DocEmailKind; docId: string; className?: string }) {
  const sent = await db.docEmail.findMany({ where: { kind, docId }, orderBy: { sentAt: "desc" }, take: 20 });
  if (!sent.length) return null;
  return (
    <div className={`no-print card p-4 ${className}`}>
      <h2 className="mb-2 text-sm font-semibold text-charcoal-900">Emailed to the customer</h2>
      <ul className="divide-y divide-charcoal-100 text-sm">
        {sent.map((e) => (
          <li key={e.id} className="py-2">
            <details>
              <summary className="cursor-pointer">
                <span className="text-charcoal-500">{fmtDateTime(e.sentAt)}</span> · to <b>{e.to}</b>
                {e.cc && <> · cc {e.cc}</>} · by {e.sentByName}
                {e.attachedPdf ? " · PDF attached" : " · no PDF"}
              </summary>
              <div className="mt-2 rounded-md bg-charcoal-50 p-3 text-[13px]">
                <div className="mb-1 font-medium">{e.subject}</div>
                <div className="whitespace-pre-line text-charcoal-700">{e.body}</div>
                <div className="mt-2 text-xs text-charcoal-500">From {e.fromEmail}</div>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
