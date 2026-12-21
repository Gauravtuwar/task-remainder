import fs from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const ATTACHMENT_BUCKET = "tasker-attachments";
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const ALLOWED_ATTACHMENT_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".pdf",
  ".txt",
  ".md",
]);

export class StorageConfigError extends Error {
  constructor(
    message = "Cloud attachment storage is not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in environment settings.",
  ) {
    super(message);
    this.name = "StorageConfigError";
  }
}

export const ALLOWED_RINGTONE_EXTS = new Set([".mp3", ".wav", ".ogg", ".m4a", ".aac"]);

const ALLOWED_READABLE_EXTS = new Set([
  ...ALLOWED_ATTACHMENT_EXTS,
  ...ALLOWED_RINGTONE_EXTS,
]);

const EXT_CONTENT_TYPE_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
};

function cleanEnv(raw: string | undefined): string {
  if (!raw) return "";
  const t = raw.replace(/[\uFEFF\u200B\r\n]/g, "").trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).trim();
  }
  return t;
}

export function isHostedServerless(): boolean {
  return process.env.VERCEL === "1" || process.env.VERCEL_ENV === "production";
}

export function isSupabaseStorageConfigured(): boolean {
  const url = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const serviceKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  return Boolean(url && serviceKey && /^https?:\/\//i.test(url));
}

export function getAttachmentStorageMode(): "supabase" | "local" | "unconfigured" {
  if (isSupabaseStorageConfigured()) return "supabase";
  if (isHostedServerless()) return "unconfigured";
  return "local";
}

let bucketReady = false;

function getStorageAdminClient(): SupabaseClient | null {
  if (!isSupabaseStorageConfigured()) return null;
  return createClient(
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL),
    cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );
}

async function ensurePrivateBucket(supabase: SupabaseClient): Promise<void> {
  if (bucketReady) return;
  const { error } = await supabase.storage.createBucket(ATTACHMENT_BUCKET, {
    public: false,
    fileSizeLimit: MAX_ATTACHMENT_BYTES,
  });
  if (error && !/already exists/i.test(error.message)) {
    throw new Error(`Supabase bucket check failed: ${error.message}`);
  }
  bucketReady = true;
}

export function getContentTypeForExtension(ext: string): string {
  return EXT_CONTENT_TYPE_MAP[ext.toLowerCase()] || "application/octet-stream";
}

