import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { readUserAttachment, StorageConfigError } from "@/lib/storage";

function parseByteRange(
  rangeHeader: string,
  totalLength: number,
): { start: number; end: number } | "invalid" | null {
  const trimmed = rangeHeader.trim();
  if (!trimmed.toLowerCase().startsWith("bytes=")) return null;
  const spec = trimmed.slice(6).split(",")[0]?.trim();
  if (!spec || !spec.includes("-")) return "invalid";

  const [rawStart, rawEnd] = spec.split("-", 2);
  if (!rawStart && !rawEnd) return "invalid";

  if (!rawStart) {
    // Suffix byte range: bytes=-N
    const suffixLen = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return "invalid";
    const start = Math.max(0, totalLength - suffixLen);
    return { start, end: totalLength - 1 };
  }

  const start = Number.parseInt(rawStart, 10);
  if (!Number.isFinite(start) || start < 0 || start >= totalLength) return "invalid";

  const end = rawEnd
    ? Math.min(totalLength - 1, Number.parseInt(rawEnd, 10))
    : totalLength - 1;
  if (!Number.isFinite(end) || end < start) return "invalid";

  return { start, end };
}

async function serveAttachment(
  request: Request,
  context: { params: Promise<{ file: string }> },
  headOnly: boolean,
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

  const totalLength = attachment.buffer.byteLength;
  const isTextLike = attachment.contentType.startsWith("text/");
  const isPdf = attachment.contentType === "application/pdf";
  const baseHeaders: Record<string, string> = {
    "Content-Type": attachment.contentType,
    "Content-Disposition": `${isTextLike ? "attachment" : "inline"}; filename="${attachment.safeName}"`,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": isPdf
      ? "default-src 'none'; object-src 'self'"
      : "default-src 'none'; sandbox",
    "Cache-Control": "private, max-age=3600",
  };

  const rangeHeader = request.headers.get("range");
  if (rangeHeader && totalLength > 0) {
    const parsed = parseByteRange(rangeHeader, totalLength);
    if (parsed === "invalid") {
      return new NextResponse(null, {
        status: 416,
        headers: {
          ...baseHeaders,
          "Content-Range": `bytes */${totalLength}`,
        },
      });
    }
    if (parsed) {
      const { start, end } = parsed;
      const chunk = attachment.buffer.subarray(start, end + 1);
      return new NextResponse(headOnly ? null : new Uint8Array(chunk), {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Range": `bytes ${start}-${end}/${totalLength}`,
          "Content-Length": String(chunk.byteLength),
        },
      });
    }
  }

  return new NextResponse(headOnly ? null : new Uint8Array(attachment.buffer), {
    status: 200,
    headers: {
      ...baseHeaders,
      "Content-Length": String(totalLength),
    },
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ file: string }> },
) {
  return serveAttachment(request, context, false);
}

export async function HEAD(
  request: Request,
  context: { params: Promise<{ file: string }> },
) {
  return serveAttachment(request, context, true);
}
