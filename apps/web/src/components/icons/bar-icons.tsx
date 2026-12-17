import type { SVGProps } from "react";

/**
 * Minimal line icons for the top and status bars. One 16px grid, a 1.25px
 * stroke, round caps and joins, no fills. They inherit `currentColor`.
 */
function make(paths: React.ReactNode) {
  return function BarIcon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg
        viewBox="0 0 16 16"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        {...props}
      >
        {paths}
      </svg>
    );
  };
}

/**
 * Panel icons: a squircle with one divider on the side the panel sits on.
 * 13 units wide on the 16 grid (1.5 padding), corner radius 3.25. The divider runs
 * edge to edge at the same stroke as the outline.
 */
export const SidebarIcon = make(
  <>
    <rect x="1.5" y="1.5" width="13" height="13" rx="3.25" />
    <path d="M5.25 1.6v12.8" />
  </>,
);

export const SidebarRightIcon = make(
  <>
    <rect x="1.5" y="1.5" width="13" height="13" rx="3.25" />
    <path d="M10.75 1.6v12.8" />
  </>,
);

/** A bare prompt, ">_", at the same stroke as every other bar icon. */
export const TerminalBarIcon = make(
  <>
    <path d="m2.75 4.5 4.5 3.5-4.5 3.5" />
    <path d="M9 12.25h4.5" />
  </>,
);
export const ChatBarIcon = make(<path d="M13.5 8a5.5 5.5 0 0 1-8.1 4.85l-2.9.65.7-2.7A5.5 5.5 0 1 1 13.5 8Z" />);

export const SearchBarIcon = make(
  <>
    <circle cx="7" cy="7" r="4.25" />
    <path d="m10.25 10.25 3 3" />
  </>,
);

export const SignOutIcon = make(
  <>
    <path d="M6.5 2.75H4.25a1.5 1.5 0 0 0-1.5 1.5v7.5a1.5 1.5 0 0 0 1.5 1.5H6.5" />
    <path d="m9.5 5.25 2.75 2.75-2.75 2.75M12.25 8H6.25" />
  </>,
);

export const BranchIcon = make(
  <>
    <circle cx="4.5" cy="3.75" r="1.5" />
    <circle cx="4.5" cy="12.25" r="1.5" />
    <circle cx="11.5" cy="6.25" r="1.5" />
    <path d="M4.5 5.25v5.5M11.5 7.75c0 2-1.25 3-3.5 3H4.5" />
  </>,
);

export const FolderBarIcon = make(
  <path d="M2.5 4.75a1.25 1.25 0 0 1 1.25-1.25h2.6l1.4 1.5h4.5a1.25 1.25 0 0 1 1.25 1.25v5.5a1.25 1.25 0 0 1-1.25 1.25H3.75a1.25 1.25 0 0 1-1.25-1.25Z" />,
);

export const LockBarIcon = make(
  <>
    <rect x="3.5" y="7" width="9" height="6.5" rx="1.75" />
    <path d="M5.5 7V5.25a2.5 2.5 0 0 1 5 0V7" />
  </>,
);

export const BoltBarIcon = make(<path d="M8.75 2 4 8.75h3.5L7.25 14 12 7.25H8.5L8.75 2Z" />);

/** The agent: a four-point spark. */
export const SparkIcon = make(
  <path d="M8 2.5c.4 3.1 2.4 5.1 5.5 5.5-3.1.4-5.1 2.4-5.5 5.5C7.6 10.4 5.6 8.4 2.5 8 5.6 7.6 7.6 5.6 8 2.5Z" />,
);

/**
 * Theme: a circle split down the middle with hatching on one half. Drawn on a 24 grid,
 * so the stroke is 1.875 to match the 1.25 weight of the 16-grid icons.
 */
export function ThemeBarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.875"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0" />
      <path d="M12 3l0 18" />
      <path d="M12 9l4.65 -4.65" />
      <path d="M12 14.3l7.37 -7.37" />
      <path d="M12 19.6l8.85 -8.85" />
    </svg>
  );
}

export const SunBarIcon = make(
  <>
    <circle cx="8" cy="8" r="2.5" />
    <path d="M8 2v1.25M8 12.75V14M2 8h1.25M12.75 8H14M3.75 3.75l.9.9M11.35 11.35l.9.9M12.25 3.75l-.9.9M4.65 11.35l-.9.9" />
  </>,
);

/**
 * The crescent's mass sits low and to the left of its circle, so drawn as-is it jumps sideways
 * when swapped with the centered sun. The offset moves its visual center close to (8, 8).
 */
export const MoonBarIcon = make(
  <path transform="translate(0.9 -0.9)" d="M13 9.4A5.25 5.25 0 0 1 6.6 3a5.25 5.25 0 1 0 6.4 6.4Z" />,
);

export const CaretDownBarIcon = make(<path d="m4.5 6.25 3.5 3.5 3.5-3.5" />);

export const CheckBarIcon = make(<path d="m3.5 8.5 3 3 6-7" />);

export const FilesBarIcon = make(
  <>
    <path d="M4.25 2.75h4.5l3 3v7a1 1 0 0 1-1 1h-6.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z" />
    <path d="M8.5 2.9v2.6a.5.5 0 0 0 .5.5h2.6" />
  </>,
);

export const CodeBarIcon = make(<path d="m5.75 4.75-3 3.25 3 3.25M10.25 4.75l3 3.25-3 3.25" />);
export const KeyboardBarIcon = make(
  <>
    <rect x="1.75" y="3.75" width="12.5" height="8.5" rx="2.25" />
    <path d="M4.75 6.75h.5M7.75 6.75h.5M10.75 6.75h.5M5.5 9.5h5" />
  </>,
);