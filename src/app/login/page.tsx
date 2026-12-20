"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { SeasonaBrand } from "@/components/SeasonaBrand";
import { SeasonBadge } from "@/components/SeasonBadge";
import { useSeasona } from "@/components/SeasonaProvider";
import { readResponseJson } from "@/lib/http";
import { sanitizePostLoginRedirect } from "@/lib/seo";

function LoginFormInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { activeSeason, refreshUser, capabilities, t } = useSeasona();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    const paramError = params.get("error");
    if (paramError) return paramError;
    if (params.get("reason") === "session_expired") {
      return "Your session expired due to inactivity or the 15-day maximum session limit. Please log in again.";
    }
    return null;
  });
  const [needsVerification, setNeedsVerification] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [resendSuccess, setResendSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNeedsVerification(false);
    setResendSuccess(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, rememberMe }),
      });
      const data = await readResponseJson<{
        error?: string;
        requiresEmailVerification?: boolean;
      }>(res);
      if (!res.ok) {
        if (data?.requiresEmailVerification) {
          setNeedsVerification(true);
        }
        throw new Error(data?.error || `Sign in failed (${res.status}).`);
      }
      await refreshUser();
      router.push(sanitizePostLoginRedirect(params.get("next")));
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!email.trim()) return;
    setResendingVerification(true);
    setResendSuccess(null);
    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await readResponseJson<{ message?: string; error?: string }>(res);
      if (!res.ok) {
        setError(data?.error || "Unable to resend verification email.");
      } else {
        setResendSuccess(
          data?.message || "Verification email sent! Please check your inbox.",
        );
      }
    } catch {
      setError("Network error while sending verification email.");
    } finally {
      setResendingVerification(false);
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
          <h1 className="text-2xl font-bold">{t("auth.welcomeBack")}</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            {t("auth.signInSubtitle")}
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
            >
              <p>{error}</p>
              {needsVerification && (
                <button
                  type="button"
                  disabled={resendingVerification}
                  onClick={handleResendVerification}
                  className="mt-2 inline-flex items-center gap-1.5 font-bold underline disabled:opacity-60"
                >
                  {resendingVerification
                    ? "Sending verification email..."
                    : "Resend verification email"}
                </button>
              )}
            </div>
          )}

          {resendSuccess && (
            <div
              role="status"
              className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
            >
              {resendSuccess}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="login-email" className="mb-1 block text-sm font-semibold">
                {t("auth.emailLabel")}
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="username"
                spellCheck={false}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="min-h-[48px] w-full rounded-xl border px-3.5 py-2.5 text-base"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="login-password" className="text-sm font-semibold">
                  {t("auth.passwordLabel")}
                </label>
                <Link
                  href="/forgot-password"
                  className="text-xs font-semibold hover:underline"
                  style={{ color: "var(--accent)" }}
                >
                  {t("auth.forgotPassword")}
                </Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-[48px] w-full rounded-xl border px-3.5 py-2.5 pr-12 text-base"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                />
                <button
                  type="button"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute inset-y-0 right-1.5 my-auto flex h-10 w-10 items-center justify-center rounded-lg hover:opacity-80"
                >
                  {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded"
                  style={{ accentColor: "var(--accent)" }}
                />
                {t("auth.rememberMe")}
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-base font-semibold shadow-sm disabled:opacity-60"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {loading ? t("auth.loggingInBtn") : t("auth.loginBtn")}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1" style={{ backgroundColor: "var(--border-subtle)" }} />
            <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              {t("auth.orDivider")}
            </span>
            <div className="h-px flex-1" style={{ backgroundColor: "var(--border-subtle)" }} />
          </div>

          <a
            href="/api/auth/google?from=login"
            className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors hover:opacity-90"
            style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.54-5.17 3.54-8.97z" />
              <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96h-4.01v3.14C3.515 21.3 7.565 24 12.255 24z" />
              <path fill="#FBBC05" d="M5.535 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62h-4.01a11.99 11.99 0 0 0 0 10.76l4.01-3.14z" />
              <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0 7.565 0 3.515 2.7 1.525 6.62l4.01 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
            </svg>
            {t("auth.continueGoogle")}
          </a>
          {!capabilities.googleOAuthConfigured && (
            <p className="mt-2 text-center text-xs" style={{ color: "var(--text-muted)" }}>
              Google OAuth requires <code>GOOGLE_CLIENT_ID</code> &amp; <code>GOOGLE_CLIENT_SECRET</code> (or Supabase Google Auth) in environment config.
            </p>
          )}

          <p className="mt-6 text-center text-sm" style={{ color: "var(--text-secondary)" }}>
            {t("auth.noAccount")}{" "}
            <Link href="/signup" className="font-bold underline" style={{ color: "var(--accent)" }}>
              {t("auth.createAccountLink")}
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading sign in...</div>}>
      <LoginFormInner />
    </Suspense>
  );
}
