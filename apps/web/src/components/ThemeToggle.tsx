import { ThemeBarIcon } from "./icons/bar-icons.js";
import { cn } from "cn";
import { toggleTheme, useTheme } from "@/lib/theme";

export function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  const label = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";

  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={toggleTheme}
      className={cn(
        "btn-tactile grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary",
        className,
      )}
    >
      {/* One icon for both themes; mirrored in dark so the hatched half swaps sides. */}
      <ThemeBarIcon className={cn("size-4", theme === "dark" && "-scale-x-100")} />
    </button>
  );
}
