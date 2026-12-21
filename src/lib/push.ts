import { createPrivateKey, sign } from "node:crypto";
import { connect, type ClientHttp2Session } from "node:http2";
import type { TenantDb } from "./db";

/**
 * Push notifications to the Kudu mobile app.
 *
 * - Android phones go through Firebase Cloud Messaging (HTTP v1 API), using a Firebase
 *   service account: FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY.
 * - iPhones go straight to Apple (APNs), using an APNs auth key (.p8):
 *   APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY, APNS_BUNDLE_ID (and APNS_SANDBOX=true for Xcode test builds).
 *
 * Without those settings nothing is sent and nothing fails: push is optional.
 * Sending never throws; a failed push must not stop the save that triggered it.
 */

export type PushMessage = { title: string; body: string; url?: string };

const env = (name: string) => (process.env[name] ?? "").trim();
/** Keys pasted into Vercel often have their line breaks turned into "\n". */
const pem = (raw: string) => raw.replace(/\\n/g, "\n");
const b64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

export const fcmConfigured = () => Boolean(env("FCM_PROJECT_ID") && env("FCM_CLIENT_EMAIL") && env("FCM_PRIVATE_KEY"));
export const apnsConfigured = () => Boolean(env("APNS_KEY_ID") && env("APNS_TEAM_ID") && env("APNS_PRIVATE_KEY") && env("APNS_BUNDLE_ID"));

// ---------- Android: Firebase Cloud Messaging ----------

let googleToken: { value: string; expires: number } | null = null;

async function fcmAccessToken(): Promise<string> {
  if (googleToken && googleToken.expires > Date.now() + 60_000) return googleToken.value;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: env("FCM_CLIENT_EMAIL"),
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signature = sign("RSA-SHA256", Buffer.from(`${header}.${claims}`), createPrivateKey(pem(env("FCM_PRIVATE_KEY"))));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claims}.${b64url(signature)}` }),
  });
  const json = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !json.access_token) throw new Error(json.error_description || `Google token request failed (${res.status})`);
  googleToken = { value: json.access_token, expires: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return googleToken.value;
}

/** Returns "gone" when Firebase says the token no longer belongs to an installed app. */
async function sendFcm(token: string, msg: PushMessage): Promise<"ok" | "gone" | "failed"> {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${env("FCM_PROJECT_ID")}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${await fcmAccessToken()}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: msg.title, body: msg.body },
        data: msg.url ? { url: msg.url } : {},
        android: { priority: "HIGH", notification: { color: "#9b1530", sound: "default" } },
      },
    }),
  });
  if (res.ok) return "ok";
  const text = await res.text();
  if (res.status === 404 || text.includes("UNREGISTERED") || (res.status === 400 && text.includes("registration token"))) return "gone";
  console.error(`Push (Android) failed: ${res.status} ${text.slice(0, 300)}`);
  return "failed";
}

// ---------- iPhone: Apple Push Notification service ----------

let appleJwt: { value: string; created: number } | null = null;

function apnsJwt(): string {
  // Apple accepts a token for up to an hour and rejects refreshing more than every 20 minutes.
  if (appleJwt && Date.now() - appleJwt.created < 40 * 60_000) return appleJwt.value;
  const header = b64url(JSON.stringify({ alg: "ES256", kid: env("APNS_KEY_ID") }));
  const claims = b64url(JSON.stringify({ iss: env("APNS_TEAM_ID"), iat: Math.floor(Date.now() / 1000) }));
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key: createPrivateKey(pem(env("APNS_PRIVATE_KEY"))), dsaEncoding: "ieee-p1363" });
  appleJwt = { value: `${header}.${claims}.${b64url(signature)}`, created: Date.now() };
  return appleJwt.value;
}

function apnsRequest(session: ClientHttp2Session, token: string, msg: PushMessage): Promise<"ok" | "gone" | "failed"> {
  return new Promise((resolve) => {
    const req = session.request({
      ":method": "POST",
      ":path": `/3/device/${token}`,
      authorization: `bearer ${apnsJwt()}`,
      "apns-topic": env("APNS_BUNDLE_ID"),
      "apns-push-type": "alert",
      "apns-priority": "10",
      "content-type": "application/json",
    });
    let status = 0;
    let body = "";
    req.on("response", (headers) => (status = Number(headers[":status"])));
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => (body += chunk));
    req.on("end", () => {
      if (status === 200) return resolve("ok");
      if (status === 410 || body.includes("BadDeviceToken") || body.includes("Unregistered")) return resolve("gone");
      console.error(`Push (iPhone) failed: ${status} ${body.slice(0, 300)}`);
      resolve("failed");
    });
    req.on("error", (e) => {
      console.error(`Push (iPhone) failed: ${e.message}`);
      resolve("failed");
    });
    req.setTimeout(10_000, () => req.close());
    req.end(JSON.stringify({ aps: { alert: { title: msg.title, body: msg.body }, sound: "default" }, url: msg.url ?? "" }));
  });
}

async function sendApns(tokens: string[], msg: PushMessage): Promise<Map<string, "ok" | "gone" | "failed">> {
  const results = new Map<string, "ok" | "gone" | "failed">();
  if (!tokens.length) return results;
  const host = env("APNS_SANDBOX") === "true" ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
  const session = connect(host);
  session.on("error", (e) => console.error(`Push (iPhone) connection failed: ${e.message}`));
  try {
    for (const t of tokens) results.set(t, await apnsRequest(session, t, msg));
  } finally {
    session.close();
  }
  return results;
}

// ---------- Sending ----------

/**
 * Sends a notification to every phone the given users are signed in on.
 * `url` is a path in the app (e.g. "/tasks/abc"); tapping the notification opens it.
 */
export async function notifyUsers(db: TenantDb, userIds: (string | null | undefined)[], msg: PushMessage): Promise<void> {
  try {
    const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
    if (!ids.length || (!fcmConfigured() && !apnsConfigured())) return;
    const devices = await db.deviceToken.findMany({ where: { userId: { in: ids } }, select: { token: true, platform: true } });
    if (!devices.length) return;
    const clean: PushMessage = { title: msg.title.slice(0, 120), body: msg.body.slice(0, 400), url: msg.url?.startsWith("/") ? msg.url : undefined };
    const gone: string[] = [];

    if (fcmConfigured()) {
      for (const d of devices.filter((d) => d.platform === "android")) {
        if ((await sendFcm(d.token, clean).catch((e) => (console.error(`Push (Android) failed: ${e}`), "failed" as const))) === "gone") gone.push(d.token);
      }
    }
    if (apnsConfigured()) {
      const results = await sendApns(devices.filter((d) => d.platform === "ios").map((d) => d.token), clean).catch((e) => {
        console.error(`Push (iPhone) failed: ${e}`);
        return new Map<string, string>();
      });
      for (const [token, r] of results) if (r === "gone") gone.push(token);
    }
    if (gone.length) await db.deviceToken.deleteMany({ where: { token: { in: gone } } });
  } catch (e) {
    console.error(`Push notification not sent: ${e instanceof Error ? e.message : e}`);
  }
}
