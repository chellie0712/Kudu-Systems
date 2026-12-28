// What can be imported from a CSV file, and the columns each kind understands. Shared by the
// import page (column matching, preview, templates) and the server (src/lib/import/run.ts).
import type { Permission } from "@/lib/permissions";
import { normaliseHeader } from "./csv";

export type ImportField = {
  key: string;
  label: string;
  required?: boolean;
  /** Other column headings that mean this field, e.g. "Company" for the customer name. */
  aliases?: string[];
  hint?: string;
  example: string;
  /** Several columns may feed this field (e.g. First name + Surname); they are joined with a space. */
  multi?: boolean;
};

export type ImportKind = {
  key: "customers" | "contacts" | "stock" | "assets" | "products";
  label: string;
  description: string;
  /** How a row is matched to a record already in Kudu. */
  matching: string;
  permission: Permission;
  fields: ImportField[];
};

export const MAX_ROWS = 10_000;

export const IMPORT_KINDS: ImportKind[] = [
  {
    key: "customers",
    label: "Customers",
    description: "Customers with their main contact person, numbers, addresses and VAT number.",
    matching: "A row matches a customer already in Kudu with the same email address, or else the same name.",
    permission: "customers.edit",
    fields: [
      { key: "name", label: "Customer name", required: true, aliases: ["customer", "company", "company name", "customer name", "client", "client name", "account name", "business name", "trading name"], hint: "Company name, or the person's full name. If blank, the contact person is used.", example: "Acme Foods (Pty) Ltd" },
      { key: "type", label: "Type", aliases: ["customer type", "client type", "category"], hint: "Business or Individual (also: residential, private, domestic, home). Blank means Business.", example: "Business" },
      { key: "contactPerson", label: "Contact person", aliases: ["contact", "contact name", "attention", "attn", "first name", "firstname", "name", "full name", "last name", "lastname", "surname"], example: "Thandi Mokoena", multi: true },
      { key: "contactRole", label: "Contact's role", aliases: ["role", "job title", "position", "title"], example: "Facilities manager" },
      { key: "email", label: "Email", aliases: ["email address", "e-mail", "mail"], example: "thandi@acme.co.za" },
      { key: "phone", label: "Phone", aliases: ["telephone", "tel", "phone number", "landline", "work phone", "office phone"], example: "011 555 1234" },
      { key: "altPhone", label: "Mobile / other phone", aliases: ["mobile", "cell", "cellphone", "cell phone", "mobile number", "alternative phone", "alt phone", "phone 2"], example: "082 555 1234" },
      { key: "vatNumber", label: "VAT number", aliases: ["vat", "vat no", "tax number", "vat reg"], example: "4123456789" },
      { key: "regNumber", label: "Company registration number", aliases: ["registration number", "reg no", "company reg", "reg number", "cipc"], example: "2015/123456/07" },
      { key: "billingAddress", label: "Billing address", aliases: ["postal address", "invoice address", "address", "physical address"], example: "PO Box 12, Midrand, 1685" },
      { key: "siteAddress", label: "Site address", aliases: ["service address", "site", "premises", "delivery address", "street address"], example: "12 Main Road, Midrand" },
      { key: "notes", label: "Notes", aliases: ["note", "comments", "comment", "remarks", "description"], example: "Gate code 1234" },
      { key: "leadSource", label: "Lead source", aliases: ["source", "how did you hear", "referral", "lead"], hint: "Blank means \u201cCSV import\u201d.", example: "Referral" },
      { key: "branch", label: "Branch", aliases: ["branch name", "office", "region"], hint: "Must match the name of a branch in Settings.", example: "" },
    ],
  },
  {
    key: "contacts",
    label: "Contacts",
    description: "Extra people at customers who are already in Kudu (for example accounts and site managers).",
    matching: "The customer is found by its name (or email address). A contact matches one that customer already has with the same email address, or else the same name.",
    permission: "customers.edit",
    fields: [
      { key: "customer", label: "Customer", required: true, aliases: ["customer name", "company", "company name", "client", "account", "account name"], hint: "The customer's name exactly as in Kudu, or the customer's email address.", example: "Acme Foods (Pty) Ltd" },
      { key: "name", label: "Contact name", required: true, aliases: ["contact", "contact name", "full name", "person"], example: "Sipho Dlamini" },
      { key: "role", label: "Role", aliases: ["job title", "position", "title", "department"], example: "Accounts" },
      { key: "email", label: "Email", aliases: ["email address", "e-mail"], example: "accounts@acme.co.za" },
      { key: "phone", label: "Phone", aliases: ["telephone", "tel", "work phone", "office phone"], example: "011 555 1200" },
      { key: "mobile", label: "Mobile", aliases: ["cell", "cellphone", "cell phone", "mobile number"], example: "083 555 0000" },
      { key: "notes", label: "Notes", aliases: ["note", "comments"], example: "" },
      { key: "primary", label: "Main contact?", aliases: ["primary", "is primary", "main contact", "main"], hint: "Yes makes this the customer's main contact.", example: "No" },
    ],
  },
  {
    key: "stock",
    label: "Products and services",
    description: "Your price list: products and materials you keep in stock (with, for new items, the quantity on hand) and services you sell.",
    matching: "A row matches an item with the same SKU / code, or else the same name.",
    permission: "inventory.manage",
    fields: [
      { key: "name", label: "Item name", required: true, aliases: ["item", "product", "description", "product name", "item name", "stock item"], example: "Rodent bait blocks 5 kg" },
      { key: "kind", label: "Product or service", aliases: ["type", "item type", "kind", "category type"], hint: "Service, or anything else for a product. Blank means product.", example: "Product" },
      { key: "sku", label: "SKU / code", aliases: ["code", "item code", "product code", "stock code", "sku code", "barcode"], example: "RB-5KG" },
      { key: "unit", label: "Unit", aliases: ["uom", "unit of measure", "units"], hint: "e.g. each, ml, L, g, kg. Blank means each.", example: "each" },
      { key: "costPrice", label: "Cost price (excl. VAT)", aliases: ["cost", "cost price", "buy price", "purchase price", "unit cost"], hint: "Per unit, in rand, e.g. 1 250,50 or 1250.50.", example: "850.00" },
      { key: "sellPrice", label: "Selling price (excl. VAT)", aliases: ["price", "sell price", "selling price", "sale price", "unit price", "retail price"], example: "1200.00" },
      { key: "reorderLevel", label: "Reorder level", aliases: ["reorder", "minimum", "min stock", "reorder point", "min"], example: "5" },
      { key: "quantity", label: "Quantity on hand", aliases: ["qty", "quantity", "on hand", "stock", "stock on hand", "soh", "balance"], hint: "Booked in as opening stock for new items only.", example: "20" },
      { key: "location", label: "Stock location", aliases: ["warehouse", "store", "location", "van"], hint: "Where the quantity is. Blank means your first warehouse.", example: "" },
      { key: "lineNotes", label: "Notes on quotes, job cards & invoices", aliases: ["line notes", "item notes", "document notes", "sales description", "long description"], hint: "Filled in under the line when the item is picked.", example: "Treatment carries a 3-month warranty." },
      { key: "notes", label: "Internal notes", aliases: ["note", "comments", "internal notes"], example: "" },
    ],
  },
  {
    key: "assets",
    label: "Customer assets",
    description: "Bait stations, fly units, traps and other equipment at customers' sites.",
    matching: "The customer is found by its name (or email address). A row matches an asset that customer already has with the same tag / code.",
    permission: "assets.edit",
    fields: [
      { key: "customer", label: "Customer", required: true, aliases: ["customer name", "company", "client", "site", "account"], hint: "The customer's name exactly as in Kudu, or the customer's email address.", example: "Acme Foods (Pty) Ltd" },
      { key: "name", label: "Asset type / name", required: true, aliases: ["asset", "type", "asset type", "equipment", "device", "description"], example: "Bait station" },
      { key: "code", label: "Tag / station number", aliases: ["tag", "station", "station number", "number", "asset number", "asset code", "id"], example: "BS-01" },
      { key: "location", label: "Location on site", aliases: ["position", "area", "where", "placement"], example: "Loading bay, north wall" },
      { key: "serialNumber", label: "Serial number", aliases: ["serial", "serial no", "s/n"], example: "" },
      { key: "installedAt", label: "Installed on", aliases: ["installed", "install date", "date installed", "installation date"], hint: "e.g. 2026-03-15 or 15/03/2026.", example: "2026-03-15" },
      { key: "serviceMonths", label: "Service every (months)", aliases: ["service interval", "interval", "service months", "frequency"], example: "1" },
      { key: "notes", label: "Notes", aliases: ["note", "comments"], example: "" },
    ],
  },
  {
    key: "products",
    label: "Pest control products",
    description: "Registered products offered on the job card's active ingredients list.",
    matching: "A row matches a product with the same name.",
    permission: "settings.manage",
    fields: [
      { key: "name", label: "Product name", required: true, aliases: ["product", "trade name", "name"], example: "Racumin Paste" },
      { key: "activeIngredient", label: "Active ingredient", aliases: ["active", "ingredient", "active ingredients", "chemical"], example: "Coumatetralyl 0.0375%" },
      { key: "regNumber", label: "Registration number", aliases: ["reg no", "registration", "act 36", "act 36 number", "l number", "reg number"], example: "L4234" },
    ],
  },
];

