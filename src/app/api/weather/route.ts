import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  if (!auth.user.preferences.showWeather) {
    return jsonError("Weather display is disabled in preferences.", 403);
  }

  const url = new URL(request.url);
  const lat = Number(url.searchParams.get("lat") ?? auth.user.preferences.weatherLat ?? 28.6139);
  const lon = Number(url.searchParams.get("lon") ?? auth.user.preferences.weatherLon ?? 77.209);

  if (Number.isNaN(lat) || Number.isNaN(lon)) {
    return jsonError("Invalid coordinates.", 400);
  }

  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,is_day&timezone=auto`,
      { next: { revalidate: 1800 } },
    );
    if (!res.ok) {
      return jsonError("Weather service unavailable.", 502);
    }
    const data = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number; is_day?: number };
    };
    return NextResponse.json({
      temperatureC: data.current?.temperature_2m ?? null,
      weatherCode: data.current?.weather_code ?? null,
      isDay: data.current?.is_day === 1,
    });
  } catch {
    return jsonError("Unable to reach weather provider.", 502);
  }
}
