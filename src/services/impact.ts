import { BREATHING_RATE_M3_PER_HOUR, percentReduction, type Intensity } from "./exposure.js";

/**
 * Reference impact data. Numbers are deliberately conservative, rounded
 * indicative values so the assistant can explain *direct impact* without the
 * language model inventing figures. Each entry cites where it comes from.
 */

export const COMMUTE_MODES = ["car", "two_wheeler", "auto_rickshaw", "bus", "metro", "cycle", "walk"] as const;
export type CommuteMode = (typeof COMMUTE_MODES)[number];

interface CommuteProfile {
  label: string;
  /** Approximate kg CO2e per passenger-km in Indian cities. */
  co2KgPerKm: number;
  /** In-transit PM2.5 relative to the city's ambient (background) level. */
  exposureFactor: number;
  intensity: Intensity;
  /** Typical door-to-door speed in km/h, including access walks/waits. */
  speedKmh: number;
}

export const COMMUTE: Readonly<Record<CommuteMode, CommuteProfile>> = {
  car: { label: "Car (AC, windows up)", co2KgPerKm: 0.14, exposureFactor: 0.7, intensity: "rest", speedKmh: 22 },
  two_wheeler: { label: "Two-wheeler", co2KgPerKm: 0.04, exposureFactor: 1.3, intensity: "light", speedKmh: 25 },
  auto_rickshaw: { label: "Auto-rickshaw", co2KgPerKm: 0.06, exposureFactor: 1.5, intensity: "rest", speedKmh: 20 },
  bus: { label: "Bus", co2KgPerKm: 0.03, exposureFactor: 1.2, intensity: "rest", speedKmh: 15 },
  metro: { label: "Metro", co2KgPerKm: 0.02, exposureFactor: 0.6, intensity: "rest", speedKmh: 28 },
  cycle: { label: "Cycle", co2KgPerKm: 0, exposureFactor: 1.2, intensity: "moderate", speedKmh: 13 },
  walk: { label: "Walk", co2KgPerKm: 0, exposureFactor: 1.1, intensity: "light", speedKmh: 5 },
};

export const COMMUTE_SOURCES =
  "CO2: indicative India passenger-km factors (India GHG Program transport factors, Delhi Metro estimates). " +
  "Exposure: relative in-vehicle PM2.5 from Delhi on-road microenvironment studies (e.g. Goel et al., 2015, Atmospheric Environment). Values are rounded estimates.";

