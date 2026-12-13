"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, MailCheck } from "lucide-react";
import { SeasonaBrand } from "@/components/SeasonaBrand";
import { useSeasona } from "@/components/SeasonaProvider";

function VerifyEmailInner() {
  const params = useSearchParams();
  const token = params.get("token");
  const { user, refreshUser } = useSeasona();
  const [status, setStatus] = useState<"idle" | "verifying" | "verified" | "error">("idle");
  const [message, setMessage] = useState<string>("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const d = (await res.json()) as { message?: string; error?: string };
        if (!res.ok) throw new Error(d.error || "Verification failed");
        if (!active) return;
        setStatus("verified");
        setMessage(d.message || "Email verified.");
        await refreshUser();
      })
      .catch((err: unknown) => {
        if (!active) return;
        setStatus("error");
        setMessage(err instanceof Error ? err.message : "Invalid or expired verification link.");
      });
    return () => {
      active = false;
    };
  }, [token, refreshUser]);

  const handleResend = async () => {
    setStatus("verifying");
    const res = await fetch("/api/auth/verify-email", { method: "PUT" });
    const d = (await res.json()) as {
      message?: string;
      error?: string;
      emailDelivery?: { previewUrl?: string };
    };
    if (res.ok) {
      setStatus("idle");
      setMessage(d.message || "Verification link sent.");
      if (d.emailDelivery?.previewUrl) setPreviewUrl(d.emailDelivery.previewUrl);
    } else {
      setStatus("error");
      setMessage(d.error || "Unable to send verification link.");
    }
  };

  return (
    <div className="relative z-10 flex min-h-screen flex-col justify-center px-4 py-10 sm:px-6">
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-md">
        <div className="mb-6">
          <SeasonaBrand href="/" />
        </div>
        <div
          className="rounded-3xl border p-7 sm:p-8"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-elevated)",
          }}
        >
          <div
            className="flex h-12 w-12 items-center justify-center rounded-2xl"
            style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
          >
            {status === "verified" || user?.emailVerified ? (
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            ) : (
              <MailCheck className="h-6 w-6" aria-hidden="true" />
            )}
          </div>

          <h1 className="mt-4 text-2xl font-bold">
            {status === "verified" || user?.emailVerified
              ? "Email Verified"
              : "Verify Your Email Address"}
          </h1>

          <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
            {message ||
              (user?.emailVerified
                ? `Your email (${user.email}) is verified and ready.`
                : "Verify your email address to protect your account and enable password recovery.")}
          </p>

          {previewUrl && (
            <div className="mt-4 rounded-xl border p-3 text-xs" style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--border-subtle)" }}>
              <p className="font-semibold">Local Verification Link:</p>
              <a href={previewUrl} className="mt-1 block break-all font-bold underline" style={{ color: "var(--accent)" }}>
                {previewUrl}
              </a>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            {user && !user.emailVerified && status !== "verified" && (
              <button
                type="button"
                onClick={handleResend}
                className="min-h-[46px] rounded-xl px-5 py-2.5 text-sm font-semibold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                Resend Verification Link
              </button>
            )}
            <Link
              href={user ? "/dashboard" : "/login"}
              className="inline-flex min-h-[46px] items-center rounded-xl border px-5 py-2.5 text-sm font-semibold"
              style={{ borderColor: "var(--border-strong)" }}
            >
              {user ? "Go to Dashboard" : "Back to Log in"}
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Checking verification token...</div>}>
      <VerifyEmailInner />
    </Suspense>
  );
}
