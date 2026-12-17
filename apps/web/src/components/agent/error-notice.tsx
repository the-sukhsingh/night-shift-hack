import { Alert02Icon, ArrowDown01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import * as React from "react";
import { cn } from "@/lib/utils";

export interface AgentErrorView {
  title: string;
  message: string;
  /** The raw error, shown only when the user asks for details. */
  details?: string;
}

/** Drops "SomethingError: " prefixes and stack frames, keeping the sentence a person can act on. */
function cleanLine(text: string): string {
  const firstPart = text.split(/\\n|\n/)[0] ?? text;
  const withoutStack = firstPart.replace(/\s+at\s+\S.*$/, "");
  return withoutStack.replace(/^[A-Za-z]*Error:\s*/, "").trim();
}

function pickMessage(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as { message?: unknown; data?: unknown; error?: unknown; name?: unknown };
  return (
    pickMessage(v.data) ??
    pickMessage(v.error) ??
    (typeof v.message === "string" ? v.message : undefined) ??
    (typeof v.name === "string" && v.name !== "UnknownError" ? v.name : undefined)
  );
}

/** Turns an agent error (often JSON with a stack trace) into a title, one sentence and optional details. */
export function describeAgentError(raw: string): AgentErrorView {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = undefined;
  }
  const source = pickMessage(parsed) ?? raw;
  const line = cleanLine(source);

  let details: string | undefined;
  if (parsed !== undefined) {
    details = JSON.stringify(parsed, null, 2).replace(/\\n/g, "\n");
  } else if (raw.trim() !== line) {
    details = raw;
  }

  const model = /Model not found:\s*(\S+?)\.(?:\s|$)(?:\s*Did you mean:?\s*(\S+?)\??(?:\s|$))?/i.exec(source);
  if (model) {
    const suggestion = model[2] ? ` Did you mean ${model[2]}?` : "";
    return {
      title: "This model is not available",
      message: `The agent could not find ${model[1]}. Pick another model below.${suggestion}`,
      details,
    };
  }
  if (/sign in|log ?in|authenticat|api key/i.test(line)) {
    return { title: "Sign-in needed", message: line, details };
  }
  return { title: "The agent stopped", message: line || "Something went wrong.", details };
}

/** A compact, dismissible error card shown above the message box. */
export function ErrorNotice({
  title,
  message,
  details,
  tone = "danger",
  onDismiss,
  className,
}: AgentErrorView & { tone?: "danger" | "warning"; onDismiss?: () => void; className?: string }) {
  const [open, setOpen] = React.useState(false);
  const detailsId = React.useId();
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col gap-2 rounded-2xl bg-control px-3.5 py-3 text-sm shadow-[0_0_0_1px_rgb(0_0_0/0.04),0_1px_3px_rgb(0_0_0/0.05),0_4px_14px_-2px_rgb(0_0_0/0.06)] dark:bg-muted dark:shadow-none",
        className,
      )}
    >
      <div className="flex items-start gap-2.5">
        <HugeiconsIcon
          icon={Alert02Icon}
          size={16}
          strokeWidth={1.5}
          className={cn("mt-0.5 shrink-0", tone === "danger" ? "text-danger-fg" : "text-warning-fg")}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="font-semibold text-foreground">{title}</p>
          <p className="text-muted-foreground wrap-break-word">{message}</p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {details && (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={detailsId}
              onClick={() => setOpen((v) => !v)}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground outline-none hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
            >
              Details
              <HugeiconsIcon
                icon={ArrowDown01Icon}
                size={12}
                strokeWidth={1.75}
                className={cn("transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")}
              />
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              aria-label="Dismiss"
              onClick={onDismiss}
              className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-surface-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
            >
              <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>
      {open && details && (
        <pre
          id={detailsId}
          className="ml-6.5 max-h-48 overflow-auto rounded-lg bg-background px-3 py-2 font-mono text-xs whitespace-pre-wrap text-muted-foreground"
        >
          {details}
        </pre>
      )}
    </div>
  );
}
