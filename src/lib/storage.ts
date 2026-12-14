import fs from "node:fs";
import os from "node:os";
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

const EXT_CONTENT_TYPE_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

function cleanEnv(raw: string | undefined): string {
  if (!raw) return "";
  const t = raw.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).trim();
  }
  return t;
}

export function isSupabaseStorageConfigured(): boolean {
  const url = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const serviceKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  return Boolean(url && serviceKey && url.startsWith("http"));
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

function getLocalUploadDir(userId: string): string {
  const baseDir = process.env.VERCEL
    ? path.join(os.tmpdir(), "tasker-uploads")
    : path.join(process.cwd(), "data", "uploads");
  return path.join(baseDir, userId);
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
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
  fs.writeFileSync(path.join(uploadDir, safeName), params.buffer);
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
  if (!safeName || safeName !== params.fileName || !ALLOWED_ATTACHMENT_EXTS.has(ext)) {
    return null;
  }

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
        contentType: data.type || getContentTypeForExtension(ext),
        safeName,
      };
    }
  }

  const localPath = path.join(getLocalUploadDir(params.userId), safeName);
  if (!fs.existsSync(localPath)) {
    return null;
  }

  return {
    buffer: fs.readFileSync(localPath),
    contentType: getContentTypeForExtension(ext),
    safeName,
  };
}
