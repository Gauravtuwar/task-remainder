function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function isSupabaseConfigured(): boolean {
  const url = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const anon = cleanEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return Boolean(url && anon && url.startsWith("http"));
}

export function getGoogleOAuthConfig(): {
  clientId: string;
  clientSecret: string;
  configured: boolean;
  secretLooksMasked: boolean;
} {
  const clientId = cleanEnvValue(process.env.GOOGLE_CLIENT_ID);
  const clientSecret = cleanEnvValue(process.env.GOOGLE_CLIENT_SECRET);
  const secretLooksMasked = Boolean(clientSecret && clientSecret.includes("*"));
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret && !secretLooksMasked),
    secretLooksMasked,
  };
}

export function isGoogleOAuthConfigured(): boolean {
  return getGoogleOAuthConfig().configured;
}
