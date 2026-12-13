import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/api-helpers";
import { readUserAttachment } from "@/lib/storage";

export async function GET(
  request: Request,
  context: { params: Promise<{ file: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const { file } = await context.params;
  const attachment = await readUserAttachment({
    userId: auth.user.id,
    fileName: file,
  });

  if (!attachment) {
    return new NextResponse("Not found.", { status: 404 });
  }

  return new NextResponse(new Uint8Array(attachment.buffer), {
    headers: {
      "Content-Type": attachment.contentType,
      "Content-Disposition": `inline; filename="${attachment.safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
