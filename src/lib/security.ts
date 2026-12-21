import crypto from "node:crypto";

const DEFAULT_DEV_SECRET = "seasona-local-dev-secret-change-in-production-32bytes";
export const MIN_SESSION_SECRET_LENGTH = 32;

export class SessionSecretConfigError extends Error {
  constructor(message = "SESSION_SECRET must be configured with at least 32 random characters in production.") {
    super(message);
    this.name = "SessionSecretConfigError";
  }
}

function cleanSecretValue(raw: string | undefined): string {
  if (!raw) return "";
  let cleaned = raw.replace(/[\uFEFF\u200B\r\n]/g, "").trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function isWeakOrPlaceholderSecret(secret: string): boolean {
  if (!secret || secret === DEFAULT_DEV_SECRET) return true;
  return /^(replace-with|your[-_]|paste[-_]|____|changeme|default[-_]?secret|secret[-_]?key)/i.test(
    secret,
  );
}

export function isSessionSecretConfigured(): boolean {
  const secret = cleanSecretValue(process.env.SESSION_SECRET);
  return secret.length >= MIN_SESSION_SECRET_LENGTH && !isWeakOrPlaceholderSecret(secret);
}

function getSecret(): string {
  const secret = cleanSecretValue(process.env.SESSION_SECRET);
  if (secret.length >= MIN_SESSION_SECRET_LENGTH && !isWeakOrPlaceholderSecret(secret)) {
    return secret;
  }

  const requiresStrictSecret =
    process.env.VERCEL === "1" ||
    process.env.VERCEL_ENV === "production" ||
    (process.env.NODE_ENV === "production" && process.env.TASKER_ALLOW_DEV_SECRET !== "true");

  if (requiresStrictSecret) {
    throw new SessionSecretConfigError();
  }

  return secret.length >= 16 && !isWeakOrPlaceholderSecret(secret)
    ? secret
    : DEFAULT_DEV_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function createSignedOAuthState(fromPage: "login" | "signup"): string {
  const nonce = generateOpaqueToken(18);
  const tag = fromPage === "signup" ? "s" : "l";
  const payload = `${nonce}.${tag}`;
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySignedOAuthState(state: string): {
  valid: boolean;
  fromPage: "login" | "signup";
} {
  const parts = state.split(".");
  if (parts.length !== 3) {
    return { valid: false, fromPage: "login" };
  }
  const [nonce, tag, sig] = parts;
  if (!nonce || (tag !== "l" && tag !== "s") || !sig) {
    return { valid: false, fromPage: "login" };
  }
  const expected = crypto
    .createHmac("sha256", getSecret())
    .update(`${nonce}.${tag}`)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) {
    return { valid: false, fromPage: "login" };
  }
  const ok = crypto.timingSafeEqual(sigBuf, expBuf);
  return { valid: ok, fromPage: tag === "s" ? "signup" : "login" };
}

export function createSignedCalendarState(userId: string): {
  state: string;
  cookiePayload: string;
} {
  const nonce = generateOpaqueToken(24);
  const msg = `${userId}.${nonce}`;
  const sig = crypto
    .createHmac("sha256", getSecret())
    .update(msg)
    .digest("base64url");
  return {
    state: nonce,
    cookiePayload: `${msg}.${sig}`,
  };
}

export function verifySignedCalendarState(
  cookiePayload: string | undefined,
  queryState: string | null,
): string | null {
  if (!cookiePayload || !queryState) return null;
  const parts = cookiePayload.split(".");
  if (parts.length !== 3) return null;
  const [userId, nonce, sig] = parts;
  if (!userId || !nonce || !sig) return null;

  const nonceBuf = Buffer.from(nonce, "utf8");
  const queryBuf = Buffer.from(queryState, "utf8");
  if (nonceBuf.length !== queryBuf.length || !crypto.timingSafeEqual(nonceBuf, queryBuf)) {
    return null;
  }

  const expectedSig = crypto
    .createHmac("sha256", getSecret())
    .update(`${userId}.${nonce}`)
    .digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  return userId;
}

function getEncryptionKey(): Buffer {
  return crypto.createHash("sha256").update(getSecret()).digest();
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload: string): string | null {
  try {
    const parts = payload.split(".");
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      getEncryptionKey(),
      Buffer.from(ivB64, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64url")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

export function sanitizeText(input: string, maxLen = 2000): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

export function getAppOrigin(requestUrl?: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL
    ?.replace(/[\uFEFF\u200B\r\n]/g, "")
    .trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  if (requestUrl) {
    try {
      const parsed = new URL(requestUrl);
      return parsed.origin;
    } catch {
      // fall through
    }
  }
  return "http://localhost:3000";
}

export function getRequestOrigin(request: Request): string {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = forwardedHost?.split(",")[0].trim() || request.headers.get("host");
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();

  if (host) {
    const proto =
      forwardedProto ||
      (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
    return `${proto}://${host}`.replace(/\/+$/, "");
  }

  return getAppOrigin(request.url);
}

export function getCanonicalRequestOrigin(request: Request): string {
  if (
    process.env.VERCEL_ENV === "production" &&
    process.env.NEXT_PUBLIC_APP_URL
  ) {
    return getAppOrigin(request.url);
  }
  return getRequestOrigin(request);
}

export function verifySameOriginRequest(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return true;
  }
  const fetchSite = request.headers.get("sec-fetch-site")?.toLowerCase().trim();
  if (fetchSite === "cross-site") {
    return false;
  }

  const host = request.headers.get("host");
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0].trim();

  const matchesTrustedHost = (urlHeader: string): boolean => {
    try {
      const parsed = new URL(urlHeader);
      if (host && parsed.host === host) return true;
      if (forwardedHost && parsed.host === forwardedHost) return true;
      const configuredOrigin = new URL(getAppOrigin(request.url));
      return parsed.origin === configuredOrigin.origin;
    } catch {
      return false;
    }
  };

  const origin = request.headers.get("origin");
  if (origin) {
    return matchesTrustedHost(origin);
  }
  const referer = request.headers.get("referer");
  if (referer) {
    return matchesTrustedHost(referer);
  }
  return true; // non-browser clients / curl / server calls without Origin or Referer
}
