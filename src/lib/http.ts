/** Raised when an external data provider is unreachable or returns an error. */
export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** GET a JSON document with a hard timeout. Never forwards secrets; only public open-data APIs use this. */
export async function fetchJson<T>(url: string, timeoutMs: number, fetchImpl: FetchLike = fetch): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: { accept: "application/json", "user-agent": "BreatheWise/1.0" },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out" : "unreachable";
    throw new UpstreamError(`Data provider ${reason}`);
  }
  if (!response.ok) {
    throw new UpstreamError(`Data provider returned HTTP ${response.status}`, response.status);
  }
  return (await response.json()) as T;
}
