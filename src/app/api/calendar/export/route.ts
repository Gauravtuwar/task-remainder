import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/api-helpers";
import { exportUserData } from "@/lib/db/repository";
import { buildIcsCalendar } from "@/lib/ics";

function escapeCsv(val: unknown): string {
  let s = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const format = (url.searchParams.get("format") || "json").toLowerCase();
  const data = await exportUserData(auth.user.id);

  if (format === "ics") {
    const ics = buildIcsCalendar(data.tasks, `${auth.user.profile.fullName}'s TASKER`);
    return new NextResponse(ics, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'attachment; filename="seasona-calendar.ics"',
      },
    });
  }

  if (format === "csv") {
    const headers = [
      "ID",
      "Title",
      "Category",
      "Priority",
      "Status",
      "Date",
      "Start Time",
      "End Time",
      "Time Zone",
      "Description",
    ];
    const rows = data.tasks.map((t) =>
      [
        t.id,
        t.title,
        t.categoryName,
        t.priority,
        t.status,
        t.scheduledDate,
        t.startTime || "",
        t.endTime || "",
        t.timezone,
        t.description,
      ]
        .map(escapeCsv)
        .join(","),
    );
    const csv = [headers.join(","), ...rows].join("\r\n");
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="seasona-tasks.csv"',
      },
    });
  }

  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="seasona-backup.json"',
    },
  });
}
