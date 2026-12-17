import * as React from "react";
import {
  HELIX_VARIANTS,
  LATTICE_VARIANTS,
  LENS_VARIANTS,
  MORPH_VARIANTS,
  Orb,
  RING_VARIANTS,
  type OrbVariant,
} from "@/components/aicss/Orb";
import { cn } from "@/lib/utils";

const ALL_VARIANTS: OrbVariant[] = [
  ...LATTICE_VARIANTS,
  ...LENS_VARIANTS,
  ...RING_VARIANTS,
  ...HELIX_VARIANTS,
  ...MORPH_VARIANTS,
];

function randomVariant(): OrbVariant {
  return ALL_VARIANTS[Math.floor(Math.random() * ALL_VARIANTS.length)]!;
}

function formatElapsed(total: number): string {
  const s = Math.max(0, Math.floor(total));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}

/**
 * The agent's working indicator: one of the aicss thinking orbs, picked at random for each
 * turn, a verb, and the time since the turn started in whole seconds.
 */
export function OrbProgress({
  label,
  startedAt,
  className,
}: {
  label: string;
  /** When the turn started (ms since epoch). */
  startedAt?: number;
  className?: string;
}) {
  // Chosen once per mount; the parent keys this by turn, so each turn gets a new orb.
  const [variant] = React.useState(randomVariant);
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  const elapsed = startedAt ? (now - startedAt) / 1000 : 0;

  return (
    <span
      role="status"
      aria-label={`${label}, ${formatElapsed(elapsed)}`}
      className={cn("blur-in inline-flex items-center gap-2.5 text-sm text-muted-foreground", className)}
      // The orb inks with --orb-fg; follow the app's text colour instead of the OS theme.
      style={{ "--orb-fg": "var(--foreground)" } as React.CSSProperties}
    >
      <Orb variant={variant} size={18} label={label} />
      <span className="font-medium">{label}</span>
      <span aria-hidden="true" className="text-muted-foreground/70 tabular-nums">
        {formatElapsed(elapsed)}
      </span>
    </span>
  );
}
