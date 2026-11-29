import { describe, expect, it } from "vitest";
import { UpstreamError, fetchJson } from "../src/lib/http.js";
import { getAirQuality, parseAirResponse } from "../src/services/airQuality.js";
import { geocode } from "../src/services/geocode.js";
import { diurnalPm25, fakeFetch, makeAirPayload } from "./helpers.js";

describe("parseAirResponse", () => {
  it("keeps only the forecast from the current hour onwards and computes India AQI", () => {
    const payload = makeAirPayload({ currentTime: "2026-11-29T10:15", pm25: diurnalPm25(72) });
    const snapshot = parseAirResponse(payload);
    expect(snapshot.hourly[0]!.time).toBe("2026-11-29T10:00");
    expect(snapshot.hourly).toHaveLength(48);
    // PM2.5 150 µg/m³ falls in CPCB's 121–250 band → "Very Poor".
    expect(snapshot.indiaAqi.category).toBe("Very Poor");
    expect(snapshot.current.pm25).toBe(150);
  });

  it("rejects payloads without current PM2.5", () => {
    expect(() => parseAirResponse({ latitude: 0, longitude: 0, timezone: "UTC" })).toThrow(/not available/);
  });
});

describe("getAirQuality", () => {
  it("calls Open-Meteo once and serves repeats from cache", async () => {
    const { impl, calls } = fakeFetch({
      "air-quality-api": makeAirPayload({ currentTime: "2026-11-29T08:00", pm25: diurnalPm25(72) }),
    });
    const first = await getAirQuality(11.11, 22.22, 1000, impl);
    const second = await getAirQuality(11.111, 22.221, 1000, impl);
    expect(first).toBe(second);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("hourly=pm2_5%2Cpm10");
  });

  it("raises an UpstreamError on HTTP failures", async () => {
    const { impl } = fakeFetch({ "air-quality-api": () => new Response("down", { status: 503 }) });
    await expect(getAirQuality(33.33, 44.44, 1000, impl)).rejects.toBeInstanceOf(UpstreamError);
  });
});

describe("geocode", () => {
  it("prefers an Indian match and strips state qualifiers", async () => {
    const { impl, calls } = fakeFetch({
      "geocoding-api": {
        results: [
          { name: "Hyderabad", latitude: 25.4, longitude: 68.4, country: "Pakistan", country_code: "PK" },
          {
            name: "Hyderabad",
            latitude: 17.38,
            longitude: 78.48,
            country: "India",
            country_code: "IN",
            admin1: "Telangana",
            timezone: "Asia/Kolkata",
          },
        ],
      },
    });
    const place = await geocode("Hyderabad, Telangana", 1000, impl);
    expect(place).toMatchObject({ name: "Hyderabad", countryCode: "IN", region: "Telangana" });
    expect(calls[0]).toContain("name=Hyderabad&");
  });

  it("returns null for unknown or too-short names", async () => {
    const { impl } = fakeFetch({ "geocoding-api": { results: [] } });
    expect(await geocode("Atlantisville", 1000, impl)).toBeNull();
    expect(await geocode("x", 1000, impl)).toBeNull();
  });
});

describe("fetchJson", () => {
  it("wraps network failures without leaking details", async () => {
    const failing = async () => {
      throw new TypeError("getaddrinfo ENOTFOUND internal-host");
    };
    await expect(fetchJson("https://example.invalid", 50, failing)).rejects.toThrow("Data provider unreachable");
  });
});