export const importKind = (key: string) => IMPORT_KINDS.find((k) => k.key === key);

/** Guesses which field each column heading is: field key, or "" to ignore the column. */
export function guessMapping(kind: ImportKind, headers: string[]): string[] {
  const used = new Set<string>();
  const pick = (h: string, strict: boolean) => {
    const n = normaliseHeader(h);
    if (!n) return "";
    for (const f of kind.fields) {
      if (used.has(f.key) && !f.multi) continue;
      const names = [f.key, f.label, ...(f.aliases ?? [])].map(normaliseHeader);
      if (strict ? names.includes(n) : names.some((a) => a.length > 3 && (n.startsWith(a) || n.endsWith(a)))) return f.key;
    }
    return "";
  };
  const out = headers.map(() => "");
  // Exact names first, so "Phone" is not taken by "Phone 2" before "Phone" is seen.
  for (const strict of [true, false])
    headers.forEach((h, i) => {
      if (out[i]) return;
      const k = pick(h, strict);
      if (k) {
        out[i] = k;
        used.add(k);
      }
    });
  return out;
}

export type ImportProblem = { row: number; message: string; warning?: boolean };
export type ImportResult = { batchId?: string; created: number; updated: number; skipped: number; failed: number; problems: ImportProblem[]; error?: string };
