// Writes www/app-url.js, so the bundled "no connection" page knows where to retry.
// Run automatically by `npm run sync` (uses the same KUDU_APP_URL as capacitor.config.ts).
import { writeFileSync } from "node:fs";

const url = (process.env.KUDU_APP_URL || "https://kudu-systems.vercel.app").replace(/\/+$/, "");
if (!/^https:\/\//.test(url)) throw new Error(`KUDU_APP_URL must start with https:// (got "${url}")`);
writeFileSync(new URL("../www/app-url.js", import.meta.url), `window.KUDU_APP_URL = ${JSON.stringify(url)};\n`);
console.log(`App address: ${url}`);
