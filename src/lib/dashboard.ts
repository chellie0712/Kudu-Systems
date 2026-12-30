// Each user's own dashboard layout, saved on their login (User.dashboardPrefs) so it follows them
// to every device: the order of the blocks, the ones they hid, and the ones they minimised.
import { z } from "zod";

export const AREAS = ["top", "main", "side", "insights"] as const;
export type Area = (typeof AREAS)[number];
export const AREA_LABELS: Record<Area, string> = {
  top: "Top of the page",
  main: "Left column",
  side: "Right column",
  insights: "Insights charts",
};

const ids = z.array(z.string().max(40)).max(60);
export const prefsSchema = z.object({ order: ids.default([]), hidden: ids.default([]), collapsed: ids.default([]) });
export type DashboardPrefs = z.infer<typeof prefsSchema>;
export const EMPTY_PREFS: DashboardPrefs = { order: [], hidden: [], collapsed: [] };

/** Reads what is stored, ignoring anything malformed (falls back to the standard layout). */
export function readPrefs(raw: unknown): DashboardPrefs {
  const r = prefsSchema.safeParse(raw ?? {});
  return r.success ? r.data : EMPTY_PREFS;
}

/** Sorts blocks by the user's saved order; blocks they have never placed keep their standard spot after the placed ones. */
export function orderBlocks<T extends { id: string }>(blocks: T[], order: string[]): T[] {
  const pos = new Map(order.map((id, i) => [id, i]));
  return blocks
    .map((b, i) => ({ b, i }))
    .sort((x, y) => (pos.get(x.b.id) ?? 1000 + x.i) - (pos.get(y.b.id) ?? 1000 + y.i))
    .map((x) => x.b);
}
