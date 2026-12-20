import React from "react";
import Link from "next/link";
import Image from "next/image";

export function SeasonaBrand({
  href = "/",
  compactOnMobile = false,
}: {
  href?: string;
  compactOnMobile?: boolean;
}) {
  return (
    <Link href={href} className="inline-flex min-w-0 max-w-full items-center gap-2 sm:gap-2.5 group">
      <Image
        src="/logo.png"
        alt=""
        width={34}
        height={34}
        priority
        unoptimized
        aria-hidden="true"
        className="h-[30px] w-[30px] shrink-0 object-contain transition-transform group-hover:scale-105 sm:h-[34px] sm:w-[34px]"
      />
      <div className="min-w-0 leading-tight">
        <span className="block truncate text-[15px] font-extrabold tracking-tight sm:text-base" style={{ fontFamily: "var(--font-display)" }}>
          TASKER
        </span>
        <span
          className={`${compactOnMobile ? "hidden sm:block" : "block"} truncate text-[10px] font-medium tracking-wide`}
          style={{ color: "var(--text-muted)" }}
        >
          Plan with purpose. Stay in sync.
        </span>
      </div>
    </Link>
  );
}
