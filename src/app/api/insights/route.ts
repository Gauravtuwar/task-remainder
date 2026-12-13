import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/api-helpers";
import { getProductivityInsights } from "@/lib/db/repository";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const insights = await getProductivityInsights(
    auth.user.id,
    auth.user.profile.timezone || "UTC",
  );
  return NextResponse.json({ insights });
}
