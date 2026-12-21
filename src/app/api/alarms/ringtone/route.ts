import crypto from "node:crypto";
import path from "node:path";
import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  ALLOWED_RINGTONE_EXTS,
  getContentTypeForExtension,
  isValidUploadedFileContent,
  MAX_ATTACHMENT_BYTES,
  saveUserAttachment,
  StorageConfigError,
} from "@/lib/storage";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonError("Expected multipart audio upload.", 400);
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return jsonError("Please choose an audio file (.mp3, .wav, .m4a, .aac, or .ogg).", 400);
  }

  if (file.size === 0 || file.size > MAX_ATTACHMENT_BYTES) {
    return jsonError("Ringtone audio must be between 1 byte and 5 MB.", 400);
  }

  const ext = path.extname(file.name).toLowerCase();
  if (!ALLOWED_RINGTONE_EXTS.has(ext)) {
    return jsonError(
      "Unsupported audio format. Please upload .mp3, .wav, .m4a, .aac, or .ogg.",
      400,
    );
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  if (!isValidUploadedFileContent(ext, bytes)) {
    return jsonError("The uploaded file contents do not match a supported audio format.", 400);
  }
  const storedName = `ringtone-${crypto.randomUUID()}${ext}`;
  const canonicalType = getContentTypeForExtension(ext);

  try {
    await saveUserAttachment({
      userId: auth.user.id,
      storedName,
      buffer: bytes,
      contentType: canonicalType,
    });

    return NextResponse.json({
      fileName: file.name,
      fileUrl: `/api/attachments/${encodeURIComponent(storedName)}`,
      fileSize: file.size,
      fileType: canonicalType,
    });
  } catch (err) {
    if (err instanceof StorageConfigError) {
      return jsonError(err.message, 503);
    }
    const msg = err instanceof Error ? err.message : "Ringtone upload failed";
    console.error(`[TASKER Ringtone Upload Error] ${msg}`);
    return jsonError("Unable to store custom ringtone right now.", 500);
  }
}
