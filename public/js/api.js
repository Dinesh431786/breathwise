/** Client for the streaming agent endpoint (newline-delimited JSON events). */

/**
 * @typedef {import("./types.js").AgentEvent} AgentEvent
 * @typedef {import("./types.js").AgentResult} AgentResult
 * @typedef {import("./types.js").ChatTurn} ChatTurn
 * @typedef {import("./types.js").HouseholdProfile} HouseholdProfile
 * @typedef {import("./types.js").StreamEvent} StreamEvent
 * @typedef {{ messages: ChatTurn[], profile: HouseholdProfile | null, language: string }} AgentRequest
 */

/**
 * Incremental NDJSON parser: feed it text chunks, get back the complete events.
 * Partial lines are buffered until their newline arrives.
 */
export function createNdjsonParser() {
  let buffer = "";
  return {
    /**
     * @param {string} chunk
     * @returns {unknown[]}
     */
    feed(chunk) {
      buffer += chunk;
      /** @type {unknown[]} */
      const events = [];
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
        if (line) events.push(JSON.parse(line));
      }
      return events;
    },
  };
}

/**
 * The server's error message for a failed request, or a generic one.
 * @param {Response} response
 * @returns {Promise<string>}
 */
async function errorMessage(response) {
  /** @type {unknown} */
  const data = await response.json().catch(() => null);
  const serverMessage =
    typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "";
  return serverMessage || `The request failed (HTTP ${response.status}). Try again.`;
}

/**
 * Asks the agent for a plan or an answer. Progress events ({ type: "model" | "step" }) go to `onEvent`;
 * resolves with the final result or rejects with a user-facing message.
 * @param {AgentRequest} payload
 * @param {(event: AgentEvent) => void} [onEvent]
 * @returns {Promise<AgentResult>}
 */
export async function askAgent(payload, onEvent) {
  const response = await fetch("/api/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok || !response.body) throw new Error(await errorMessage(response));

  const parser = createNdjsonParser();
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  /** @type {AgentResult | null} */
  let result = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    for (const event of /** @type {StreamEvent[]} */ (parser.feed(value))) {
      if (event.type === "result") result = event.result;
      else if (event.type === "error") throw new Error(event.error);
      else onEvent?.(event);
    }
  }
  if (!result) throw new Error("The connection closed before the plan arrived. Try again.");
  return result;
}
