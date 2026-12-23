import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";

const WEATHER_CACHE_TTL_MS = 5 * 60_000;
const weatherCache = new Map<
  string,
  { expiresAt: number; payload: { temperatureC: number | null; weatherCode: number | null; isDay: boolean } }
>();

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  if (!auth.user.preferences.showWeather) {
    return jsonError("Weather display is disabled in preferences.", 403);
  }

  const url = new URL(request.url);
  const lat = Number(url.searchParams.get("lat") ?? auth.user.preferences.weatherLat ?? 28.6139);
  const lon = Number(url.searchParams.get("lon") ?? auth.user.preferences.weatherLon ?? 77.209);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return jsonError("Invalid coordinates.", 400);
  }

  // Round to ~11km coordinate bucket so simultaneous regional requests share Open-Meteo responses
  const cacheKey = `${lat.toFixed(1)},${lon.toFixed(1)}`;
  const nowMs = Date.now();
  const cached = weatherCache.get(cacheKey);
  if (cached && cached.expiresAt > nowMs) {
    return NextResponse.json(cached.payload, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day&timezone=auto`,
      { next: { revalidate: 1800 }, signal: controller.signal },
    ).finally(() => clearTimeout(timer));
    if (!res.ok) {
      return jsonError("Weather service unavailable.", 502);
    }
    const data = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number; is_day?: number };
    };
    const payload = {
      temperatureC: data.current?.temperature_2m ?? null,
      weatherCode: data.current?.weather_code ?? null,
      isDay: data.current?.is_day === 1,
    };
    if (weatherCache.size >= 500) {
      const oldest = weatherCache.keys().next().value;
      if (oldest) weatherCache.delete(oldest);
    }
    weatherCache.set(cacheKey, { expiresAt: nowMs + WEATHER_CACHE_TTL_MS, payload });
    return NextResponse.json(payload, {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch {
    return jsonError("Unable to reach weather provider.", 502);
  }
}
