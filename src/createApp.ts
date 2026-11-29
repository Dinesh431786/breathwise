import path from "node:path";
import express, { type ErrorRequestHandler, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { z, ZodError } from "zod";
import type { AgentInput, AgentResult, RunHooks } from "./agent/agent.js";
import { LANGUAGES, profileSchema } from "./agent/prompt.js";

export interface ChatAgent {
  run(input: AgentInput, hooks?: RunHooks): Promise<AgentResult>;
}

/** Maps an agent failure to a safe status code and user-facing message (no internals leaked). */
export function toPublicError(error: unknown): { status: number; message: string } {
  const status = (error as { status?: number; statusCode?: number } | null)?.status;
  if (typeof status === "number" && [429, 500, 502, 503, 504].includes(status)) {
    return { status: 503, message: "The AI service is busy right now. Please try again in a moment." };
  }
  const name = (error as { name?: string } | null)?.name;
  if (name === "TimeoutError" || name === "AbortError") {
    return { status: 503, message: "The AI service took too long to respond. Please try again." };
  }
  return { status: 500, message: "Something went wrong. Please try again." };
}

export interface AppDeps {
  agent: ChatAgent;
  rateLimitPerMinute: number;
  modelName: string;
  publicDir?: string;
  logger?: Pick<Console, "error">;
}

export const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().trim().min(1).max(4000),
      }),
    )
    .min(1)
    .max(20)
    .refine((messages) => messages.at(-1)?.role === "user", { message: "The last message must come from the user" }),
  profile: profileSchema.optional(),
  language: z.enum(LANGUAGES).default("English"),
});

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      // Same values as vercel.json (used for CDN-served assets), so responses never carry conflicting headers.
      frameguard: { action: "deny" },
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });

  app.use(
    express.static(deps.publicDir ?? path.join(process.cwd(), "public"), {
      index: "index.html",
      // Pages, scripts and styles revalidate (cheap ETag checks) so a deploy shows immediately even though
      // ES modules import each other without version tags; other static files cache for a day.
      setHeaders: (res, filePath) => {
        const revalidate = /\.(html|js|css)$/.test(filePath);
        res.setHeader("Cache-Control", revalidate ? "no-cache" : "public, max-age=86400");
      },
    }),
  );

  const api = express.Router();
  api.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  api.use(express.json({ limit: "32kb" }));

  api.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", model: deps.modelName });
  });

  const chatLimiter = rateLimit({
    windowMs: 60_000,
    limit: deps.rateLimitPerMinute,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests — please wait a minute and try again." },
  });

  /** JSON endpoint: returns the final agent result in one response. */
  api.post("/chat", chatLimiter, async (req: Request, res: Response) => {
    const input = chatRequestSchema.parse(req.body);
    const result = await deps.agent.run(input);
    res.json(result);
  });

  /**
   * Streaming endpoint (NDJSON): emits each agent step as it happens, then the
   * final result, so users watch the agent work instead of a spinner.
   */
  api.post("/chat/stream", chatLimiter, async (req: Request, res: Response) => {
    const input = chatRequestSchema.parse(req.body);
    res.status(200).set({
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    // Stop the agent (and further billed model calls) if the user closes the page mid-plan.
    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });
    const send = (payload: unknown) => {
      if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(payload)}\n`);
    };
    try {
      const result = await deps.agent.run(input, { onEvent: (event) => send(event), signal: controller.signal });
      send({ type: "result", result });
    } catch (error) {
      if (!controller.signal.aborted) {
        deps.logger?.error("[api] stream failed:", error instanceof Error ? error.message : error);
        send({ type: "error", error: toPublicError(error).message });
      }
    }
    res.end();
  });

  api.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use("/api", api);

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ZodError) {
      res.status(400).json({
        error: "Invalid request",
        details: error.issues.slice(0, 5).map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`),
      });
      return;
    }
    const status = (error as { status?: number; statusCode?: number }).status ?? (error as { statusCode?: number }).statusCode;
    if (status === 400 || status === 413) {
      res.status(status).json({ error: status === 413 ? "Request too large" : "Malformed JSON body" });
      return;
    }
    deps.logger?.error("[api] request failed:", error instanceof Error ? error.message : error);
    const publicError = toPublicError(error);
    res.status(publicError.status).json({ error: publicError.message });
  };
  app.use(errorHandler);

  return app;
}
