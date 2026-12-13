import React from "react";
import Link from "next/link";

export function SeasonaBrand({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="inline-flex min-w-0 max-w-full items-center gap-2.5 group">
      <svg
        width="34"
        height="34"
        viewBox="0 0 36 36"
        fill="none"
        aria-hidden="true"
        className="shrink-0 transition-transform group-hover:scale-105"
      >
        <rect width="36" height="36" rx="10" fill="var(--accent)" />
        <path
          d="M18 7C21 11.5 24 14 24 18C24 21.3 21.3 24 18 24C14.7 24 12 21.3 12 18C12 14 15 11.5 18 7Z"
          fill="#FFF4E0"
          fillOpacity="0.95"
        />
        <path
          d="M7 18C11.5 15 14 12 18 12C21.3 12 24 14.7 24 18C24 21.3 21.3 24 18 24C14 24 11.5 21 7 18Z"
          fill="#CFECE7"
          fillOpacity="0.72"
        />
        <circle cx="18" cy="18" r="3" fill="var(--accent)" />
      </svg>
      <div className="min-w-0 leading-tight">
        <span className="block truncate text-base font-extrabold tracking-tight" style={{ fontFamily: "var(--font-display)" }}>
          TASKER
        </span>
        <span className="block truncate text-[10px] font-medium tracking-wide" style={{ color: "var(--text-muted)" }}>
          Plan with purpose. Stay in sync.
        </span>
      </div>
    </Link>
  );
}
