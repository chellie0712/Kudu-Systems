import { NextResponse } from "next/server";
import { getUser } from "@/auth";
import { tenantDb } from "@/lib/db";

/**
 * The Kudu mobile app registers the phone here after sign-in, so the user gets push
 * notifications (new job, new task, approval waiting). DELETE removes it on sign-out.
 */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { token?: unknown; platform?: unknown };
  const token = typeof body.token === "string" ? body.token.trim() : "";
  const platform = body.platform === "ios" || body.platform === "android" ? body.platform : null;
  if (!token || token.length > 4096 || !platform) return NextResponse.json({ error: "Missing token or platform" }, { status: 400 });
  const db = await tenantDb();
  // A phone belongs to whoever signed in on it last.
  await db.deviceToken.upsert({
    where: { token },
    create: { token, platform, userId: user.id },
    update: { platform, userId: user.id, lastSeenAt: new Date() },
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ ok: true });
  const body = (await req.json().catch(() => ({}))) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token : "";
  if (token) await (await tenantDb()).deviceToken.deleteMany({ where: { token, userId: user.id } });
  return NextResponse.json({ ok: true });
}
