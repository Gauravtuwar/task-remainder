"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Eye, EyeOff, Loader2 } from "lucide-react";
import { SeasonaBrand } from "@/components/SeasonaBrand";
import { SeasonBadge } from "@/components/SeasonBadge";
import { useSeasona } from "@/components/SeasonaProvider";
import { readResponseJson } from "@/lib/http";

function getPasswordStrength(pw: string): { score: number; labelKey: "auth.pwWeak" | "auth.pwGood" | "auth.pwStrong"; color: string } {
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw)) score += 1;
  if (/[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[\W_]/.test(pw)) score += 1;

  if (score <= 2) return { score, labelKey: "auth.pwWeak", color: "#dc2626" };
  if (score <= 4) return { score, labelKey: "auth.pwGood", color: "#d97706" };
  return { score, labelKey: "auth.pwStrong", color: "#15803d" };
}

function SignupFormInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { activeSeason, refreshUser, capabilities, t } = useSeasona();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(params.get("error"));
  const [verificationSent, setVerificationSent] = useState(false);
  const [verificationPreview, setVerificationPreview] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  const strength = useMemo(() => getPasswordStrength(password), [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      setLoading(false);
      return;
    }

    const detectedTz =
      typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
        : "UTC";

    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          password,
          confirmPassword,
          acceptTerms,
          timezone: detectedTz,
        }),
      });
      const data = await readResponseJson<{
        error?: string;
        requiresEmailVerification?: boolean;
        emailDelivery?: { deliveredVia: string; previewUrl?: string };
      }>(res);
      if (!res.ok) {
        if (data?.requiresEmailVerification) {
          setVerificationSent(true);
          setResendMessage(data.error || "Please try resending the verification email.");
          return;
        }
        throw new Error(data?.error || `Could not create account (${res.status}).`);
      }

      if (data?.requiresEmailVerification) {
        setVerificationSent(true);
        if (data.emailDelivery?.previewUrl) {
          setVerificationPreview(data.emailDelivery.previewUrl);
        }
      } else {
        await refreshUser();
        router.push("/dashboard");
        router.refresh();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Signup failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setResendMessage(null);
    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await readResponseJson<{
        message?: string;
        error?: string;
        emailDelivery?: { previewUrl?: string };
      }>(res);
      if (!res.ok) {
        setResendMessage(data?.error || "Unable to resend verification email.");
      } else {
        setResendMessage(
          data?.message || "A new verification email has been sent to your inbox.",
        );
        if (data?.emailDelivery?.previewUrl) {
          setVerificationPreview(data.emailDelivery.previewUrl);
        }
      }
    } catch {
      setResendMessage("Network error while resending verification email.");
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="relative z-10 flex min-h-screen flex-col justify-center px-4 py-8 sm:px-6 sm:py-10">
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
          {verificationSent || verificationPreview ? (
            <div className="space-y-4">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-2xl"
                style={{ backgroundColor: "var(--badge-success-bg)", color: "var(--badge-success-text)" }}
              >
                <Check className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="text-2xl font-bold">Verify your email to continue</h1>
              <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                {verificationPreview
                  ? "Your account has been created. Because SMTP email is not configured on this local server, click the verification link below to activate your account:"
                  : `We sent a verification email to ${email}. Click the "Verify My Email" button inside that email (valid for 24 hours) to activate your account before logging in.`}
              </p>
              {resendMessage && (
                <div
                  role="status"
                  className="rounded-xl border px-3.5 py-2.5 text-xs font-medium"
                  style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--border-subtle)" }}
                >
                  {resendMessage}
                </div>
              )}
              {verificationPreview && (
                <a
                  href={verificationPreview}
                  className="block break-all rounded-xl border p-3 text-xs font-semibold underline"
                  style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--border-subtle)", color: "var(--accent)" }}
                >
                  {verificationPreview}
                </a>
              )}
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  disabled={resending}
                  onClick={handleResend}
                  className="min-h-[48px] flex-1 rounded-xl border px-4 py-3 text-sm font-semibold disabled:opacity-60"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  {resending ? "Resending..." : "Resend verification email"}
                </button>
                <Link
                  href="/login"
                  className="flex min-h-[48px] flex-1 items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                >
                  Continue to Login
                </Link>
              </div>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-bold">{t("auth.createAccountTitle")}</h1>
              <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
                {t("auth.createAccountSubtitle")}
              </p>

              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="signup-name" className="mb-1 block text-sm font-semibold">
                    {t("auth.fullNameLabel")}
                  </label>
                  <input
                    id="signup-name"
                    name="fullName"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g., Aarav Sharma"
                    className="min-h-[48px] w-full rounded-xl border px-3.5 py-2.5 text-base"
                    style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                  />
                </div>

                <div>
                  <label htmlFor="signup-email" className="mb-1 block text-sm font-semibold">
                    {t("auth.emailLabel")}
                  </label>
                  <input
                    id="signup-email"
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
                  <label htmlFor="signup-password" className="mb-1 block text-sm font-semibold">
                    {t("auth.passwordLabel")}
                  </label>
                  <p id="pw-rules" className="mb-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
                    At least 8 characters with uppercase, lowercase, number, and special character.
                  </p>
                  <div className="relative">
                    <input
                      id="signup-password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      aria-describedby="pw-rules"
                      minLength={8}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="min-h-[48px] w-full rounded-xl border px-3.5 py-2.5 pr-12 text-base"
                      style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                    />
                    <button
                      type="button"
                      aria-pressed={showPassword}
                      aria-label={showPassword ? t("auth.hidePasswordAria") : t("auth.showPasswordAria")}
                      onClick={() => setShowPassword((s) => !s)}
                      className="absolute inset-y-0 right-1.5 my-auto flex h-10 w-10 items-center justify-center rounded-lg hover:opacity-80"
                    >
                      {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
                    </button>
                  </div>

                  {password.length > 0 && (
                    <div className="mt-2">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>{t("auth.passwordStrength")}</span>
                        <span style={{ color: strength.color }}>{t(strength.labelKey)}</span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full transition-all"
                          style={{
                            width: `${(strength.score / 5) * 100}%`,
                            backgroundColor: strength.color,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="signup-confirm" className="mb-1 block text-sm font-semibold">
                    {t("auth.confirmPasswordLabel")}
                  </label>
                  <input
                    id="signup-confirm"
                    name="confirmPassword"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="min-h-[48px] w-full rounded-xl border px-3.5 py-2.5 text-base"
                    style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                  />
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed">
                  <input
                    type="checkbox"
                    checked={acceptTerms}
                    onChange={(e) => setAcceptTerms(e.target.checked)}
                    required
                    className="mt-0.5 h-4 w-4 rounded"
                    style={{ accentColor: "var(--accent)" }}
                  />
                  <span>
                    {t("auth.acceptTermsText")}{" "}
                    <Link href="/terms" className="font-semibold underline" style={{ color: "var(--accent)" }}>
                      {t("auth.termsLink")}
                    </Link>{" "}
                    {t("auth.andText")}{" "}
                    <Link href="/privacy" className="font-semibold underline" style={{ color: "var(--accent)" }}>
                      {t("auth.privacyLink")}
                    </Link>
                    .
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-base font-semibold shadow-sm disabled:opacity-60"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                >
                  {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {loading ? t("auth.creatingBtn") : t("auth.createAccountBtn")}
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
                href="/api/auth/google?from=signup"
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
                {t("auth.alreadyHaveAccount")}{" "}
                <Link href="/login" className="font-bold underline" style={{ color: "var(--accent)" }}>
                  {t("landing.logIn")}
                </Link>
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading sign up...</div>}>
      <SignupFormInner />
    </Suspense>
  );
}
