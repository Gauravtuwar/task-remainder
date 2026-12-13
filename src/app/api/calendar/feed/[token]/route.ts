import { NextResponse } from "next/server";
import { getUserByIcsFeedToken, listTasks } from "@/lib/db/repository";
import { buildIcsCalendar } from "@/lib/ics";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const cleanToken = token.replace(/\.ics$/i, "");
  const owner = await getUserByIcsFeedToken(cleanToken);
  if (!owner) {
    return new NextResponse("Calendar feed not found.", { status: 404 });
  }

  const tasks = await listTasks(owner.userId, { timezone: owner.timezone });
  const ics = buildIcsCalendar(tasks, "TASKER Schedule");

  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "no-cache, max-age=60",
    },
  });
}
