import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  computeWeeklyProductivityReport,
  dispatchWeeklyReportForUser,
  listWeeklyReportLogs,
} from "@/lib/db/gamification-repo";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const tz = auth.user.profile.timezone || "UTC";
  const currentReport = await computeWeeklyProductivityReport(auth.user.id, tz);
  const history = await listWeeklyReportLogs(auth.user.id);

  return NextResponse.json({
    currentReport,
    history,
    weeklyReportEnabled: auth.user.preferences.weeklyReportEnabled !== false,
    weeklyReportDay: auth.user.preferences.weeklyReportDay ?? 0,
    registeredEmail: auth.user.email,
  });
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const res = await dispatchWeeklyReportForUser(auth.user.id, { force: true });
  return NextResponse.json({
    ...res,
    history: await listWeeklyReportLogs(auth.user.id),
    message:
      res.status === "sent"
        ? `Weekly report emailed to ${auth.user.email}.`
        : res.status === "local_preview"
          ? `Report generated for ${auth.user.email} (configure SMTP to send actual email).`
          : res.error || "Unable to send weekly report.",
  });
}
