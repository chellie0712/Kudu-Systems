"use client";

/**
 * Helpers for the Kudu mobile app (the Capacitor shell in /mobile, which loads this site).
 * In a normal browser every helper here does nothing.
 */
import type { Plugin } from "@capacitor/core";

export const DEVICE_TOKEN_KEY = "kudu-push-token";

/** True inside the iOS / Android app. The app adds "KuduApp" to the browser's user agent. */
export function isNativeApp(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("KuduApp");
}

/** Kudu's own native functions (see mobile/ios/App/App/AppDelegate.swift and KuduNativePlugin.java). */
export interface KuduNativePlugin extends Plugin {
  printPage(options: { name: string }): Promise<void>;
  pushAvailable(): Promise<{ available: boolean }>;
}

let kuduNative: KuduNativePlugin | null = null;

export async function getKuduNative(): Promise<KuduNativePlugin | null> {
  if (!isNativeApp()) return null;
  if (!kuduNative) {
    const { Capacitor, registerPlugin } = await import("@capacitor/core");
    if (!Capacitor.isNativePlatform()) return null;
    kuduNative = registerPlugin<KuduNativePlugin>("KuduNative");
  }
  return kuduNative;
}

/** Signing out on the phone: stop its notifications for this user. */
export async function forgetThisDevice(): Promise<void> {
  try {
    const token = localStorage.getItem(DEVICE_TOKEN_KEY);
    if (!token) return;
    await fetch("/api/devices", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
    localStorage.removeItem(DEVICE_TOKEN_KEY);
  } catch {
    /* not in the app, or offline: the token is replaced at the next sign-in */
  }
}
