// Turns one of Kudu's own pages into a PDF with a headless Chrome, using the page's print
// layout (the same as Print), so "Download PDF" matches what Print gives. On Vercel the Chrome
// comes from @sparticuz/chromium; elsewhere set CHROME_PATH (or a local Chrome is looked for).
import { existsSync } from "node:fs";
import type { Browser } from "puppeteer-core";

const LOCAL_CHROMES = [
  process.env.CHROME_PATH,
  "/opt/pw-browsers/chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean) as string[];

async function launch(): Promise<Browser> {
  const puppeteer = (await import("puppeteer-core")).default;
  const local = !process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME ? LOCAL_CHROMES.find((p) => existsSync(p)) : undefined;
  if (local) return puppeteer.launch({ executablePath: local, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const chromium = (await import("@sparticuz/chromium")).default;
  return puppeteer.launch({ executablePath: await chromium.executablePath(), headless: true, args: chromium.args, defaultViewport: { width: 1200, height: 1600 } });
}

export class PdfPageError extends Error {}

/** Renders `url` (same site) with the visitor's cookies and returns the PDF bytes. */
export async function pagePdf(url: string, cookie: string): Promise<Uint8Array> {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    if (cookie) await page.setExtraHTTPHeaders({ cookie });
    await page.setViewport({ width: 1200, height: 1600 });
    const res = await page.goto(url, { waitUntil: "networkidle0", timeout: 45_000 });
    // A redirect (e.g. to the login page) or an error page is not the document asked for.
    const landed = new URL(page.url());
    if (!res || res.status() >= 400 || landed.pathname !== new URL(url).pathname) {
      throw new PdfPageError(`The page could not be opened (${res?.status() ?? "no response"}${landed.pathname !== new URL(url).pathname ? `, sent to ${landed.pathname}` : ""}).`);
    }
    await page.evaluate(() => document.fonts.ready);
    // Same step Print runs on "beforeprint": pins the amount block to the bottom of its page.
    await page.evaluate(() => (window as Window & { __kuduFitPrint?: () => void }).__kuduFitPrint?.());
    return await page.pdf({ printBackground: true, preferCSSPageSize: true, format: "A4" });
  } finally {
    await browser.close().catch(() => undefined);
  }
}
