import { GoogleGenAI, ThinkingLevel, type Content, type FunctionCall, type FunctionDeclaration } from "@google/genai";

export interface ModelRequest {
  model: string;
  systemInstruction: string;
  contents: Content[];
  tools: FunctionDeclaration[];
  /** Per-request timeout; slow primary-model turns abort so the fallback can take over. */
  timeoutMs?: number;
}

export interface ModelResponse {
  /** The model's turn exactly as returned (keeps thought signatures intact for the next request). */
  content: Content | undefined;
  functionCalls: FunctionCall[];
  text: string;
}

/** Minimal model interface so the agent loop can be unit-tested with a fake. */
export interface ModelClient {
  generate(request: ModelRequest): Promise<ModelResponse>;
}

export function extractText(content: Content | undefined): string {
  return (content?.parts ?? [])
    .filter((part) => typeof part.text === "string" && !part.thought)
    .map((part) => part.text)
    .join("")
    .trim();
}

const THINKING_LEVELS: Partial<Record<string, ThinkingLevel>> = {
  LOW: ThinkingLevel.LOW,
  MEDIUM: ThinkingLevel.MEDIUM,
  HIGH: ThinkingLevel.HIGH,
};

/** Reads GEMINI_THINKING_LEVEL ("low" | "medium" | "high", any case); anything else means LOW. */
export function parseThinkingLevel(value: string | undefined): ThinkingLevel {
  return THINKING_LEVELS[value?.trim().toUpperCase() ?? ""] ?? ThinkingLevel.LOW;
}

/**
 * Gemini implementation using the official @google/genai SDK.
 * LOW thinking keeps each agent turn to a few seconds; tool planning here is
 * simple and every number comes from tools, so deeper thinking adds latency
 * without improving accuracy.
 */
export function createGeminiClient(apiKey: string, timeoutMs: number, thinkingLevel = ThinkingLevel.LOW): ModelClient {
  // Retries are handled by the agent's model fallback, so the SDK fails fast.
  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: timeoutMs, retryOptions: { attempts: 1 } } });

  return {
    async generate({ model, systemInstruction, contents, tools, timeoutMs: requestTimeoutMs }) {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: tools }],
          thinkingConfig: { thinkingLevel },
          abortSignal: AbortSignal.timeout(requestTimeoutMs ?? timeoutMs),
        },
      });
      const content = response.candidates?.[0]?.content;
      return { content, functionCalls: response.functionCalls ?? [], text: extractText(content) };
    },
  };
}
