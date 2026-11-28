import type { FetchLike } from "../src/lib/http.js";

/** Builds an Open-Meteo air-quality payload with hourly PM2.5 values starting at midnight. */
export function makeAirPayload(options: { currentTime: string; pm25: number[]; date?: string; pm10?: number[] }) {
  const date = options.date ?? options.currentTime.slice(0, 10);
  const start = Date.parse(`${date}T00:00:00Z`);
  const time = options.pm25.map((_, i) => new Date(start + i * 3_600_000).toISOString().slice(0, 16));
  const currentIndex = time.indexOf(options.currentTime.slice(0, 13) + ":00");
  const currentPm25 = options.pm25[Math.max(0, currentIndex)] ?? options.pm25[0]!;
  return {
    latitude: 28.6,
    longitude: 77.2,
    timezone: "Asia/Kolkata",
    current: {
      time: options.currentTime,
      pm2_5: currentPm25,
      pm10: options.pm10?.[Math.max(0, currentIndex)] ?? currentPm25 * 1.5,
      nitrogen_dioxide: 80,
      ozone: 10,
      carbon_monoxide: 1500,
      us_aqi: 250,
    },
    hourly: {
      time,
      pm2_5: options.pm25,
      pm10: options.pm10 ?? options.pm25.map((v) => v * 1.5),
    },
  };
}

/** A fake fetch that routes by URL substring and records every request. */
export function fakeFetch(routes: Record<string, unknown | ((url: string) => Response)>) {
  const calls: string[] = [];
  const impl: FetchLike = async (url) => {
    calls.push(url);
    for (const [fragment, body] of Object.entries(routes)) {
      if (url.includes(fragment)) {
        if (typeof body === "function") return (body as (u: string) => Response)(url);
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      }
    }
    return new Response("not found", { status: 404 });
  };
  return { impl, calls };
}

/** 72 hours of PM2.5: dirty nights, cleaner afternoons (lowest at 14:00–16:00). */
export function diurnalPm25(hours = 72): number[] {
  return Array.from({ length: hours }, (_, i) => {
    const hour = i % 24;
    if (hour >= 13 && hour <= 16) return 70 + (hour - 13) * 5;
    if (hour >= 9 && hour <= 12) return 150;
    return 260;
  });
}
