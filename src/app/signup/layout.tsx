import type { Metadata } from "next";
import { NOINDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Create Account",
  description: "Create a new TASKER account.",
  robots: NOINDEX_ROBOTS,
};

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
