"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { str } from "@/lib/form";
import { can } from "@/lib/permissions";
import { importKind } from "@/lib/import/defs";
import { undoImport } from "@/lib/import/run";

const PAGE = "/settings/import";
const go = (kind: "msg" | "err", text: string): never => redirect(`${PAGE}?${kind}=${encodeURIComponent(text)}`);

/** Removes what an import added (see undoImport for what is kept). */
export async function undoImportBatch(fd: FormData) {
  const user = await requirePermission("data.import");
  const db = await tenantDb();
  const batch = await db.importBatch.findUnique({ where: { id: str(fd, "id") } });
  if (!batch || batch.undoneAt) go("err", "That import was already undone.");
  const kind = importKind(batch!.kind);
  if (kind && !can(user, kind.permission)) go("err", `You don't have permission to remove ${kind.label.toLowerCase()}.`);
  const { removed, kept } = await undoImport(db, batch!.id);
  await db.importBatch.update({ where: { id: batch!.id }, data: { undoneAt: new Date(), undoneBy: user.name } });
  for (const p of [PAGE, "/customers", "/inventory", "/settings"]) revalidatePath(p);
  go(
    "msg",
    `Import undone: ${removed} record${removed === 1 ? "" : "s"} removed.` +
      (kept ? ` ${kept} kept because they have been used since (for example on a quotation, job card or stock movement).` : "") +
      (batch!.updated ? " Changes it made to records that were already in Kudu are not reversed." : ""),
  );
}
