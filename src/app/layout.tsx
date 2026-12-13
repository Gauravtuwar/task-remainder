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
import { getCurrentUser } from "@/lib/auth";
import { detectSeasonForDate } from "@/lib/seasons";

export const metadata: Metadata = {
  title: {
    default: "TASKER — Plan with purpose. Stay in sync. Make every day count.",
    template: "%s | TASKER",
  },
  description:
    "A calm, adaptive seasonal daily planner and life management platform designed for every age.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "TASKER",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#3559B8",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUser();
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
        <SeasonaProvider initialUser={user} initialSeason={initialSeason}>
          {children}
        </SeasonaProvider>
      </body>
    </html>
  );
}
