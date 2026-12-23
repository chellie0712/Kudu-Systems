import type { Supplier } from "@prisma/client";
import { Field } from "@/components/ui";

/** The supplier form's fields, for adding and editing. */
export function SupplierFields({ s, accounts }: { s?: Supplier | null; accounts: { id: string; code: string; name: string }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Name *" className="lg:col-span-2"><input name="name" required maxLength={160} className="input" defaultValue={s?.name} /></Field>
      <Field label="Contact person"><input name="contactPerson" className="input" defaultValue={s?.contactPerson} /></Field>
      <Field label="Phone"><input name="phone" className="input" defaultValue={s?.phone} /></Field>
      <Field label="Email"><input name="email" type="email" className="input" defaultValue={s?.email} /></Field>
      <Field label="VAT number"><input name="vatNumber" className="input" defaultValue={s?.vatNumber} placeholder="4xxxxxxxxx" /></Field>
      <Field label="Company reg. number"><input name="regNumber" className="input" defaultValue={s?.regNumber} /></Field>
      <Field label="Pays within (days)"><input name="termsDays" inputMode="numeric" className="input" defaultValue={s?.termsDays ?? 30} /></Field>
      <Field label="Usual account for their bills" className="lg:col-span-2">
        <select name="defaultAccountId" className="input" defaultValue={s?.defaultAccountId ?? ""}>
          <option value="">None</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
        </select>
      </Field>
      <Field label="Address" className="lg:col-span-2"><textarea name="address" rows={2} className="input" defaultValue={s?.address} /></Field>
      <Field label="Their bank details" className="lg:col-span-2"><textarea name="bankDetails" rows={2} className="input" defaultValue={s?.bankDetails} /></Field>
      <Field label="Notes" className="lg:col-span-2"><textarea name="notes" rows={2} className="input" defaultValue={s?.notes} /></Field>
      {s && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={s.active} /> Active</label>}
    </div>
  );
}
