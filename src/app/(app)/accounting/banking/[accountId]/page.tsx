import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { fmtDate, money } from "@/lib/format";
import { candidatesFor, ruleFor } from "@/lib/bank/match";
import { openBills } from "@/lib/ledger/suppliers";
import { ignoreLine, matchToLedger, payFromLine, postLineToAccount, receiveFromLine, unmatchLine } from "@/app/actions/banking";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Empty, Flash, PageHeader } from "@/components/ui";

export const metadata = { title: "Bank statement" };

const PAGE = 100;

export default async function BankAccountPage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ view?: string; q?: string; page?: string; msg?: string; err?: string }> }) {
  const user = await requirePermission("ledger.view");
  const db = await tenantDb();
  const [{ accountId }, sp, settings] = await Promise.all([params, searchParams, getSettings()]);
  const account = await db.ledgerAccount.findFirst({ where: { id: accountId, isBank: true } });
  if (!account) notFound();
  const m = (c: number) => money(c, settings.currencySymbol);
  const manage = can(user, "banking.manage");
  const view = sp.view === "all" ? "all" : sp.view === "done" ? "done" : "todo";
  const page = Math.max(1, Number(sp.page) || 1);
  const where = {
    accountId,
    ...(view === "todo" ? { status: "NEW" } : view === "done" ? { status: { in: ["MATCHED", "IGNORED"] } } : {}),
    ...(sp.q ? { OR: [{ description: { contains: sp.q, mode: "insensitive" as const } }, { reference: { contains: sp.q, mode: "insensitive" as const } }] } : {}),
  };
  const [count, lines, todoCount] = await Promise.all([
    db.bankStatementLine.count({ where }),
    db.bankStatementLine.findMany({
      where,
      orderBy: [{ date: view === "todo" ? "asc" : "desc" }, { createdAt: "asc" }],
      skip: (page - 1) * PAGE,
      take: PAGE,
      include: { matchedLine: { include: { entry: { select: { id: true, number: true, memo: true, source: true } } } } },
    }),
    db.bankStatementLine.count({ where: { accountId, status: "NEW" } }),
  ]);
  const open = lines.filter((l) => l.status === "NEW");
  const hasIn = open.some((l) => l.amount > 0);
  const hasOut = open.some((l) => l.amount < 0);
  const [candidates, invoices, bills, suppliers, accounts, rules] = await Promise.all([
    manage ? Promise.all(open.map((l) => candidatesFor(db, l))) : Promise.resolve([]),
    manage && hasIn
      ? db.invoice.findMany({ where: { status: { in: ["SENT", "PARTIALLY_PAID"] } }, orderBy: { issueDate: "asc" }, select: { id: true, number: true, total: true, amountPaid: true, customer: { select: { name: true } } }, take: 1000 })
      : Promise.resolve([]),
    manage && hasOut ? openBills(db) : Promise.resolve([]),
    manage && hasOut ? db.supplier.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    manage ? db.ledgerAccount.findMany({ where: { active: true, id: { not: accountId } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }) : Promise.resolve([]),
    manage ? db.bankRule.findMany({ where: { active: true } }) : Promise.resolve([]),
  ]);
  const back = `/accounting/banking/${accountId}?view=${view}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}${page > 1 ? `&page=${page}` : ""}`;
  const owed = (i: { total: number; amountPaid: number }) => i.total - i.amountPaid;

  return (
    <div className="max-w-6xl">
      <PageHeader
        title={`${account.code} ${account.name}`}
        subtitle={`${todoCount} statement lines to deal with.`}
        back={{ href: "/accounting/banking", label: "Banking" }}
        actions={
          manage ? (
            <>
              <Link href={`/accounting/banking/${accountId}/import`} className="btn-primary">Import statement</Link>
              <Link href={`/accounting/banking/${accountId}/reconcile`} className="btn-outline">Reconcile</Link>
            </>
          ) : null
        }
      />
      <AccountingTabs active="/accounting/banking" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        {(["todo", "done", "all"] as const).map((v) => (
          <Link key={v} href={`/accounting/banking/${accountId}?view=${v}`} className={`rounded-full px-3 py-1 text-sm font-medium ${view === v ? "bg-charcoal-800 text-white" : "bg-white text-charcoal-600 ring-1 ring-charcoal-200"}`}>
            {v === "todo" ? `To do (${todoCount})` : v === "done" ? "Matched and ignored" : "All"}
          </Link>
        ))}
        <form className="ml-auto flex gap-2">
          <input type="hidden" name="view" value={view} />
          <input name="q" defaultValue={sp.q} className="input w-56 py-1.5" placeholder="Search description" />
          <button className="btn-dark py-1.5">Search</button>
        </form>
      </div>

      {lines.length === 0 ? (
        <div className="card p-5"><Empty>{view === "todo" ? "Nothing to do: every imported line is matched." : "No statement lines yet. Import a statement."}</Empty></div>
      ) : (
        <div className="space-y-3">
          {lines.map((l) => {
            const idx = open.indexOf(l);
            const cands = idx >= 0 ? candidates[idx] ?? [] : [];
            const suggestion = idx >= 0 ? ruleFor(rules, l) : undefined;
            return (
              <div key={l.id} className="card p-4" data-testid="statement-line">
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <span className="w-24 shrink-0 text-sm text-charcoal-500">{fmtDate(l.date)}</span>
                  <span className="min-w-0 flex-1 font-medium text-charcoal-800">{l.description}{l.reference && <span className="ml-2 text-xs text-charcoal-500">{l.reference}</span>}</span>
                  <span className={`text-right font-semibold tabular-nums ${l.amount > 0 ? "text-emerald-700" : "text-charcoal-800"}`}>{l.amount > 0 ? "+" : ""}{m(l.amount)}</span>
                </div>
                {l.status === "MATCHED" && l.matchedLine && (
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-charcoal-600">
                    <span>✓ Matched to <Link href={`/accounting/journals/${l.matchedLine.entry.id}`} className="text-kudu-600 hover:underline">{l.matchedLine.entry.number}</Link> {l.matchedLine.description || l.matchedLine.entry.memo}</span>
                    {manage && <UndoForm lineId={l.id} back={back} label="Undo match" />}
                  </div>
                )}
                {l.status === "IGNORED" && (
                  <div className="mt-2 flex items-center gap-3 text-sm text-charcoal-500">Ignored by {l.matchedBy}. {manage && <UndoForm lineId={l.id} back={back} label="Undo" />}</div>
                )}
                {l.status === "NEW" && manage && (
                  <div className="mt-3 space-y-2 border-t border-charcoal-100 pt-3 text-sm">
                    {cands.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-charcoal-500">Already in the books:</span>
                        {cands.slice(0, 4).map((c) => (
                          <form key={c.lineId} action={matchToLedger}>
                            <input type="hidden" name="lineId" value={l.id} />
                            <input type="hidden" name="journalLineId" value={c.lineId} />
                            <input type="hidden" name="back" value={back} />
                            <button className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100">Match {c.number} · {fmtDate(c.date)} · {c.memo.slice(0, 60)}</button>
                          </form>
                        ))}
                      </div>
                    )}
                    {l.amount > 0 && invoices.some((i) => owed(i) >= l.amount) && (
                      <form action={receiveFromLine} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="lineId" value={l.id} />
                        <input type="hidden" name="back" value={back} />
                        <span className="text-charcoal-500">Customer payment for</span>
                        <select name="invoiceId" aria-label="Invoice" className="input w-auto py-1" defaultValue={invoices.find((i) => owed(i) === l.amount)?.id}>
                          {invoices.filter((i) => owed(i) >= l.amount).map((i) => <option key={i.id} value={i.id}>{i.number} {i.customer.name} ({(owed(i) / 100).toFixed(2)} owed)</option>)}
                        </select>
                        <button className="btn-outline py-1">Record and match</button>
                      </form>
                    )}
                    {l.amount < 0 && suppliers.length > 0 && (
                      <form action={payFromLine} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="lineId" value={l.id} />
                        <input type="hidden" name="back" value={back} />
                        <span className="text-charcoal-500">Supplier payment</span>
                        <select name="target" aria-label="Supplier or bill" className="input w-auto py-1" defaultValue={(() => { const b = bills.find((b) => b.outstanding === -l.amount); return b ? `${b.supplierId}:${b.id}` : undefined; })()}>
                          {bills.filter((b) => b.outstanding >= -l.amount).map((b) => <option key={b.id} value={`${b.supplierId}:${b.id}`}>{b.supplierName}: bill {b.number} ({(b.outstanding / 100).toFixed(2)} owed)</option>)}
                          {suppliers.map((s) => <option key={s.id} value={`${s.id}:`}>{s.name}: on account</option>)}
                        </select>
                        <button className="btn-outline py-1">Record and match</button>
                      </form>
                    )}
                    <form action={postLineToAccount} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="lineId" value={l.id} />
                      <input type="hidden" name="back" value={back} />
                      <span className="text-charcoal-500">Post to</span>
                      <select name="accountId" aria-label="Account" required className="input w-auto py-1" defaultValue={suggestion?.accountId ?? ""}>
                        <option value="">Pick an account…</option>
                        {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                      </select>
                      <label className="flex items-center gap-1"><input type="checkbox" name="withVat" defaultChecked={suggestion?.withVat} /> incl. {settings.vatRate}% VAT</label>
                      <label className="flex items-center gap-1"><input type="checkbox" name="makeRule" /> always for lines with</label>
                      <input name="ruleText" aria-label="Rule text" className="input w-40 py-1" defaultValue={l.description.replace(/[0-9#*]+/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 3).join(" ")} />
                      <button className="btn-outline py-1">Post</button>
                    </form>
                    <form action={ignoreLine}>
                      <input type="hidden" name="lineId" value={l.id} />
                      <input type="hidden" name="back" value={back} />
                      <button className="text-xs text-charcoal-400 hover:text-kudu-600">Ignore this line (duplicate or not a real transaction)</button>
                    </form>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {count > PAGE && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-charcoal-500">{(page - 1) * PAGE + 1}–{Math.min(count, page * PAGE)} of {count}</span>
          <span className="flex gap-2">
            {page > 1 && <Link className="btn-outline" href={`/accounting/banking/${accountId}?view=${view}&page=${page - 1}`}>Previous</Link>}
            {page * PAGE < count && <Link className="btn-outline" href={`/accounting/banking/${accountId}?view=${view}&page=${page + 1}`}>Next</Link>}
          </span>
        </div>
      )}
    </div>
  );
}

function UndoForm({ lineId, back, label }: { lineId: string; back: string; label: string }) {
  return (
    <form action={unmatchLine} className="inline">
      <input type="hidden" name="lineId" value={lineId} />
      <input type="hidden" name="back" value={back} />
      <button className="text-xs text-charcoal-400 hover:text-kudu-600">{label}</button>
    </form>
  );
}
