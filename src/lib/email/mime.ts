import { randomBytes } from "node:crypto";

// Builds a complete RFC 5322 message. The same message goes to Gmail (raw), Microsoft Graph
// (MIME upload) and SMTP (raw), so all three send exactly the same headers, including the
// List-Unsubscribe headers that Gmail and Yahoo require for marketing mail.

export type Address = { email: string; name?: string };

export type MailMessage = {
  from: Address;
  to: Address | Address[];
  cc?: Address[];
  replyTo?: Address;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
  attachments?: Attachment[];
};

export type Attachment = { filename: string; contentType: string; content: Uint8Array };

const CRLF = "\r\n";

/** RFC 2047 encoded-word for header text that is not plain ASCII. */
export function encodeHeader(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  // Encoded words may be at most 75 characters, so split long text (never inside a character).
  const words: string[] = [];
  let chunk = "";
  for (const ch of value) {
    if (Buffer.byteLength(chunk + ch, "utf8") > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join("\r\n ");
}

export function formatAddress(a: Address): string {
  const email = a.email.trim();
  if (!a.name?.trim()) return email;
  const name = a.name.replace(/[\r\n]+/g, " ").trim();
  const display = /^[\x20-\x7e]*$/.test(name) ? `"${name.replace(/(["\\])/g, "\\$1")}"` : encodeHeader(name);
  return `${display} <${email}>`;
}

/** Base64 body, wrapped at 76 characters as MIME requires. */
function b64(body: string | Uint8Array): string {
  const buf = typeof body === "string" ? Buffer.from(body, "utf8") : Buffer.from(body);
  return (buf.toString("base64").match(/.{1,76}/g) ?? []).join(CRLF);
}

/** A file name safe for a MIME header (RFC 2231 for anything that isn't plain ASCII). */
function fileParam(name: string, param: string): string {
  const n = name.replace(/[\r\n"\\]+/g, " ").trim() || "attachment";
  return /^[\x20-\x7e]*$/.test(n) ? `${param}="${n}"` : `${param}*=UTF-8''${encodeURIComponent(n)}`;
}

const clean = (v: string) => v.replace(/[\r\n]+/g, " ");

export function buildMime(m: MailMessage): string {
  const boundary = `kudu_${randomBytes(12).toString("hex")}`;
  const domain = m.from.email.split("@")[1] || "kudu.local";
  const to = Array.isArray(m.to) ? m.to : [m.to];
  const files = m.attachments ?? [];
  const mixed = `kudu_mx_${randomBytes(12).toString("hex")}`;
  const headers: [string, string][] = [
    ["From", formatAddress(m.from)],
    ["To", to.map(formatAddress).join(", ")],
    ...(m.cc?.length ? [["Cc", m.cc.map(formatAddress).join(", ")] as [string, string]] : []),
    ...(m.replyTo ? [["Reply-To", formatAddress(m.replyTo)] as [string, string]] : []),
    ["Subject", encodeHeader(clean(m.subject))],
    ["Date", new Date().toUTCString().replace("GMT", "+0000")],
    ["Message-ID", `<${randomBytes(16).toString("hex")}@${domain}>`],
    ["MIME-Version", "1.0"],
    ...Object.entries(m.headers ?? {}).map(([k, v]) => [k, clean(v)] as [string, string]),
    ["Content-Type", files.length ? `multipart/mixed; boundary="${mixed}"` : `multipart/alternative; boundary="${boundary}"`],
  ];
  const alternative = [
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(m.text),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(m.html),
    `--${boundary}--`,
  ];
  if (!files.length) return [...headers.map(([k, v]) => `${k}: ${v}`), "", ...alternative, ""].join(CRLF);
  return [
    ...headers.map(([k, v]) => `${k}: ${v}`),
    "",
    `--${mixed}`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    ...alternative,
    ...files.flatMap((f) => [
      `--${mixed}`,
      `Content-Type: ${f.contentType}; ${fileParam(f.filename, "name")}`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; ${fileParam(f.filename, "filename")}`,
      "",
      b64(f.content),
    ]),
    `--${mixed}--`,
    "",
  ].join(CRLF);
}
