import crypto from "node:crypto";
import path from "node:path";
import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  ALLOWED_ATTACHMENT_EXTS,
  getContentTypeForExtension,
  isValidUploadedFileContent,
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

  if (file.size === 0 || file.size > MAX_ATTACHMENT_BYTES) {
    return jsonError("Attachments must be between 1 byte and 5 MB.", 400);
  }

  const ext = path.extname(file.name).toLowerCase();
  if (!ALLOWED_ATTACHMENT_EXTS.has(ext)) {
    return jsonError("Allowed file types: PNG, JPG, WEBP, PDF, TXT, MD.", 400);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!isValidUploadedFileContent(ext, buffer)) {
    return jsonError("The uploaded file contents do not match the selected file type.", 400);
  }

  const storedName = `${crypto.randomUUID()}${ext}`;
  const contentType = getContentTypeForExtension(ext);

  try {
    await saveUserAttachment({
      userId: auth.user.id,
      storedName,
      buffer,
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
