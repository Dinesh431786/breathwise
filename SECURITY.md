# Security

## Reporting a vulnerability

Please open a private security advisory on this repository (Security → Advisories → Report a vulnerability) instead of a public issue. We aim to respond within 72 hours.

## How BreatheWise protects users

| Area | Measure |
|---|---|
| Secrets | The Gemini API key lives only on the server (`GEMINI_API_KEY`, a sensitive environment variable on Vercel; `.env` is git-ignored). The browser never sees it. |
| Input validation | Every request body, household profile and tool argument is validated with Zod. City and activity text are allow-listed to plain names (letters in any script, digits, light punctuation), so markup, code and instruction-like payloads are rejected before they reach the model. Bodies are capped at 32 KB and chat turns at 4,000 characters. |
| Prompt injection | Household data is passed to the model as a clearly delimited data block; the system prompt tells the model to treat profile and tool data as data, never instructions. Tools validate their own arguments, and the final plan is schema-checked before display. |
| Output handling | The front end inserts all model and user text with `textContent` — never `innerHTML` — so model output cannot inject markup or scripts. |
| HTTP headers | Helmet with a strict Content-Security-Policy (`default-src 'self'`, no inline scripts or styles), `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera, microphone, geolocation off), HSTS and `X-Content-Type-Options: nosniff`. `vercel.json` applies the same headers to CDN-served files. |
| Abuse | Per-IP rate limiting on the chat endpoints; the agent has a step limit, per-turn timeouts, and stops calling the model when the client disconnects. |
| Errors | Responses never include stack traces, upstream messages or internal details. |
| Dependencies | `npm audit` for production dependencies runs in CI. |

BreatheWise stores no personal data: there are no accounts, and household details live only in the browser tab and the in-flight request.