export interface CommuteComparison {
  from: string;
  to: string;
  roundTripKm: number;
  co2SavedKgPerDay: number;
  co2SavedKgPerMonth: number;
  inhaledPm25ChangePct: number;
  inhaledMicrogramsPerDay: { from: number; to: number };
  extraMinutesPerDay: number;
  note: string;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Dose for one trip: ambient PM2.5 × in-vehicle factor × breathing rate × hours. */
export function commuteDose(
  mode: CommuteMode,
  km: number,
  ambientPm25: number,
): { micrograms: number; minutes: number } {
  const profile = COMMUTE[mode];
  const hours = km / profile.speedKmh;
  const micrograms = ambientPm25 * profile.exposureFactor * BREATHING_RATE_M3_PER_HOUR[profile.intensity] * hours;
  return { micrograms: Math.round(micrograms), minutes: Math.round(hours * 60) };
}

/** Compare a daily round-trip commute in two modes: emissions saved and PM2.5 inhaled. */
export function compareCommute(
  from: CommuteMode,
  to: CommuteMode,
  oneWayKm: number,
  ambientPm25: number,
  workdaysPerMonth = 22,
): CommuteComparison {
  const roundTripKm = round1(oneWayKm * 2);
  const a = commuteDose(from, roundTripKm, ambientPm25);
  const b = commuteDose(to, roundTripKm, ambientPm25);
  const co2SavedKgPerDay = round1((COMMUTE[from].co2KgPerKm - COMMUTE[to].co2KgPerKm) * roundTripKm);
  return {
    from: COMMUTE[from].label,
    to: COMMUTE[to].label,
    roundTripKm,
    co2SavedKgPerDay,
    co2SavedKgPerMonth: round1(co2SavedKgPerDay * workdaysPerMonth),
    inhaledPm25ChangePct: -percentReduction(a.micrograms, b.micrograms),
    inhaledMicrogramsPerDay: { from: a.micrograms, to: b.micrograms },
    extraMinutesPerDay: b.minutes - a.minutes,
    note: COMMUTE_SOURCES,
  };
}

export const HOME_ACTIONS = [
  "hepa_purifier",
  "diy_box_fan_filter",
  "windows_closed_peak",
  "kitchen_exhaust",
  "skip_incense_and_coils",
  "wet_mopping",
  "n95_mask_outdoors",
  "clean_heating",
  "induction_cooking",
  "no_waste_burning",
  "indoor_plants_myth",
] as const;
export type HomeAction = (typeof HOME_ACTIONS)[number];

export interface ActionImpact {
  action: HomeAction;
  title: string;
  /** Who it protects: your household's lungs, the city's air, or both. */
  benefit: "exposure" | "emissions" | "both" | "myth";
  impact: string;
  why: string;
  source: string;
}

export const ACTION_IMPACTS: Readonly<Record<HomeAction, Omit<ActionImpact, "action">>> = {
  hepa_purifier: {
    title: "Run a HEPA purifier in the bedroom",
    benefit: "exposure",
    impact: "Typically cuts indoor PM2.5 by 50–80% in a closed, correctly sized room.",
    why: "People spend ~8 hours asleep; cleaning the bedroom air protects the longest single exposure of the day.",
    source:
      "Randomised trials of portable HEPA cleaners (e.g. Chen et al., 2015, JAMA Internal Medicine; Indian/Chinese home studies).",
  },
  diy_box_fan_filter: {
    title: "Build a DIY box-fan filter",
    benefit: "exposure",
    impact: "Low-cost fan + filter units can remove a large share of room PM2.5 for under ₹2,500.",
    why: "A budget alternative when a branded purifier is unaffordable (Corsi–Rosenthal style box).",
    source: "Corsi–Rosenthal box evaluations (e.g. Dal Porto et al., 2022, Aerosol Science and Technology).",
  },
  windows_closed_peak: {
    title: "Keep windows shut during peak-pollution hours",
    benefit: "exposure",
    impact: "Can lower indoor PM2.5 to roughly half of outdoor levels versus near-equal levels with windows open.",
    why: "Smog infiltrates through open windows; ventilate only in the cleanest forecast window.",
    source: "Indoor/outdoor PM2.5 infiltration studies in Delhi homes; ratios vary by building tightness.",
  },
  kitchen_exhaust: {
    title: "Use a ducted kitchen exhaust or chimney every time you cook",
    benefit: "exposure",
    impact: "Frying and tadka can spike indoor PM2.5 several-fold; venting removes most of that spike.",
    why: "Cooking is the biggest indoor source in most Indian homes once windows are closed.",
    source: "Household cooking emission studies; WHO indoor air quality guidelines (household fuel combustion).",
  },
  skip_incense_and_coils: {
    title: "Skip incense, dhoop and mosquito coils on smoggy days",
    benefit: "exposure",
    impact: "One burning mosquito coil can emit as much PM2.5 as 75–137 cigarettes.",
    why: "Indoor smoke adds to outdoor smog you cannot escape; use plug-in repellents or nets instead.",
    source: "Liu et al., 2003, Environmental Health Perspectives.",
  },
  wet_mopping: {
    title: "Wet-mop instead of dry sweeping",
    benefit: "exposure",
    impact: "Avoids re-suspending settled dust that dry brooms throw back into the air.",
    why: "Settled smog particles become airborne again with every sweep.",
    source: "Indoor particle resuspension studies; general indoor air hygiene guidance.",
  },
  n95_mask_outdoors: {
    title: "Wear a well-fitted N95/FFP2 mask outdoors",
    benefit: "exposure",
    impact: "Filters ≥95% of fine particles when sealed; real-world fit usually still removes most PM2.5.",
    why: "Cloth and surgical masks leak around the edges and give little protection against PM2.5.",
    source: "NIOSH N95 certification; field fit-factor studies of respirators.",
  },
  clean_heating: {
    title: "Never burn wood, coal or an angithi indoors for warmth",
    benefit: "both",
    impact: "Removes a major source of indoor PM2.5 and carbon monoxide, and cuts neighbourhood smoke.",
    why: "Biomass and coal heating are among the biggest winter contributors to smog in north India.",
    source: "Source-apportionment studies of Delhi winter PM2.5 (biomass/coal combustion share).",
  },
  induction_cooking: {
    title: "Cook on induction where possible",
    benefit: "both",
    impact: "No combustion indoors, so no cooking-flame NO2 or particles.",
    why: "Gas flames emit nitrogen dioxide; induction is the cleanest option on the worst days.",
    source: "Indoor NO2 from gas stoves (e.g. Kashtan et al., 2024, Science Advances).",
  },
  no_waste_burning: {
    title: "Report and avoid open waste/leaf burning",
    benefit: "emissions",
    impact: "Open burning is a direct, local smog source that a community can stop.",
    why: "Each fire hurts the whole street; RWAs can arrange composting or municipal pickup.",
    source: "CPCB / GRAP guidelines prohibiting open burning during severe AQI.",
  },
  indoor_plants_myth: {
    title: "Myth: indoor plants clean smog",
    benefit: "myth",
    impact: "You would need hundreds of plants per room to match one small air purifier.",
    why: "Plants are lovely, but they are not an air-cleaning strategy during smog.",
    source: "Cummings & Waring, 2020, Journal of Exposure Science & Environmental Epidemiology.",
  },
};

export function describeActions(actions: readonly HomeAction[]): ActionImpact[] {
  return [...new Set(actions)].map((action) => ({ action, ...ACTION_IMPACTS[action] }));
}
