"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, MailCheck } from "lucide-react";
import { SeasonaBrand } from "@/components/SeasonaBrand";
import { useSeasona } from "@/components/SeasonaProvider";
import { readResponseJson } from "@/lib/http";

function VerifyEmailInner() {
  const params = useSearchParams();
  const token = params.get("token");
  const queryStatus = params.get("status");
  const queryReason = params.get("reason");
  const queryEmail = params.get("email") || "";
  const { user, refreshUser } = useSeasona();

  const [status, setStatus] = useState<"idle" | "verifying" | "verified" | "error">(
    queryStatus === "verified"
      ? "verified"
      : queryStatus === "error"
        ? "error"
        : token
          ? "verifying"
          : "idle",
  );
  const [message, setMessage] = useState<string>(
    queryStatus === "verified"
      ? "Your account is now active."
      : queryStatus === "error"
        ? queryReason || "This verification link is invalid, expired, or has already been used."
        : "",
  );
  const [resendEmail, setResendEmail] = useState<string>(queryEmail);
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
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
        const d = await readResponseJson<{ message?: string; error?: string }>(res);
        if (!res.ok) throw new Error(d?.error || "Verification failed.");
        if (!active) return;
        setStatus("verified");
        setMessage("Your account is now active.");
        await refreshUser();
      })
      .catch((err: unknown) => {
        if (!active) return;
        setStatus("error");
        setMessage(
          err instanceof Error
            ? err.message
            : "This verification link is invalid, expired, or has already been used.",
        );
      });
    return () => {
      active = false;
    };
  }, [token, refreshUser]);

  const handleResend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setResending(true);
    setResendNotice(null);
    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          resendEmail.trim() ? { email: resendEmail.trim() } : {},
        ),
      });
      const d = await readResponseJson<{
        message?: string;
        error?: string;
        emailDelivery?: { previewUrl?: string };
      }>(res);
      if (!res.ok) {
        setResendNotice(d?.error || "Unable to send verification link.");
      } else {
        setResendNotice(
          d?.message || "If an unverified account matches this email, a new verification link has been sent.",
        );
        if (d?.emailDelivery?.previewUrl) {
          setPreviewUrl(d.emailDelivery.previewUrl);
        }
      }
    } catch {
      setResendNotice("Network error while sending verification email.");
    } finally {
      setResending(false);
    }
  };

  const isVerified = status === "verified" || Boolean(user?.emailVerified && status !== "error");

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
            style={{
              backgroundColor:
                status === "error"
                  ? "#fef2f2"
                  : isVerified
                    ? "var(--badge-success-bg)"
                    : "var(--accent-soft)",
              color:
                status === "error"
                  ? "#dc2626"
                  : isVerified
                    ? "var(--badge-success-text)"
                    : "var(--accent)",
            }}
          >
            {status === "verifying" ? (
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
            ) : status === "error" ? (
              <AlertCircle className="h-6 w-6" aria-hidden="true" />
            ) : isVerified ? (
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            ) : (
              <MailCheck className="h-6 w-6" aria-hidden="true" />
            )}
          </div>

          <h1 className="mt-4 text-2xl font-bold">
            {status === "verifying"
              ? "Verifying your email..."
              : status === "error"
                ? "Verification link invalid or expired"
                : isVerified
                  ? "Email verified successfully"
                  : "Verify Your Email Address"}
          </h1>

          <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
            {status === "verifying"
              ? "Please wait while we verify your TASKER account."
              : message ||
                (isVerified
                  ? "Your account is now active."
                  : "Enter your email address below to request a new 24-hour verification email.")}
          </p>

          {resendNotice && (
            <div
              className="mt-4 rounded-xl border px-4 py-3 text-sm font-medium"
              style={{
                backgroundColor: "var(--accent-soft)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              {resendNotice}
            </div>
          )}

          {previewUrl && (
            <div
              className="mt-4 rounded-xl border p-3 text-xs"
              style={{
                backgroundColor: "var(--accent-soft)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <p className="font-semibold">Local Verification Link:</p>
              <a
                href={previewUrl}
                className="mt-1 block break-all font-bold underline"
                style={{ color: "var(--accent)" }}
              >
                {previewUrl}
              </a>
            </div>
          )}

          {!isVerified && status !== "verifying" && (
            <form onSubmit={handleResend} className="mt-5 space-y-3">
              {!user && (
                <div>
                  <label htmlFor="resend-email" className="mb-1 block text-xs font-semibold">
                    Email address
                  </label>
                  <input
                    id="resend-email"
                    type="email"
                    required
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="min-h-[46px] w-full rounded-xl border px-3.5 py-2 text-sm"
                    style={{
                      borderColor: "var(--border-strong)",
                      backgroundColor: "var(--bg-surface)",
                    }}
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={resending}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-60"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                {resending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {resending ? "Sending..." : "Resend Verification Email"}
              </button>
            </form>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            {isVerified ? (
              <Link
                href={user ? "/dashboard" : "/login"}
                className="inline-flex min-h-[46px] w-full items-center justify-center rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                {user ? "Go to Dashboard" : "Continue to Login"}
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex min-h-[46px] items-center rounded-xl border px-5 py-2.5 text-sm font-semibold"
                style={{ borderColor: "var(--border-strong)" }}
              >
                Continue to Login
              </Link>
            )}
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
