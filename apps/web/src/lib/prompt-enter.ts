/**
 * A prompt that was just sent fades in from slightly below where it sits (see .prompt-in in
 * index.css). The composer calls `markPromptSent` as it clears; the user's bubble asks
 * `promptEnterDelay` when it mounts, so only the bubble for a fresh send animates, never
 * one loaded from history.
 */

const MAX_AGE_MS = 2000;
const DURATION_MS = 320;

interface Sent {
  text: string;
  at: number;
  /** When the first bubble for this prompt mounted. */
  mountedAt?: number;
}

let sent: Sent | null = null;

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function markPromptSent(text: string): void {
  sent = reducedMotion() ? null : { text: normalize(text), at: performance.now() };
}

/**
 * The animation delay in ms for a bubble that is mounting, or null for no animation. The bubble
 * can mount twice, as the optimistic message and then the agent's echo. The second one joins the
 * animation where the first one is, with a negative delay, so it does not restart.
 */
export function promptEnterDelay(text: string): number | null {
  if (!sent || sent.text !== normalize(text)) return null;
  const now = performance.now();
  if (sent.mountedAt === undefined) {
    if (now - sent.at > MAX_AGE_MS) return null;
    sent.mountedAt = now;
    return 0;
  }
  const elapsed = now - sent.mountedAt;
  return elapsed < DURATION_MS ? -Math.round(elapsed) : null;
}
