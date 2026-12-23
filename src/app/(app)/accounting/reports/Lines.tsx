import Link from "next/link";
import type { Row } from "@/lib/ledger/statements";

/** A titled block of account rows with a subtotal, for the statements. */
export function Block({ title, rows, total, m, negate, totalLabel }: { title: string; rows: Row[]; total: number; m: (c: number) => string; negate?: boolean; totalLabel?: string }) {
  return (
    <>
      <tr><td colSpan={2} className="pt-4 font-semibold text-charcoal-800">{title}</td></tr>
      {rows.map((r) => (
        <tr key={r.id || r.name}>
          <td className="pl-4">{r.id ? <Link href={`/accounting/accounts/${r.id}`} className="hover:text-kudu-600 hover:underline">{r.code} {r.name}</Link> : r.name}</td>
          <td className="text-right tabular-nums">{m(negate ? -r.amount : r.amount)}</td>
        </tr>
      ))}
      {rows.length === 0 && <tr><td className="pl-4 text-charcoal-400">None</td><td /></tr>}
      <tr className="font-semibold"><td className="pl-4">{totalLabel ?? `Total ${title.toLowerCase()}`}</td><td className="border-t text-right tabular-nums">{m(negate ? -total : total)}</td></tr>
    </>
  );
}
