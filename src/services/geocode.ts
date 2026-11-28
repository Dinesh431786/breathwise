import { TtlCache } from "../lib/cache.js";
import { fetchJson, type FetchLike } from "../lib/http.js";

export interface Place {
  name: string;
  region: string | null;
  country: string;
  countryCode: string;
  latitude: number;
  longitude: number;
  timezone: string;
}

interface OpenMeteoGeocodeResponse {
  results?: Array<{
    name: string;
    latitude: number;
    longitude: number;
    country?: string;
    country_code?: string;
    admin1?: string;
    timezone?: string;
    population?: number;
  }>;
}

const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const cache = new TtlCache<Place | null>(24 * 60 * 60 * 1000);

/**
 * Resolve a city/town name to coordinates with Open-Meteo's free geocoder.
 * Indian matches are preferred because BreatheWise is built for Indian smog
 * season, but any country works.
 */
export async function geocode(query: string, timeoutMs: number, fetchImpl?: FetchLike): Promise<Place | null> {
  // The geocoder matches on a place name only, so drop "City, State" qualifiers.
  const name = query.split(",")[0]?.trim() ?? "";
  if (name.length < 2) return null;
  const key = name.toLowerCase();

  return cache.getOrLoad(key, async () => {
    const url = `${GEOCODE_URL}?${new URLSearchParams({ name, count: "5", language: "en", format: "json" })}`;
    const data = await fetchJson<OpenMeteoGeocodeResponse>(url, timeoutMs, fetchImpl);
    const results = data.results ?? [];
    const best = results.find((r) => r.country_code === "IN") ?? results[0];
    if (!best) return null;
    return {
      name: best.name,
      region: best.admin1 ?? null,
      country: best.country ?? "Unknown",
      countryCode: best.country_code ?? "",
      latitude: best.latitude,
      longitude: best.longitude,
      timezone: best.timezone ?? "auto",
    };
  });
}
