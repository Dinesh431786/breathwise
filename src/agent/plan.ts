import { z } from "zod";

/** Structured plan the agent hands to the UI through the `show_plan` tool. */
export const planSchema = z.object({
  headline: z.string().min(1).max(240),
  risk_level: z.enum(["low", "moderate", "high", "very_high", "severe"]),
  routine: z
    .array(
      z.object({
        time: z.string().min(1).max(40),
        action: z.string().min(1).max(240),
        why: z.string().min(1).max(320),
      }),
    )
    .min(1)
    .max(8),
  indoor_tips: z
    .array(
      z.object({
        tip: z.string().min(1).max(200),
        impact: z.string().min(1).max(240),
        why: z.string().min(1).max(320),
      }),
    )
    .max(6),
  swaps: z
    .array(
      z.object({
        swap: z.string().min(1).max(200),
        exposure_impact: z.string().min(1).max(240),
        emission_impact: z.string().min(1).max(240),
        why: z.string().min(1).max(320),
      }),
    )
    .max(5),
  community_message: z.string().min(1).max(700),
});

export type Plan = z.infer<typeof planSchema>;

/** JSON Schema given to Gemini for the `show_plan` function parameters. */
export const planJsonSchema = {
  type: "object",
  properties: {
    headline: {
      type: "string",
      description: "One sentence summary of today's situation and the single most important advice.",
    },
    risk_level: {
      type: "string",
      enum: ["low", "moderate", "high", "very_high", "severe"],
      description: "Overall risk for THIS household today.",
    },
    routine: {
      type: "array",
      description: "Time-ordered low-exposure routine for today/tomorrow using the clean windows found.",
      items: {
        type: "object",
        properties: {
          time: { type: "string", description: "Local time or range, e.g. '7:00–9:00 AM'." },
          action: { type: "string" },
          why: { type: "string", description: "Grounded reason, citing tool numbers where possible." },
        },
        required: ["time", "action", "why"],
      },
    },
    indoor_tips: {
      type: "array",
      description: "Indoor air hacks tailored to this home (fuel, purifier, family members).",
      items: {
        type: "object",
        properties: {
          tip: { type: "string" },
          impact: { type: "string", description: "Direct impact, using estimate_impact numbers." },
          why: { type: "string" },
        },
        required: ["tip", "impact", "why"],
      },
    },
    swaps: {
      type: "array",
      description: "Sustainable alternatives with BOTH sides of impact.",
      items: {
        type: "object",
        properties: {
          swap: { type: "string", description: "e.g. 'Two-wheeler → Metro for your 12 km commute'." },
          exposure_impact: { type: "string", description: "How much less PM2.5 the family inhales (from tools)." },
          emission_impact: { type: "string", description: "How much less pollution/CO2 they cause (from tools)." },
          why: { type: "string" },
        },
        required: ["swap", "exposure_impact", "emission_impact", "why"],
      },
    },
    community_message: {
      type: "string",
      description:
        "A short, friendly message (under 600 characters) the user can forward to their housing society / RWA WhatsApp group.",
    },
  },
  required: ["headline", "risk_level", "routine", "indoor_tips", "swaps", "community_message"],
} as const;
