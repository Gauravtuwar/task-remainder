"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { readResponseJson } from "@/lib/http";

export function ResetPasswordForm({ token }: { token: string | null }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [checkingToken, setCheckingToken] = useState(Boolean(token));
  const [tokenValid, setTokenValid] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    token ? null : "Missing password reset token. Please request a new reset link.",
  );

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`/api/auth/reset-password?token=${encodeURIComponent(token)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const d = await readResponseJson<{
          valid?: boolean;
          error?: string;
        }>(res);
        if (!active) return;
        if (res.ok && d?.valid) {
          setTokenValid(true);
        } else {
          setTokenValid(false);
          setError(d?.error || "This password reset link is invalid or has expired.");
        }
      })
      .catch(() => {
        if (active) setError("Unable to verify reset link. Please try again.");
      })
      .finally(() => {
        if (active) setCheckingToken(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password, confirmPassword }),
      });
      const data = await readResponseJson<{ error?: string; message?: string }>(res);
      if (!res.ok) throw new Error(data?.error || `Could not reset password (${res.status}).`);
      setMessage(
        data?.message ||
          "Your password has been updated. You can now sign in with your new password.",
      );
      setPassword("");
      setConfirmPassword("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Reset failed.");
    } finally {
      setLoading(false);
    }
  };

  if (checkingToken) {
    return (
      <div className="mt-6 flex items-center gap-2 text-sm" style={{ color: "var(--text-secondary)" }}>
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Verifying your reset link...
      </div>
    );
  }

  return (
    <div className="mt-4">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {message ? (
        <div className="space-y-4">
          <div
            role="status"
            className="rounded-xl border px-4 py-3 text-sm font-medium"
            style={{
              backgroundColor: "var(--badge-success-bg)",
              color: "var(--badge-success-text)",
              borderColor: "var(--border-subtle)",
            }}
          >
            {message}
          </div>
          <Link
            href="/login"
            className="flex min-h-[48px] w-full items-center justify-center rounded-xl px-5 py-3 text-base font-semibold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            Sign in with new password
          </Link>
        </div>
      ) : tokenValid ? (
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label htmlFor="reset-pw" className="mb-1 block text-sm font-semibold">
              New Password
            </label>
            <p className="mb-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
              At least 8 characters with uppercase, lowercase, number, and special character.
            </p>
            <div className="relative">
              <input
                id="reset-pw"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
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
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((s) => !s)}
                className="absolute inset-y-0 right-1.5 my-auto flex h-10 w-10 items-center justify-center rounded-lg hover:opacity-80"
              >
                {showPassword ? (
                  <EyeOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Eye className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="reset-confirm" className="mb-1 block text-sm font-semibold">
              Confirm New Password
            </label>
            <input
              id="reset-confirm"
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

          <button
            type="submit"
            disabled={loading}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-base font-semibold disabled:opacity-60"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {loading ? "Updating password..." : "Reset Password"}
          </button>
        </form>
      ) : (
        <div className="mt-4">
          <Link
            href="/forgot-password"
            className="flex min-h-[48px] w-full items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            Request a new reset link
          </Link>
        </div>
      )}
    </div>
  );
}
