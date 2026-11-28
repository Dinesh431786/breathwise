import { TtlCache } from "../lib/cache.js";
import { fetchJson, type FetchLike } from "../lib/http.js";
import { indiaAqi, type AqiResult } from "./aqi.js";

export interface HourlyReading {
  /** Local time at the location, ISO without offset, e.g. "2026-11-29T14:00". */
  time: string;
  pm25: number | null;
  pm10: number | null;
}

export interface AirSnapshot {
  latitude: number;
  longitude: number;
  timezone: string;
  observedAt: string;
  current: {
    pm25: number;
    pm10: number | null;
    no2: number | null;
    ozone: number | null;
    carbonMonoxide: number | null;
    usAqi: number | null;
  };
  indiaAqi: AqiResult;
  /** Hourly forecast from the current hour onwards (up to 48 hours). */
  hourly: HourlyReading[];
}

interface OpenMeteoAirResponse {
  latitude: number;
  longitude: number;
  timezone: string;
  current?: {
    time: string;
    pm2_5: number | null;
    pm10: number | null;
    nitrogen_dioxide: number | null;
    ozone: number | null;
    carbon_monoxide: number | null;
    us_aqi: number | null;
  };
  hourly?: {
    time: string[];
    pm2_5: Array<number | null>;
    pm10: Array<number | null>;
  };
}

const AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
const cache = new TtlCache<AirSnapshot>(15 * 60 * 1000);

/** Cache key rounds coordinates to ~1 km so nearby lookups share one upstream call. */
function cacheKey(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

export function parseAirResponse(data: OpenMeteoAirResponse): AirSnapshot {
  const current = data.current;
  if (!current || current.pm2_5 == null) {
    throw new Error("Air quality data is not available for this location");
  }
  const currentHour = current.time.slice(0, 13);
  const times = data.hourly?.time ?? [];
  const hourly: HourlyReading[] = [];
  times.forEach((time, i) => {
    if (time.slice(0, 13) < currentHour) return;
    hourly.push({
      time,
      pm25: data.hourly?.pm2_5[i] ?? null,
      pm10: data.hourly?.pm10[i] ?? null,
    });
  });

  return {
    latitude: data.latitude,
    longitude: data.longitude,
    timezone: data.timezone,
    observedAt: current.time,
    current: {
      pm25: current.pm2_5,
      pm10: current.pm10,
      no2: current.nitrogen_dioxide,
      ozone: current.ozone,
      carbonMonoxide: current.carbon_monoxide,
      usAqi: current.us_aqi,
    },
    indiaAqi: indiaAqi(current.pm2_5, current.pm10),
    hourly: hourly.slice(0, 48),
  };
}

/** Live air quality plus a 48-hour hourly forecast from the free Open-Meteo (CAMS) API. */
export async function getAirQuality(
  latitude: number,
  longitude: number,
  timeoutMs: number,
  fetchImpl?: FetchLike,
): Promise<AirSnapshot> {
  return cache.getOrLoad(cacheKey(latitude, longitude), async () => {
    const params = new URLSearchParams({
      latitude: latitude.toFixed(4),
      longitude: longitude.toFixed(4),
      current: "pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide,us_aqi",
      hourly: "pm2_5,pm10",
      forecast_days: "3",
      timezone: "auto",
    });
    const data = await fetchJson<OpenMeteoAirResponse>(`${AIR_URL}?${params}`, timeoutMs, fetchImpl);
    return parseAirResponse(data);
  });
}
