import { dayKey } from "@/lib/format";
import { recordSupplierPayment } from "@/app/actions/suppliers";
import { Field } from "@/components/ui";

/** Record a payment to a supplier, against one bill or on account. */
export function SupplierPaymentForm({
  supplierId,
  bills,
  billId,
  amount,
  banks,
  back,
}: {
  supplierId: string;
  bills: { id: string; number: string; outstanding: number }[];
  billId?: string;
  amount?: number;
  banks: { id: string; code: string; name: string }[];
  back: string;
}) {
  return (
    <form action={recordSupplierPayment} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
      <input type="hidden" name="supplierId" value={supplierId} />
      <input type="hidden" name="back" value={back} />
      <Field label="Against" className="lg:col-span-2">
        <select name="billId" className="input" defaultValue={billId ?? bills[0]?.id ?? ""}>
          {bills.map((b) => <option key={b.id} value={b.id}>{b.number} ({(b.outstanding / 100).toFixed(2)} owed)</option>)}
          <option value="">On account (no specific bill)</option>
        </select>
      </Field>
      <Field label="Date *"><input type="date" name="date" required className="input" defaultValue={dayKey(new Date())} /></Field>
      <Field label="Amount *"><input name="amount" required inputMode="decimal" className="input" defaultValue={amount ? (amount / 100).toFixed(2) : ""} /></Field>
      <Field label="Paid from *">
        <select name="paidFromId" className="input">
          {banks.map((b) => <option key={b.id} value={b.id}>{b.code} {b.name}</option>)}
        </select>
      </Field>
      <Field label="Method">
        <select name="method" className="input" defaultValue="EFT">
          {["EFT", "Debit order", "Card", "Cash", "Other"].map((m) => <option key={m}>{m}</option>)}
        </select>
      </Field>
      <Field label="Reference" className="lg:col-span-2"><input name="reference" maxLength={80} className="input" /></Field>
      <div className="flex items-end"><button className="btn-primary">Record payment</button></div>
    </form>
  );
}
