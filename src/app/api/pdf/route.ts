// GET /api/pdf?path=/quotations/<id>&name=QUO-0001 → the page's print layout as a PDF download,
// named after the document number. Only document pages of this site can be rendered, and only
// with the visitor's own sign-in, so it shows nothing the visitor can't already open.
import { NextResponse, type NextRequest } from "next/server";
import { PdfPageError, pagePdf } from "@/lib/pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED = /^\/(quotations|invoices|job-cards|portal\/quotations|portal\/invoices)\/[A-Za-z0-9_-]{1,60}$/;

export async function GET(req: NextRequest) {
  const path = req.nextUrl.searchParams.get("path") ?? "";
  if (!ALLOWED.test(path)) return NextResponse.json({ error: "That page can't be downloaded as a PDF." }, { status: 400 });
  const name = (req.nextUrl.searchParams.get("name") ?? "document").replace(/[^A-Za-z0-9 ._-]/g, "").trim().slice(0, 80) || "document";
  const cookie = req.headers.get("cookie") ?? "";
  if (!cookie) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const pdf = await pagePdf(new URL(path, req.nextUrl.origin).toString(), cookie);
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${name}.pdf"; filename*=UTF-8''${encodeURIComponent(name)}.pdf`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    const status = e instanceof PdfPageError ? 403 : 500;
    console.error("PDF download failed", path, e);
    return NextResponse.json({ error: e instanceof PdfPageError ? e.message : "The PDF could not be made. Use Print and choose Save as PDF instead." }, { status });
  }
}
