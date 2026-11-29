/** Client for the streaming agent endpoint (newline-delimited JSON events). */

/**
 * Incremental NDJSON parser: feed it text chunks, get back the complete events.
 * Partial lines are buffered until their newline arrives.
 */
export function createNdjsonParser() {
  let buffer = "";
  return {
    /** @param {string} chunk @returns {unknown[]} */
    feed(chunk) {
      buffer += chunk;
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
 * Asks the agent for a plan or an answer. Progress events ({ type: "model" | "step" }) go to `onEvent`;
 * resolves with the final result or rejects with a user-facing message.
 * @param {{ messages: unknown[], profile: unknown, language: string }} payload
 * @param {(event: any) => void} [onEvent]
 */
export async function askAgent(payload, onEvent) {
  const response = await fetch("/api/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error ?? `The request failed (HTTP ${response.status}). Try again.`);
  }

  const parser = createNdjsonParser();
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let result = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    for (const event of parser.feed(value)) {
      if (event.type === "result") result = event.result;
      else if (event.type === "error") throw new Error(event.error);
      else onEvent?.(event);
    }
  }
  if (!result) throw new Error("The connection closed before the plan arrived. Try again.");
  return result;
}
