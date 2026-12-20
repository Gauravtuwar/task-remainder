import { isPostgresMode } from "@/lib/db/client";
import { isSmtpConfigured } from "@/lib/email";
import { getWebPushPublicKey, isWebPushConfigured } from "@/lib/push";
import { isSessionSecretConfigured } from "@/lib/security";
import { getAttachmentStorageMode, isSupabaseStorageConfigured } from "@/lib/storage";
import { isGoogleOAuthConfigured, isSupabaseConfigured } from "@/lib/supabase/config";

export interface PublicCapabilities {
  googleOAuthConfigured: boolean;
  supabaseConfigured: boolean;
  cloudStorageConfigured: boolean;
  storageMode: ReturnType<typeof getAttachmentStorageMode>;
  sessionSecretConfigured: boolean;
  cronSecretConfigured: boolean;
  webPushConfigured: boolean;
  vapidPublicKey: string | null;
  smtpConfigured: boolean;
  databaseMode: "postgresql" | "sqlite" | "ephemeral_sqlite";
  persistentDatabase: boolean;
}

export function getServerCapabilities(): PublicCapabilities {
  const postgres = isPostgresMode();
  return {
    googleOAuthConfigured: isGoogleOAuthConfigured() || isSupabaseConfigured(),
    supabaseConfigured: isSupabaseConfigured(),
    cloudStorageConfigured: isSupabaseStorageConfigured(),
    storageMode: getAttachmentStorageMode(),
    sessionSecretConfigured: isSessionSecretConfigured(),
    cronSecretConfigured: Boolean(process.env.CRON_SECRET?.trim()),
    webPushConfigured: isWebPushConfigured(),
    vapidPublicKey: getWebPushPublicKey(),
    smtpConfigured: isSmtpConfigured(),
    databaseMode: postgres ? "postgresql" : process.env.VERCEL ? "ephemeral_sqlite" : "sqlite",
    persistentDatabase: postgres || !process.env.VERCEL,
  };
}
