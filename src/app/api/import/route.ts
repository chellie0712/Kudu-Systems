import { getUser } from "@/auth";
import { tenantDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { MAX_ROWS, importKind } from "@/lib/import/defs";
import { importChunk, type Row } from "@/lib/import/run";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const CHUNK = 500;
const json = (status: number, error: string) => Response.json({ error }, { status });

/**
 * Imports one chunk of a CSV file. The import page sends the rows (already matched to fields)
 * in chunks of up to 500. Body: { kind, mode: "skip" | "update", fileName, batchId?, firstRow,
 * totalRows, rows: [{ field: value }] }. The first chunk has no batchId; the answer carries one.
 */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return json(401, "Not signed in.");
  if (!can(user, "data.import")) return json(403, "You don't have permission to import from CSV files.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = importKind(String(body?.kind ?? ""));
  if (!kind) return json(400, "Choose what to import.");
  if (!can(user, kind.permission)) return json(403, `You don't have permission to add ${kind.label.toLowerCase()}.`);
  const rows = Array.isArray(body?.rows) ? (body.rows as unknown[]) : null;
  if (!rows || rows.length === 0 || rows.length > CHUNK) return json(400, `Send between 1 and ${CHUNK} rows at a time.`);
  if (Number(body?.totalRows) > MAX_ROWS) return json(400, `A file can have at most ${MAX_ROWS.toLocaleString("en-ZA")} rows. Split it into smaller files.`);
  const keys = new Set(kind.fields.map((f) => f.key));
  const clean: Row[] = rows.map((r) =>
    Object.fromEntries(Object.entries(r && typeof r === "object" ? (r as Record<string, unknown>) : {}).filter(([k, v]) => keys.has(k) && typeof v === "string").map(([k, v]) => [k, (v as string).slice(0, 5000)])),
  );
  const mode = body?.mode === "update" ? "update" : "skip";
  const firstRow = Math.max(2, Math.floor(Number(body?.firstRow) || 2));

  const db = await tenantDb();
  let batchId = typeof body?.batchId === "string" ? body.batchId : "";
  if (batchId) {
    const b = await db.importBatch.findUnique({ where: { id: batchId }, select: { kind: true, createdById: true, undoneAt: true } });
    if (!b || b.kind !== kind.key || b.createdById !== user.id || b.undoneAt) return json(400, "This import can't be continued. Start it again.");
  } else {
    const b = await db.importBatch.create({ data: { kind: kind.key, mode, fileName: String(body?.fileName ?? "").slice(0, 200), createdBy: user.name, createdById: user.id } });
    batchId = b.id;
  }
  const result = await importChunk({ db, batchId, mode, userId: user.id, userName: user.name }, kind, clean, firstRow);
  return Response.json(result);
}
