import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Kudu Systems mobile app.
 *
 * The app is a native shell (Capacitor) around the hosted Kudu web app, so every
 * change deployed to Vercel reaches the phones at once, with no new store release.
 * The native side adds what a website can't do on its own: push notifications,
 * native printing / PDF of quotes, job cards and invoices, the camera for job-card
 * photos, and a built-in "no connection" screen.
 *
 * KUDU_APP_URL is the live web address, e.g. https://crm.kudusystems.co.za
 * (set it before `npx cap sync`; the GitHub build workflow takes it from the
 * repository variable of the same name).
 */
const appUrl = (process.env.KUDU_APP_URL || "https://kudu-systems.vercel.app").replace(/\/+$/, "");
const host = new URL(appUrl).host;

const config: CapacitorConfig = {
  // The store identity. It can never change once the app is on a store.
  appId: process.env.KUDU_APP_ID || "za.co.kudusystems.crm",
  appName: "Kudu Systems",
  webDir: "www",
  // Lets the web app tell it is inside the native app (hides Google sign-in, turns on push).
  appendUserAgent: "KuduApp/1.0",
  backgroundColor: "#1f2530",
  server: {
    url: appUrl,
    // Shown when the site can't be reached (no signal on first start, site down).
    errorPath: "index.html",
    allowNavigation: [host],
    cleartext: false,
  },
  ios: {
    // iOS keeps the page clear of the status bar and home indicator itself.
    contentInset: "automatic",
    // Needed for the offline service worker inside the iOS app (WKAppBoundDomains in Info.plist).
    limitsNavigationsToAppBoundDomains: true,
    backgroundColor: "#1f2530",
  },
  android: {
    allowMixedContent: false,
    backgroundColor: "#1f2530",
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: "#ffffff",
      showSpinner: false,
    },
    SystemBars: {
      insetsHandling: "css",
      // Light icons on the dark charcoal bar.
      style: "DARK",
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
