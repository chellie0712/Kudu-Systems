"use server";

import { requireUser } from "@/auth";
import { tenantDb } from "@/lib/db";
import { prefsSchema } from "@/lib/dashboard";

/** Saves the signed-in user's own dashboard layout. Returns false if it could not be saved. */
export async function saveDashboardPrefs(input: unknown): Promise<boolean> {
  const user = await requireUser();
  const prefs = prefsSchema.safeParse(input);
  if (!prefs.success) return false;
  const db = await tenantDb();
  // updateMany: the local demo user has no database row, and that must not throw.
  const r = await db.user.updateMany({ where: { id: user.id }, data: { dashboardPrefs: prefs.data } });
  return r.count > 0;
}
