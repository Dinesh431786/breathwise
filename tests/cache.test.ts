import { describe, expect, it, vi } from "vitest";
import { TtlCache } from "../src/lib/cache.js";

describe("TtlCache", () => {
  it("returns values until they expire", () => {
    let now = 1_000;
    const cache = new TtlCache<string>(100, 10, () => now);
    cache.set("a", "x");
    expect(cache.get("a")).toBe("x");
    now += 101;
    expect(cache.get("a")).toBeUndefined();
  });

  it("evicts the oldest entry beyond the size cap", () => {
    const cache = new TtlCache<number>(10_000, 2);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("c")).toBe(3);
    expect(cache.size).toBe(2);
  });

  it("de-duplicates concurrent loads and caches the result", async () => {
    const cache = new TtlCache<number>(10_000);
    const loader = vi.fn(async () => 42);
    const [a, b] = await Promise.all([cache.getOrLoad("k", loader), cache.getOrLoad("k", loader)]);
    expect(a).toBe(42);
    expect(b).toBe(42);
    expect(await cache.getOrLoad("k", loader)).toBe(42);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("does not cache failed loads", async () => {
    const cache = new TtlCache<number>(10_000);
    await expect(cache.getOrLoad("k", async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(await cache.getOrLoad("k", async () => 7)).toBe(7);
  });
});
