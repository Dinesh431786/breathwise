# 🌬️ BreatheWise — clean-air planner for smog season

> **Not just how bad the air is — what your family should do about it, hour by hour.**

BreatheWise is a **GenAI agent built on Google Gemini** that helps families and communities get through severe winter smog in Indian cities. It reads live air quality and the 48-hour forecast for your city, finds the **cleanest hours of the day**, and builds a **personalised low-exposure routine, indoor air hacks and sustainable swaps** — explaining the **direct impact of every choice** on your family's lungs *and* on the city's air.

**🔗 Live app: https://breathewise-virid.vercel.app**

**🎬 Demo video:** [Watch on YouTube](https://youtu.be/Q9RLf_dUsfI) (3 min narrated walkthrough of the live app) · [MP4 in this repo](demo/breathewise-demo.mp4)


**PromptWars Virtual · Challenge 6 — Urban Air Quality Assistant** · `#BuildwithAI` `#PromptWarsVirtual` `#Challenge6`

---

## Chosen vertical

**Challenge 6 — Urban Air Quality Assistant.**

**Persona:** a family in an Indian city during winter smog — parents planning the day for school-age children, older relatives, or someone with asthma/COPD, a heart condition or a pregnancy — and, through them, their **housing society / RWA** as the community. The assistant's job: tell this household *what to do and when* today, and *how much each choice helps*.

## The problem

Every winter, cities across north India sit at AQI 300–500 for weeks. Families get two kinds of help today, and neither tells them what to *do*:

- **AQI apps** show a number ("AQI 412") — not what *this* household should change today.
- **Generic advice** ("stay indoors") ignores the asthmatic child, the grandparent's walk or the 12 km two-wheeler commute.

People don't know that PM2.5 swings 3–4× within a single day, that agarbatti or a mosquito coil can rival outdoor smog indoors, or which choices actually cut what they breathe — and what they emit.

## How the solution works

1. **Your home** — pick a city (one tap for common cities) and who lives with you; commute, cooking fuel, purifier, language and an activity to time are optional.
2. **Agent plans** — a Gemini agent decides which tools to call, fetches live air data and the 48-hour forecast, finds clean-air windows and computes impact. Each tool call is ticked off live on screen.
3. **Your day** — a one-screen dashboard: the **best time to step out** first, live India AQI, a 48-hour ribbon, then tabs for the **routine** (with calendar export), **smog dose**, **home fixes & swaps**, **sharing** with your society, and **how it worked**.
4. **Ask** — a chat sidebar answers follow-ups (*"Can my son play cricket tomorrow evening?"*); timing answers come with a mini chart of the best window, in the family's language.

## Approach and logic

- **Agentic, not scripted.** Gemini receives the household profile and chooses tools and their order (find location → air quality → clean windows for each relevant activity → impact → structured plan), running independent calls in parallel. Follow-ups trigger only the tools they need.
- **Decisions depend on user context.** Who lives in the home changes the activities searched (children's play, an elderly walk), the strictness of advice and the risk level; the commute mode drives the swap compared; cooking fuel and purifier ownership drive the home fixes; language drives replies.
- **Deterministic logic for every number** (`src/services/`):
  - *Clean windows* — lowest average PM2.5 over contiguous hours inside the allowed day-time range; a window up to 10% dirtier is preferred if it comes sooner; a "today" search looks ahead to tomorrow when tomorrow is more than 20% cleaner.
  - *India AQI* — CPCB breakpoints for PM2.5/PM10, highest sub-index wins.
  - *Exposure* — dose = concentration × breathing rate × time; commute exposure uses in-vehicle factors per mode.
  - *Daily smog dose* — 24 hours for one adult, usual day vs. following the plan, converted to cigarette-equivalents.
- **Grounding.** The model plans and explains; tools produce the numbers. The system prompt forbids invented figures, and the final plan is schema-validated before it is shown.
- **Resilience.** Plans use Gemini 4 Hydrogen, quick follow-ups use Flash-Lite, each falls back to the other on overload, with a circuit breaker and per-turn timeouts.

## What makes it different (6 USPs)

| | |
|---|---|
| 🫁 **Daily smog-dose budget** | Adds up the PM2.5 one adult breathes in over 24 hours — a usual day vs. a day following the plan (commute, outdoor time, sleep, home) — e.g. *"this plan cuts today's smog dose by 44%: ≈ 7.8 → 4.5 cigarettes"*. Computed deterministically from live data, never by the model. |
| ⏰ **Clean-air windows** | Reads the hourly forecast to say *exactly when* to go out, exercise or open the windows — e.g. "3–4 PM cuts what you inhale by 68% vs. now". |
| 🚬 **Two-sided impact you can feel** | Cigarette-equivalents (Berkeley Earth: 22 µg/m³ for a day ≈ 1 cigarette) and inhaled-dose changes; every swap shows **both sides** — *your lungs* and *city air* (kg CO₂). |
| 🤖 **Grounded, transparent agent** | Every number comes from a tool (live data or a cited reference table). Gemini plans and explains; it never invents figures. Each tool call streams live and stays on screen as "how the agent worked this out". |
| 📅 **Plan that fits your day** | One tap adds the clean-air windows to Google / Apple / Outlook calendar (`.ics`) with a 15-minute reminder, so the advice actually gets followed. |
| 🏘️ **Built for Indian families & communities** | India's **CPCB AQI scale**, replies in **9 Indian languages** (or any language you ask for in chat), and a one-tap message for RWA / housing-society WhatsApp groups. |

## Challenge alignment

| Problem statement asks for… | BreatheWise feature |
|---|---|
| GenAI-powered assistant | Gemini 4 Hydrogen agent with function calling (5 tools, multi-step, parallel calls) |
| Families **and communities** | Household profile + shareable society/RWA message |
| Severe winter smog & urban pollution | Live PM2.5 / PM10 / NO₂ + 48-hour forecast for any Indian city |
| Low-emission daily routines | Time-ordered routine built around the cleanest forecast windows |
| Indoor air quality hacks | Tips matched to the home (fuel, purifier, vulnerable members) with impact |
| Sustainable alternatives | Commute, cooking and heating swaps with CO₂ saved |
| Tailored to location and lifestyle | City coordinates + profile drive every tool call; 9 reply languages |
| Clearly explaining direct impact | Daily smog-dose budget (usual vs. plan), exposure % change, µg inhaled, cigarettes-equivalent, kg CO₂/day and /month |

## How the agent works

```mermaid
flowchart LR
    U[User + household profile] --> A{Gemini agent<br/>gemini-4-hydrogen}
    A -- find_location --> G[(Open-Meteo<br/>Geocoding)]
    A -- get_air_quality --> Q[(Open-Meteo Air Quality<br/>CAMS forecast)]
    A -- find_clean_windows --> W[Clean-window search<br/>+ dose maths]
    A -- estimate_impact --> I[Cited impact tables<br/>commute · home actions]
    A -- show_plan --> P[Structured plan<br/>validated with Zod]
    P --> UI[Accessible web UI]
```

| Tool | What it does |
|---|---|
| `find_location` | Resolves a city/town to coordinates (prefers Indian matches). |
| `get_air_quality` | Live PM2.5, PM10, NO₂, India AQI (CPCB), cigarette-equivalent, 24 h cleanest/dirtiest hour, trend. |
| `find_clean_windows` | Finds the cleanest non-overlapping windows for an activity and compares the inhaled dose with "right now". |
| `estimate_impact` | Commute swaps (CO₂ saved, change in PM2.5 inhaled, extra minutes) and home actions — always computed against **live** PM2.5, never a model-supplied value. |
| `show_plan` | Final structured plan (routine, indoor tips, swaps, community message), schema-validated before display. |

The agent loop (`src/agent/agent.ts`) sends tool results back to Gemini until it answers or shows a plan, with a step limit. Independent tool calls run **in parallel**. If the primary model is overloaded or slow (429/503/timeout), it **fails over to `gemini-3.5-flash-lite`** and a short circuit-breaker keeps later requests fast.

## Impact methodology & sources

Numbers are rounded, indicative estimates — and the app says so.

- **India AQI** — CPCB National AQI breakpoints for PM2.5/PM10, applied to hourly values (indicative "now" reading).
- **Air data** — [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api) (Copernicus CAMS global forecast).
- **Inhaled dose** — concentration × breathing rate × time; breathing rates from the US EPA *Exposure Factors Handbook* (2011, ch. 6).
- **Cigarette equivalence** — Berkeley Earth rule of thumb (22 µg/m³ PM2.5 for 24 h ≈ 1 cigarette).
- **Daily smog-dose budget** (`src/services/dayExposure.ts`) — 24 h for one adult: commute (in-vehicle factors), outdoor activity (24 h average vs. cleanest window), sleep and awake time at home (indoor/outdoor ratio 0.9 with windows open vs. 0.5 kept shut through peaks; bedroom HEPA removes ~65%). Dose ÷ air breathed gives the day's equivalent concentration, converted to cigarettes.
- **Commute exposure & CO₂** — relative in-vehicle PM2.5 from Delhi on-road studies (e.g. Goel et al., 2015) and indicative Indian passenger-km emission factors.
- **Home actions** — each entry in `src/services/impact.ts` cites its source (e.g. mosquito coils: Liu et al., 2003, *EHP*; plants myth: Cummings & Waring, 2020).

## Engineering quality

**Security**
- Gemini API key stays server-side (`.env`, never committed; `.env.example` provided).
- Helmet with a strict Content-Security-Policy (`script-src 'self'`, no inline scripts), `frame-ancestors 'none'`, no `x-powered-by`.
- All input validated with **Zod** (request body, household profile, every tool argument, the final plan); 32 KB body limit.
- Per-IP rate limiting on `/api/chat`; error responses never leak internals.
- Prompt-injection guard: profile and tool data are passed as data blocks and the system prompt tells the model to treat them as data.
- Front end renders all model output with `textContent` (no `innerHTML`) to prevent XSS.
- City and activity text are allow-listed (letters in any script, digits, light punctuation) before reaching the model. See [SECURITY.md](SECURITY.md).

**Efficiency**
- TTL caches with in-flight de-duplication (air data 15 min, geocoding 24 h); nearby coordinates share one upstream call.
- Parallel tool execution; compact tool summaries keep prompts small; LOW thinking level for fast turns.
- Per-turn timeouts, model routing (plans → Hydrogen, quick follow-ups → Flash-Lite), fallback and a circuit breaker.
- If the user closes the page mid-plan, the stream aborts the agent so no further model calls are billed.
- No front-end framework or build step (~30 KB of JS/CSS).

**Accessibility** (WCAG 2.2 AA-minded)
- Semantic landmarks, skip link, labelled form controls, fieldset/legend, visible focus styles, 44 px targets.
- WAI-ARIA tabs pattern (arrow keys, Home/End) for the plan; a stepper with `aria-current="step"`.
- AQI conveyed by text as well as colour; the 48-hour ribbon has a text summary and a full data table.
- `aria-live` progress and chat updates, `prefers-reduced-motion` and dark-mode support, responsive down to 320 px.

**UX design** — a three-step flow (*Your home → Agent plans → Your day*) built on established UX laws:

| UX law | Where it shows up |
|---|---|
| Hick's law | Only city and family are asked up front; commute, fuel, language and purifier sit under an optional "More details" |
| Fitts's law | One-tap city chips, full-width primary button, 44 px+ targets |
| Tesler's law | Sensible defaults (work from home, LPG, English) so the agent absorbs the complexity |
| Doherty threshold & goal-gradient | Live agent steps and a progress bar update every second or two while the plan is built |
| Miller's law (chunking) | Results split into five tabs: Today's plan · Smog dose · Home & swaps · Share · How it worked |
| Jakob's law | Familiar patterns: stepper, tabs, chips, chat |
| Von Restorff effect | The cleanest hours are outlined on the 24-hour ribbon; the dose cut is the one big number |
| Peak-end rule | The plan ends on concrete actions: add to calendar and share with your society |

**Code quality**
- **One type system end to end.** Server and tests are strict TypeScript (`strict`, `noUncheckedIndexedAccess`). The browser modules are plain ES modules type-checked with JSDoc (`tsconfig.web.json`, `checkJs` + `strict`), and they import the API types (`AgentResult`, `AgentEvent`, `Plan`…) straight from the server source via `public/js/types.js`, so client and server cannot drift apart.
- **Type-aware linting everywhere.** ESLint with typescript-eslint `strict-type-checked` + `stylistic-type-checked` covers `src`, `tests` and `public/js`: no `any`, no non-null assertions, no floating promises, no unsafe stringification. Zero warnings.
- **Small, single-purpose modules.** Each front-end view has its own module (summary card, 48-hour ribbon, plan tabs, dose tab, accessible tabs, chat); pure logic (formatting, calendar export, stream parsing, tab navigation) has no DOM dependency and is unit-tested.
- Prettier + `.editorconfig` for consistent formatting; `npm run check` runs exactly what CI runs.

**Testing** — 125 Vitest tests: backend services, the agent loop with a scripted model double, the streaming HTTP API with Supertest (including security headers and hostile input), and the browser modules (formatting, calendar export, stream parsing, tab keyboard navigation). ~97% line coverage; CI runs all three type checks, ESLint, Prettier, tests with coverage and a dependency audit on every push.

```bash
npm test              # run all tests
npm run test:coverage # with coverage report
npm run typecheck     # strict TypeScript: server, browser modules (JSDoc) and tests
npm run lint          # type-aware ESLint across src, tests and public/js
npm run check         # everything CI runs: typecheck, lint, format check, tests
```

## Run locally

Requires Node.js ≥ 20.12.

```bash
git clone https://github.com/Dinesh431786/breathwise.git
cd breathwise
npm install
cp .env.example .env      # then add your GEMINI_API_KEY from https://aistudio.google.com/apikey
npm run dev               # http://localhost:3000
```

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | — | Required. Gemini API key. |
| `GEMINI_MODEL` | `gemini-4-hydrogen` | Primary agent model. |
| `GEMINI_FALLBACK_MODEL` | `gemini-3.5-flash-lite` | Used when the primary is overloaded or slow. |
| `GEMINI_THINKING_LEVEL` | `LOW` | `LOW`, `MEDIUM` or `HIGH`. |
| `CHAT_RATE_LIMIT_PER_MINUTE` | `15` | Per-IP limit on `/api/chat`. |

Deploy: `src/index.ts` exports the Express server, so it runs on Vercel (zero-config Express, `vercel.json` adds security headers for CDN assets) or any Node host (`npm run build && npm start`). Set `GEMINI_API_KEY` as a secret environment variable.

## Project structure

```
src/
  index.ts            entry: wires config, Gemini client and agent
  createApp.ts        Express app: security headers, validation, rate limit, errors
  config.ts           environment configuration
  agent/              agent loop, Gemini client, system prompt, tools, plan schema, result builders
  services/           geocoding, air quality, India AQI, clean windows, exposure, daily dose budget, impact tables
  lib/                TTL cache, HTTP helper
public/               accessible front end (HTML, CSS)
  js/                 type-checked ES modules:
                        main (flow + state), api (stream client), types (shared API types)
                        progress, dashboard → summary, ribbon, planTabs, doseTab, tabs; chat
                        format, calendar, dom (pure helpers)
tests/                Vitest unit + integration tests
```

## Use of Generative AI

- **In the product:** Google **Gemini API** via the official `@google/genai` SDK — `gemini-4-hydrogen` (primary) and `gemini-3.5-flash-lite` (fallback) power the tool-calling agent that plans, calls tools, and writes the personalised plan and answers in the user's language.
- **To build it:** AI-assisted development with **Claude Code** (the challenge allows any AI tool to build and deploy).

## Assumptions

- **Air data:** the Copernicus CAMS forecast (via Open-Meteo) represents the city; it can differ from the nearest CPCB monitoring station.
- **India AQI:** CPCB breakpoints are defined on 24-hour averages; applying them to hourly values gives an *indicative* "right now" reading, as most consumer AQI apps do.
- **Day-time planning:** activities are planned between 6 AM and 9 PM local time unless the user asks otherwise.
- **Daily smog dose:** one adult; 8 hours of sleep; indoor PM2.5 is 90% of outdoor with windows open vs. 50% when kept shut through peak hours; a bedroom HEPA purifier removes about 65%; breathing rates from the US EPA *Exposure Factors Handbook*.
- **Cigarette equivalence:** Berkeley Earth's rule of thumb — 22 µg/m³ of PM2.5 for a day ≈ one cigarette.
- **Commute:** indicative passenger-km CO₂ factors and relative in-vehicle PM2.5 for Indian cities; 22 working days a month.
- **Not medical advice:** figures are population-level estimates, not personal measurements. In an emergency call **112**.

## License

[MIT](LICENSE)
