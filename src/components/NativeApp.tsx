"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { DEVICE_TOKEN_KEY, getKuduNative, isNativeApp } from "@/lib/native";

/**
 * Inside the Kudu mobile app: makes the Print buttons use the phone's print / Save-as-PDF
 * sheet (window.print() does nothing in an app's web view). Placed in the root layout.
 */
export function NativePrint() {
  useEffect(() => {
    if (!isNativeApp()) return;
    let cancelled = false;
    const original = window.print;
    getKuduNative().then((native) => {
      if (!native || cancelled) return;
      window.print = () => {
        native.printPage({ name: document.title || "Kudu Systems" }).catch(() => undefined);
      };
    });
    return () => {
      cancelled = true;
      window.print = original;
    };
  }, []);
  return null;
}

/**
 * Inside the Kudu mobile app, for signed-in staff: asks once for permission to send
 * notifications, registers the phone with the server, and opens the right page when a
 * notification is tapped. Placed in the staff app layout.
 */
export function NativePush() {
  const router = useRouter();
  useEffect(() => {
    if (!isNativeApp()) return;
    let removed = false;
    const handles: { remove: () => Promise<void> }[] = [];
    (async () => {
      const native = await getKuduNative();
      if (!native || !(await native.pushAvailable().catch(() => ({ available: false }))).available) return;
      const { Capacitor } = await import("@capacitor/core");
      const { PushNotifications } = await import("@capacitor/push-notifications");
      const platform = Capacitor.getPlatform();

      handles.push(
        await PushNotifications.addListener("registration", async ({ value }) => {
          try {
            const res = await fetch("/api/devices", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ token: value, platform }),
            });
            if (res.ok) localStorage.setItem(DEVICE_TOKEN_KEY, value);
          } catch {
            /* offline: registers again next time the app opens */
          }
        }),
        await PushNotifications.addListener("registrationError", (e) => console.warn("Push registration failed", e)),
        await PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
          const url = (notification.data as { url?: unknown } | undefined)?.url;
          if (typeof url === "string" && url.startsWith("/") && !url.startsWith("//")) router.push(url);
        }),
      );
      if (removed) return handles.forEach((h) => h.remove());

      let perm = await PushNotifications.checkPermissions();
      if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") perm = await PushNotifications.requestPermissions();
      if (perm.receive === "granted") await PushNotifications.register();
    })().catch((e) => console.warn("Push set-up failed", e));
    return () => {
      removed = true;
      handles.forEach((h) => h.remove());
    };
  }, [router]);
  return null;
}