export function isValidUploadedFileContent(ext: string, buffer: Buffer): boolean {
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_ATTACHMENT_BYTES) {
    return false;
  }
  const lower = ext.toLowerCase();
  if (lower === ".png") {
    return (
      buffer.byteLength >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (lower === ".jpg" || lower === ".jpeg") {
    return buffer.byteLength >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (lower === ".webp") {
    return (
      buffer.byteLength >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (lower === ".pdf") {
    return buffer.byteLength >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (lower === ".txt" || lower === ".md") {
    // Reject binary payloads containing NUL bytes
    return !buffer.includes(0x00);
  }
  if (lower === ".wav") {
    return (
      buffer.byteLength >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WAVE"
    );
  }
  if (lower === ".ogg") {
    return buffer.byteLength >= 4 && buffer.subarray(0, 4).toString("ascii") === "OggS";
  }
  if (lower === ".m4a") {
    return buffer.byteLength >= 8 && buffer.subarray(4, 8).toString("ascii") === "ftyp";
  }
  if (lower === ".mp3") {
    const id3 = buffer.byteLength >= 3 && buffer.subarray(0, 3).toString("ascii") === "ID3";
    const mpegSync = buffer.byteLength >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
    return id3 || mpegSync;
  }
  if (lower === ".aac") {
    const adts = buffer.byteLength >= 2 && buffer[0] === 0xff && (buffer[1] & 0xf0) === 0xf0;
    const adif = buffer.byteLength >= 4 && buffer.subarray(0, 4).toString("ascii") === "ADIF";
    const mp4 = buffer.byteLength >= 8 && buffer.subarray(4, 8).toString("ascii") === "ftyp";
    return adts || adif || mp4;
  }
  return false;
}

function getLocalUploadDir(userId: string): string {
  if (isHostedServerless()) {
    // Ephemeral /tmp storage must NEVER be used in hosted serverless production
    throw new StorageConfigError();
  }
  const baseDir =
    cleanEnv(process.env.SEASONA_UPLOAD_DIR) ||
    path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "uploads");
  return path.join(/*turbopackIgnore: true*/ baseDir, userId);
}

export async function saveUserAttachment(params: {
  userId: string;
  storedName: string;
  buffer: Buffer;
  contentType: string;
}): Promise<{ provider: "supabase" | "local" }> {
  const safeName = path.basename(params.storedName);
  const supabase = getStorageAdminClient();

  if (supabase) {
    await ensurePrivateBucket(supabase);
    const objectPath = `${params.userId}/${safeName}`;
    const { error } = await supabase.storage
      .from(ATTACHMENT_BUCKET)
      .upload(objectPath, params.buffer, {
        contentType: params.contentType,
        upsert: false,
      });
    if (error) {
      throw new Error(`Failed to upload attachment to cloud storage: ${error.message}`);
    }
    return { provider: "supabase" };
  }

  const uploadDir = getLocalUploadDir(params.userId);
  if (!fs.existsSync(/*turbopackIgnore: true*/ uploadDir)) {
    fs.mkdirSync(/*turbopackIgnore: true*/ uploadDir, { recursive: true });
  }
  fs.writeFileSync(
    /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ uploadDir, safeName),
    params.buffer,
  );
  return { provider: "local" };
}

export async function readUserAttachment(params: {
  userId: string;
  fileName: string;
}): Promise<{ buffer: Buffer; contentType: string; safeName: string } | null> {
  if (
    !params.fileName ||
    params.fileName.includes("/") ||
    params.fileName.includes("\\") ||
    params.fileName.includes("..")
  ) {
    return null;
  }
  const safeName = path.basename(params.fileName);
  const ext = path.extname(safeName).toLowerCase();
  if (!safeName || safeName !== params.fileName || !ALLOWED_READABLE_EXTS.has(ext)) {
    return null;
  }

  const canonicalContentType = getContentTypeForExtension(ext);
  const supabase = getStorageAdminClient();
  if (supabase) {
    const objectPath = `${params.userId}/${safeName}`;
    const { data, error } = await supabase.storage
      .from(ATTACHMENT_BUCKET)
      .download(objectPath);
    if (!error && data) {
      const arrayBuf = await data.arrayBuffer();
      return {
        buffer: Buffer.from(arrayBuf),
        contentType: canonicalContentType,
        safeName,
      };
    }
    return null;
  }

  const localPath = path.join(
    /*turbopackIgnore: true*/ getLocalUploadDir(params.userId),
    safeName,
  );
  if (!fs.existsSync(/*turbopackIgnore: true*/ localPath)) {
    return null;
  }

  return {
    buffer: fs.readFileSync(/*turbopackIgnore: true*/ localPath),
    contentType: getContentTypeForExtension(ext),
    safeName,
  };
}

export async function deleteAllUserAttachments(userId: string): Promise<void> {
  const supabase = getStorageAdminClient();
  if (supabase) {
    const { data: files } = await supabase.storage.from(ATTACHMENT_BUCKET).list(userId, {
      limit: 1000,
    });
    if (files && files.length > 0) {
      const paths = files.map((f) => `${userId}/${f.name}`);
      await supabase.storage.from(ATTACHMENT_BUCKET).remove(paths);
    }
    return;
  }

  if (!isHostedServerless()) {
    const userDir = getLocalUploadDir(userId);
    if (fs.existsSync(/*turbopackIgnore: true*/ userDir)) {
      fs.rmSync(/*turbopackIgnore: true*/ userDir, { recursive: true, force: true });
    }
  }
}
