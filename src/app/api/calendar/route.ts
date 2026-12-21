import { getUser } from "@/auth";
import { tenantDb } from "@/lib/db";
import { currentBranchId } from "@/lib/branch";
import { loadCalendar } from "@/lib/calendar/events";

export const dynamic = "force-dynamic";

/** The calendar's items for a range: GET ?from=ISO&to=ISO[&q=search]. */
export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: "Not signed in." }, { status: 401 });
  const url = new URL(req.url);
  const from = new Date(url.searchParams.get("from") ?? "");
  const to = new Date(url.searchParams.get("to") ?? "");
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) return Response.json({ error: "Give from and to." }, { status: 400 });
  const db = await tenantDb();
  const items = await loadCalendar(db, user, { from, to, branchId: await currentBranchId(), q: url.searchParams.get("q")?.slice(0, 100) });
  return Response.json({ items });
}
