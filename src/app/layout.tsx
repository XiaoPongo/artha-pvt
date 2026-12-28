import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { withBasePath } from "@/lib/app/base-path";

export const metadata: Metadata = {
  applicationName: "ARTHA",
  title: { default: "ARTHA — Your money. Your purpose.", template: "%s · ARTHA" },
  description: "A private personal finance operating system that runs on your device: ledger, budgets, goals and an on-device companion, built for India.",
  manifest: withBasePath("/manifest.webmanifest"),
  appleWebApp: { capable: true, title: "ARTHA", statusBarStyle: "black-translucent" },
  icons: {
    icon: [{ url: withBasePath("/icons/icon-192.png"), sizes: "192x192", type: "image/png" }, { url: withBasePath("/icons/icon-512.png"), sizes: "512x512", type: "image/png" }],
    apple: [{ url: withBasePath("/icons/apple-touch-icon.png"), sizes: "180x180", type: "image/png" }]
  },
  formatDetection: { telephone: false }
};

export const viewport: Viewport = {
  themeColor: "#080A09",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN">
      <body className="min-h-dvh bg-bg font-sans text-fg antialiased">{children}</body>
    </html>
  );
}
