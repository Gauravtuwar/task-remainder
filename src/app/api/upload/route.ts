import crypto from "node:crypto";
import path from "node:path";
import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  ALLOWED_ATTACHMENT_EXTS,
  getContentTypeForExtension,
  MAX_ATTACHMENT_BYTES,
  saveUserAttachment,
  StorageConfigError,
} from "@/lib/storage";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");

  if (!(file instanceof File)) {
    return jsonError("Please attach a valid file.", 400);
  }

  if (file.size > MAX_ATTACHMENT_BYTES) {
    return jsonError("Attachments must be 5 MB or smaller.", 400);
  }

  const ext = path.extname(file.name).toLowerCase();
  if (!ALLOWED_ATTACHMENT_EXTS.has(ext)) {
    return jsonError("Allowed file types: PNG, JPG, WEBP, PDF, TXT, MD.", 400);
  }

  const bytes = await file.arrayBuffer();
  const storedName = `${crypto.randomUUID()}${ext}`;
  const contentType = file.type || getContentTypeForExtension(ext);

  try {
    await saveUserAttachment({
      userId: auth.user.id,
      storedName,
      buffer: Buffer.from(bytes),
      contentType,
    });
  } catch (err) {
    const status = err instanceof StorageConfigError ? 503 : 502;
    const msg = err instanceof Error ? err.message : "Upload failed.";
    return jsonError(msg, status);
  }

  return NextResponse.json({
    attachmentName: file.name.slice(0, 140),
    attachmentUrl: `/api/attachments/${encodeURIComponent(storedName)}`,
    attachmentSize: file.size,
    attachmentType: contentType,
  });
}
