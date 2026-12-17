interface BrowcodeMarkProps {
  size?: number;
  /** On the black tile (the app icon). Off draws just the cut b in the current text colour. */
  framed?: boolean;
  className?: string;
}

/** A clean geometric lowercase b with a rounded stem cap and circular counter. */
const GEOMETRIC_B =
  "M9.9 8a1.8 1.8 0 0 1 3.6 0v5.32a6.6 6.6 0 1 1-3.6 5.88Zm6.6 8.2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z";

/**
 * The Browcode mark. Framed, the b sits on a rounded squircle tile with a subtle edge, so it stays
 * visible on both light and dark backgrounds. Colours come from the `--brand-*` tokens in `index.css`.
 */
export function BrowcodeMark({ size = 24, framed = true, className = "" }: BrowcodeMarkProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={framed ? "0 0 32 32" : "9 5.5 15 21"}
      width={framed ? size : (size * 15) / 21}
      height={size}
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      {framed ? (
        <>
          <rect x="0.5" y="0.5" width="31" height="31" rx="8.5" fill="var(--brand-ink)" stroke="var(--brand-edge)" />
          <g transform="translate(-0.5 0)">
            <path fillRule="evenodd" d={GEOMETRIC_B} fill="var(--brand-paper)" />
          </g>
        </>
      ) : (
        <path fillRule="evenodd" d={GEOMETRIC_B} fill="currentColor" />
      )}
    </svg>
  );
}

/** The name, set in Plus Jakarta Sans 600 and lowercase to match the mark's lowercase b. */
export function BrowcodeWordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-wordmark font-semibold tracking-[-0.03em] leading-none ${className}`.trim()}>
      browcode
    </span>
  );
}
