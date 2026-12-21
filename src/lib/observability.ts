export type TelemetryCategory =
  | "api_error"
  | "db_error"
  | "slow_endpoint"
  | "auth_failure"
  | "cron_job"
  | "notification_delivery";

export type TelemetryLevel = "info" | "warn" | "error";

export interface OperationalEvent {
  category: TelemetryCategory;
  level?: TelemetryLevel;
  event: string;
  route?: string;
  durationMs?: number;
  status?: number;
  detail?: string;
}

const DEFAULT_SLOW_THRESHOLD_MS = 800;

function sanitizeDetail(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  return raw
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]")
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, "Bearer [redacted]")
    .replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "postgres://[redacted]")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .slice(0, 220);
}

export function logOperationalEvent(evt: OperationalEvent): void {
  const level = evt.level ?? (evt.category.endsWith("_error") ? "error" : "warn");
  const payload = {
    app: "tasker",
    ts: new Date().toISOString(),
    level,
    category: evt.category,
    event: evt.event,
    ...(evt.route ? { route: evt.route } : {}),
    ...(evt.durationMs !== undefined ? { durationMs: Math.round(evt.durationMs) } : {}),
    ...(evt.status !== undefined ? { status: evt.status } : {}),
    ...(evt.detail ? { detail: sanitizeDetail(evt.detail) } : {}),
  };

  if (process.env.VITEST && level === "info") {
    return;
  }

  const line = `[TASKER Telemetry] ${JSON.stringify(payload)}`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

export function reportSlowEndpoint(
  route: string,
  startedAtMs: number,
  thresholdMs = DEFAULT_SLOW_THRESHOLD_MS,
): number {
  const durationMs = performance.now() - startedAtMs;
  if (durationMs >= thresholdMs) {
    logOperationalEvent({
      category: "slow_endpoint",
      level: "warn",
      event: "slow_response",
      route,
      durationMs,
    });
  }
  return durationMs;
}
