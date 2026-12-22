"use client";

import React, { useEffect } from "react";

export default function GlobalErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[TASKER Global Error]", error?.digest || "root-render-error");
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          backgroundColor: "#f4f6fb",
          color: "#111827",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
          padding: "24px",
        }}
      >
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", width: "100%" }}>
        <div
          role="alert"
          style={{
            maxWidth: "420px",
            width: "100%",
            backgroundColor: "#ffffff",
            border: "1px solid #e5e7eb",
            borderRadius: "24px",
            padding: "28px",
            textAlign: "center",
            boxShadow: "0 12px 30px rgba(15, 23, 42, 0.08)",
          }}
        >
          <h1 style={{ fontSize: "20px", fontWeight: 800, margin: "0 0 8px 0" }}>
            TASKER encountered an issue
          </h1>
          <p style={{ fontSize: "14px", color: "#4b5563", margin: "0 0 20px 0", lineHeight: 1.5 }}>
            Your saved tasks and account data remain safe. Reload to continue.
          </p>
          <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                backgroundColor: "#3559b8",
                color: "#ffffff",
                border: "none",
                borderRadius: "12px",
                padding: "10px 18px",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Reload TASKER
            </button>
          </div>
        </div>
        </div>
        <div
          data-developer-credit="true"
          style={{
            width: "100%",
            textAlign: "center",
            fontSize: "11px",
            lineHeight: 1.5,
            color: "#566380",
            paddingTop: "16px",
          }}
        >
          <p style={{ margin: 0 }} suppressHydrationWarning>
            Developed by Gaurav Tuwar © {new Date().getFullYear()}
          </p>
        </div>
      </body>
    </html>
  );
}
