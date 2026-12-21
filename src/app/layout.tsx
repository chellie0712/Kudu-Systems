import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { ServiceWorker } from "@/components/ServiceWorker";
import { NativePrint } from "@/components/NativeApp";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Kudu Systems", template: "%s · Kudu Systems" },
  description: "Kudu Systems CRM & BPA Online System",
  appleWebApp: { capable: true, title: "Kudu", statusBarStyle: "default" },
  icons: { apple: "/icon-192.png" },
};

export const viewport: Viewport = { themeColor: "#9b1530" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Inside the Kudu mobile app (see /mobile): pad the page clear of the phone's status bar and notch. */}
        <script dangerouslySetInnerHTML={{ __html: `if(navigator.userAgent.indexOf("KuduApp")>-1)document.documentElement.classList.add("native-app")` }} />
      </head>
      <body className={`${inter.variable} antialiased`}>
        {children}
        <ServiceWorker />
        <NativePrint />
      </body>
    </html>
  );
}
