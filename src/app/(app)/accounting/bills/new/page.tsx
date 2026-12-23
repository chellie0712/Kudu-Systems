import { redirect } from "next/navigation";
import { requirePermission } from "@/auth";
import { getSettings } from "@/lib/settings";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Flash, PageHeader } from "@/components/ui";
import { BillEditor } from "../BillEditor";

export const metadata = { title: "Capture bill" };

export default async function NewBillPage({ searchParams }: { searchParams: Promise<{ supplierId?: string; po?: string; credit?: string; err?: string }> }) {
  await requirePermission("bills.edit");
  const sp = await searchParams;
  if (!(await getSettings()).ledgerStartDate) redirect("/accounting/setup?err=" + encodeURIComponent("Set up the books before capturing supplier bills."));
  const credit = sp.credit === "1";
  return (
    <div className="max-w-5xl">
      <PageHeader title={credit ? "Capture a supplier credit note" : "Capture a supplier bill"} back={{ href: "/accounting/bills", label: "Bills" }} />
      <AccountingTabs active="/accounting/bills" />
      <Flash message={sp.err} tone="error" />
      <BillEditor supplierId={sp.supplierId} poId={sp.po} credit={credit} />
    </div>
  );
}
