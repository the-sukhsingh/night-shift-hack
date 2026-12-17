import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Bug01Icon,
  GitCompareIcon,
  HierarchySquare01Icon,
  TestTube01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import * as React from "react";
import { cn } from "@/lib/utils";

export interface Suggestion {
  label: string;
  icon: IconSvgElement;
}

export const SUGGESTIONS: Suggestion[] = [
  { label: "Explain the project structure", icon: HierarchySquare01Icon },
  { label: "Review my uncommitted changes", icon: GitCompareIcon },
  { label: "Find and fix failing tests", icon: Bug01Icon },
  { label: "Write tests for untested code", icon: TestTube01Icon },
];

/**
 * Starting prompts as a row of pills under the message box. The row scrolls sideways
 * when it is wider than the column; arrow buttons appear on the side that has more.
 * With `arrowsOutside` the arrows sit beyond the row's edges, so the pills line up with the message box.
 */
export function SuggestionChips({
  suggestions = SUGGESTIONS,
  onPick,
  disabled,
  className,
  arrowsOutside = false,
}: {
  suggestions?: Suggestion[];
  onPick: (text: string) => void;
  disabled?: boolean;
  className?: string;
  /** Place the arrows outside the row on wide screens; narrow screens keep them inline. */
  arrowsOutside?: boolean;
}) {
  const rowRef = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState({ start: false, end: false });

  const measure = React.useCallback(() => {
    const el = rowRef.current;
    if (!el) return;
    setEdges({
      start: el.scrollLeft > 1,
      end: el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
    });
  }, []);

  React.useEffect(() => {
    measure();
    const el = rowRef.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const scrollBy = (dir: 1 | -1) => {
    const el = rowRef.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    // Padding lives on the outer box so the arrows centre on the pills, not on the padded area.
    <div className={className}>
    <div className="relative flex items-center gap-1">
      {edges.start && (
        <ScrollButton label="Show earlier suggestions" icon={ArrowLeft01Icon} onClick={() => scrollBy(-1)} className={arrowsOutside ? "lg:absolute lg:top-1/2 lg:right-full lg:mr-2 lg:-translate-y-1/2" : undefined} />
      )}
      <div
        ref={rowRef}
        onScroll={measure}
        // The pills keep a few pixels of room for their shadows; the negative margin keeps their edges in line with the message box.
        style={{ maskImage: fadeMask(edges), WebkitMaskImage: fadeMask(edges) }}
        className="-mx-1 flex min-w-0 flex-1 gap-2 overflow-x-auto overscroll-x-contain px-1 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {suggestions.map((s) => (
          <button
            key={s.label}
            type="button"
            disabled={disabled}
            onClick={() => onPick(s.label)}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-control px-4 text-sm font-medium text-foreground shadow-[0_0_0_1px_rgb(0_0_0/0.03),0_1px_3px_rgb(0_0_0/0.05),0_3px_10px_-2px_rgb(0_0_0/0.05)] outline-none hover:bg-surface-hover dark:bg-muted dark:shadow-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            <HugeiconsIcon icon={s.icon} size={16} strokeWidth={1.5} className="shrink-0 text-foreground" />
            {s.label}
          </button>
        ))}
      </div>
      {edges.end && (
        <ScrollButton label="Show more suggestions" icon={ArrowRight01Icon} onClick={() => scrollBy(1)} className={arrowsOutside ? "lg:absolute lg:top-1/2 lg:left-full lg:ml-2 lg:-translate-y-1/2" : undefined} />
      )}
    </div>
    </div>
  );
}

/** Fades the row out on the sides that have more pills, instead of cutting a pill mid-word. */
function fadeMask(edges: { start: boolean; end: boolean }): string | undefined {
  if (!edges.start && !edges.end) return undefined;
  const start = edges.start ? "transparent, black 32px" : "black";
  const end = edges.end ? "black calc(100% - 32px), transparent" : "black";
  return `linear-gradient(to right, ${start}, ${end})`;
}

function ScrollButton({ label, icon, onClick, className }: { label: string; icon: IconSvgElement; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary",
        className,
      )}
    >
      <HugeiconsIcon icon={icon} size={16} strokeWidth={1.5} />
    </button>
  );
}
