import type { Metadata } from "next";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import { OfflineClient } from "@/components/OfflineClient";

export const metadata: Metadata = {
  title: "Offline",
  description: "TASKER is currently offline. Reconnect to sync your tasks and schedule securely.",
  robots: NOINDEX_ROBOTS,
};

export default function OfflinePage() {
  return <OfflineClient />;
}
