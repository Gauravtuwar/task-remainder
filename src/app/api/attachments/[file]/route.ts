import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { readUserAttachment, StorageConfigError } from "@/lib/storage";

export async function GET(
  request: Request,
  context: { params: Promise<{ file: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const { file } = await context.params;
  let attachment: Awaited<ReturnType<typeof readUserAttachment>> = null;
  try {
    attachment = await readUserAttachment({
      userId: auth.user.id,
      fileName: file,
    });
  } catch (err) {
    if (err instanceof StorageConfigError) {
      return jsonError(err.message, 503);
    }
    throw err;
  }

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
