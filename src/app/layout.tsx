import type { Metadata, Viewport } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/plus-jakarta-sans/800.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/700.css";
import "./globals.css";
import { SeasonaProvider } from "@/components/SeasonaProvider";
import { getCurrentUserWithStatus } from "@/lib/auth";
import { getServerCapabilities } from "@/lib/capabilities";
import { detectSeasonForDate } from "@/lib/seasons";
import {
  getSiteUrl,
  SITE_DEFAULT_TITLE,
  SITE_DESCRIPTION,
  SITE_NAME,
} from "@/lib/seo";

const googleVerification = process.env.GOOGLE_SITE_VERIFICATION?.trim();

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  applicationName: SITE_NAME,
  title: {
    default: SITE_DEFAULT_TITLE,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "TASKER",
    "daily planner",
    "task manager",
    "habit tracker",
    "seasonal planner",
    "smart reminders",
    "calendar planner",
    "PWA task manager",
  ],
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: SITE_NAME,
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_DEFAULT_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_DEFAULT_TITLE,
    description: SITE_DESCRIPTION,
  },
  ...(googleVerification ? { verification: { google: googleVerification } } : {}),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#3559B8",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const authStatus = await getCurrentUserWithStatus({ touchActivity: false });
  const user = authStatus.user;
  const initialCapabilities = getServerCapabilities();
  const initialSeason =
    user?.preferences.themeMode === "manual"
      ? user.preferences.manualSeason
      : detectSeasonForDate(
          new Date(),
          user?.preferences.seasonCalendar || "auto",
          user?.profile.timezone || "Asia/Kolkata",
        );

  return (
    <html
      lang="en"
      data-season={initialSeason}
      data-easy-mode={user?.preferences.easyMode ? "true" : "false"}
      data-contrast={user?.preferences.highContrast ? "high" : "normal"}
      data-font-scale={user?.preferences.fontScale || "medium"}
      data-reduced-motion={user?.preferences.reducedMotion ? "true" : "false"}
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col">
        <a
          href="#main-content"
          className="visually-hidden fixed top-3 left-3 z-[100] rounded-lg px-4 py-2 text-sm font-semibold shadow-lg"
          style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
        >
          Skip to main content
        </a>
        <SeasonaProvider
          initialUser={user}
          initialSeason={initialSeason}
          initialCapabilities={initialCapabilities}
          initialSessionExpired={authStatus.expired}
        >
          {children}
        </SeasonaProvider>
      </body>
    </html>
  );
}
