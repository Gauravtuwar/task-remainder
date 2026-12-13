"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ResetPasswordForm } from "@/components/ResetPasswordForm";
import { SeasonaBrand } from "@/components/SeasonaBrand";
import { SeasonBadge } from "@/components/SeasonBadge";
import { useSeasona } from "@/components/SeasonaProvider";

function ResetPasswordInner() {
  const params = useSearchParams();
  const token = params.get("token");
  const { activeSeason } = useSeasona();

  return (
    <div className="relative z-10 flex min-h-screen flex-col justify-center px-4 py-10 sm:px-6">
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <SeasonaBrand href="/" />
          <SeasonBadge season={activeSeason} />
        </div>

        <div
          className="rounded-3xl border p-7 sm:p-8"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-elevated)",
          }}
        >
          <h1 className="text-2xl font-bold">Choose a new password</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Enter a strong new password for your TASKER account.
          </p>

          <ResetPasswordForm token={token} />

          <p className="mt-6 text-center text-sm">
            <Link href="/login" className="font-bold underline" style={{ color: "var(--accent)" }}>
              &larr; Back to Log in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading password reset...</div>}>
      <ResetPasswordInner />
    </Suspense>
  );
}
