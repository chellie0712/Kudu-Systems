import Link from "next/link";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { customerBranchWhere } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { Empty, Flash, PageHeader } from "@/components/ui";
import { deleteCustomers } from "@/app/actions/customers";
import { BULK_FORM_ID, BulkDeleteBar, SelectAll } from "@/components/CustomerBulkDelete";

export const metadata = { title: "Customers" };

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; archived?: string; msg?: string; err?: string }>;
}) {
  const user = await requirePermission("customers.view");
  const db = await tenantDb();
  const { q = "", archived, msg, err } = await searchParams;
  const canDelete = can(user, "customers.delete");
  const showArchived = archived === "1";
  const customers = await db.customer.findMany({
    where: {
      archived: showArchived,
      ...(await customerBranchWhere()),
      ...(q
        ? {
            OR: [
              ...["name", "contactPerson", "email", "phone", "siteAddress"].map((f) => ({
                [f]: { contains: q, mode: "insensitive" as const },
              })),
              // Any of the customer's contacts, not only the primary one.
              {
                contacts: {
                  some: { OR: ["name", "email", "phone", "mobile"].map((f) => ({ [f]: { contains: q, mode: "insensitive" as const } })) },
                },
              },
            ],
          }
        : {}),
    },
    orderBy: { name: "asc" },
    include: {
      _count: { select: { quotations: true, jobCards: true, invoices: true } },
      branch: { select: { name: true } },
      invoices: { where: { status: { in: ["SENT", "PARTIALLY_PAID"] } }, select: { total: true, amountPaid: true } },
    },
  });

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle={`${customers.length} ${showArchived ? "archived" : "active"} customer${customers.length === 1 ? "" : "s"}`}
        actions={
          <>
            {can(user, "data.import") && can(user, "customers.edit") && <Link href="/settings/import?kind=customers" className="btn-outline">Import from CSV</Link>}
            <Link href="/customers/new" className="btn-primary">+ New customer</Link>
          </>
        }
      />
      <Flash message={msg} />
      <Flash message={err} tone="error" />
      {canDelete && (
        <form id={BULK_FORM_ID} action={deleteCustomers}>
          <input type="hidden" name="returnTo" value={`/customers?${new URLSearchParams({ ...(q ? { q } : {}), ...(showArchived ? { archived: "1" } : {}) })}`} />
        </form>
      )}
      <form className="mb-4 flex flex-wrap gap-2">
        <input name="q" defaultValue={q} placeholder="Search name, contact, email, phone, address…" className="input max-w-md" />
        {showArchived && <input type="hidden" name="archived" value="1" />}
        <button className="btn-dark">Search</button>
        <Link href={showArchived ? "/customers" : "/customers?archived=1"} className="btn-outline">
          {showArchived ? "Show active" : "Show archived"}
        </Link>
      </form>
      {canDelete && customers.length > 0 && <BulkDeleteBar total={customers.length} />}
      <div className="card overflow-x-auto">
        {customers.length === 0 ? (
          <Empty>No customers found.</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                {canDelete && <th className="w-8"><SelectAll /></th>}
                <th>Name</th>
                <th>Contact</th>
                <th>Phone</th>
                <th>Email</th>
                <th className="text-center">Quotes</th>
                <th className="text-center">Job cards</th>
                <th className="text-center">Invoices</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id}>
                  {canDelete && (
                    <td>
                      <input type="checkbox" form={BULK_FORM_ID} name="ids" value={c.id} aria-label={`Select ${c.name}`} className="block accent-kudu-600" />
                    </td>
                  )}
                  <td>
                    <Link href={`/customers/${c.id}`} className="font-semibold text-charcoal-800 hover:text-kudu-600">
                      {c.name}
                    </Link>
                    <span className="ml-2 text-xs text-charcoal-400">{[c.type === "BUSINESS" ? "Business" : "Individual", c.branch?.name].filter(Boolean).join(" · ")}</span>
                  </td>
                  <td>{c.contactPerson}</td>
                  <td>{c.phone}</td>
                  <td>{c.email}</td>
                  <td className="text-center">{c._count.quotations}</td>
                  <td className="text-center">{c._count.jobCards}</td>
                  <td className="text-center">{c._count.invoices}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
