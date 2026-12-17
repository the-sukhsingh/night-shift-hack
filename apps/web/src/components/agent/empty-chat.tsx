import { cn } from "@/lib/utils";
import { BrowcodeMark } from "../BrowcodeLogo.js";

/** What a new chat shows above the message box: the mark, one question and one line of hints. */
export function EmptyChat({
  compact = false,
  hint,
}: {
  /** The narrow sidebar version: no logo, smaller heading. */
  compact?: boolean;
  hint: React.ReactNode;
}) {
  return (
    <div className={cn("mx-auto flex w-full max-w-md flex-col items-center text-center", compact ? "gap-3 py-6" : "gap-4 py-12")}>
      {!compact && <BrowcodeMark size={36} />}
      <h2 className={cn("font-semibold text-foreground", compact ? "text-base" : "text-2xl")}>What should we work on?</h2>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
