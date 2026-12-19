import type { Metadata } from "next";
import { NOINDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Log In",
  description: "Sign in to your TASKER account.",
  robots: NOINDEX_ROBOTS,
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
