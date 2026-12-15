"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { ResetPasswordForm } from "@/components/ResetPasswordForm";
import { SeasonaBrand } from "@/components/SeasonaBrand";
import { SeasonBadge } from "@/components/SeasonBadge";
import { useSeasona } from "@/components/SeasonaProvider";
import { readResponseJson } from "@/lib/http";

function ForgotPasswordInner() {
  const params = useSearchParams();
  const token = params.get("token");
  const { activeSeason } = useSeasona();

  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await readResponseJson<{
        error?: string;
        message?: string;
      }>(res);
      if (!res.ok) throw new Error(data?.error || `Request failed (${res.status}).`);
      setMessage(
        data?.message ||
          "If an account exists for this email address, password reset instructions have been sent.",
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not request reset.");
    } finally {
      setLoading(false);
    }
  };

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
          <h1 className="text-2xl font-bold">
            {token ? "Choose a new password" : "Reset your password"}
          </h1>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            {token
              ? "Enter a strong new password for your TASKER account."
              : "Enter your account email and we will send you a password reset link."}
          </p>

          {token ? (
            <ResetPasswordForm token={token} />
          ) : (
            <>
              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  {error}
                </div>
              )}

              {message && (
                <div
                  role="status"
                  className="mt-4 rounded-xl border px-4 py-3 text-sm font-medium"
                  style={{
                    backgroundColor: "var(--badge-success-bg)",
                    color: "var(--badge-success-text)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  {message}
                </div>
              )}

              <form onSubmit={handleRequestReset} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="forgot-email" className="mb-1 block text-sm font-semibold">
                    Email address
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="min-h-[48px] w-full rounded-xl border px-3.5 py-2.5 text-base"
                    style={{ borderColor: "var(--border-strong)" }}
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-base font-semibold disabled:opacity-60"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  Send reset link
                </button>
              </form>
            </>
          )}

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

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading password reset...</div>}>
      <ForgotPasswordInner />
    </Suspense>
  );
}
