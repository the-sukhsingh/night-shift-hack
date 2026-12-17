import type { ReasoningEffortLevel } from "../components/aicss/ReasoningEffort.js";

export type { ReasoningEffortLevel };

export const EFFORT_LEVELS: ReasoningEffortLevel[] = ["low", "medium", "high", "xhigh"];

export const EFFORT_LABELS: Record<ReasoningEffortLevel, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
};

/** Where each name agents use sits on one scale, so the slider's four stops can map onto any list. */
function rank(id: string): number | null {
  const v = id.toLowerCase().replace(/[\s_-]/g, "");
  if (v === "none" || v === "off" || v === "minimal" || v === "min") return 0;
  if (v === "low") return 1;
  if (v === "medium" || v === "med" || v === "default") return 2;
  if (v === "high") return 3;
  if (v === "xhigh" || v === "extrahigh" || v === "max" || v === "maximum" || v === "ultra") return 4;
  return null;
}

/**
 * The model's own effort id closest to the chosen level, or undefined when the model has none.
 * Ties go to the lower effort, so the agent never works harder than asked.
 */
export function pickEffort(level: ReasoningEffortLevel, efforts: string[] | undefined): string | undefined {
  if (!efforts || efforts.length === 0) return undefined;
  const want = EFFORT_LEVELS.indexOf(level) + 1;
  let best: { id: string; dist: number; r: number } | undefined;
  for (const id of efforts) {
    const r = rank(id);
    if (r === null) continue;
    const dist = Math.abs(r - want);
    if (!best || dist < best.dist || (dist === best.dist && r < best.r)) best = { id, dist, r };
  }
  return best?.id;
}

const EFFORT_KEY = "browcode-reasoning-effort";

export function readEffort(): ReasoningEffortLevel {
  try {
    const raw = localStorage.getItem(EFFORT_KEY);
    return EFFORT_LEVELS.includes(raw as ReasoningEffortLevel) ? (raw as ReasoningEffortLevel) : "medium";
  } catch {
    return "medium";
  }
}

export function saveEffort(level: ReasoningEffortLevel): void {
  try {
    localStorage.setItem(EFFORT_KEY, level);
  } catch {
    // storage unavailable; the choice still applies until reload
  }
}
