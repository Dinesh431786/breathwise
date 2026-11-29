/** A schema-valid plan used by tool, agent and API tests. */
export const validPlan = {
  headline: "Very Poor air today — keep windows shut and go out 2–4 PM.",
  risk_level: "very_high",
  routine: [{ time: "2–4 PM", action: "Outdoor play", why: "Cleanest window (AQI 160)." }],
  indoor_tips: [{ tip: "Use kitchen exhaust", impact: "Removes most of the cooking spike", why: "LPG cooking" }],
  swaps: [
    {
      swap: "Two-wheeler → Metro",
      exposure_impact: "82% less PM2.5",
      emission_impact: "11 kg CO2/month",
      why: "Enclosed",
    },
  ],
  community_message: "AQI is Very Poor today. Keep kids indoors until 2 PM.",
};
