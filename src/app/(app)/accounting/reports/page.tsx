import { redirect } from "next/navigation";

export default function ReportsIndex() {
  redirect("/accounting/reports/income-statement");
}
