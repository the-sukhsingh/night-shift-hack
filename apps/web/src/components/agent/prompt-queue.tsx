import { Attachment as PaperclipIcon, Play as PlayIcon, Cancel as XIcon } from "@/components/icons/huge";
import { Button } from "@/components/ui/button";
import type { QueuedPrompt } from "../../stores/browcode-store.js";

/**
 * Prompts waiting for the agent to finish. They are sent one at a time, in order.
 * After the user stops the agent the queue pauses until they resume it.
 */
export function PromptQueue({
  items,
  paused,
  onRemove,
  onResume,
}: {
  items: QueuedPrompt[];
  paused: boolean;
  onRemove: (id: string) => void;
  onResume: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 pt-2" role="region" aria-label="Queued messages">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {paused ? `Queue paused · ${items.length} waiting` : `${items.length} queued`}
        </span>
        {paused && (
          <Button size="xs" variant="ghost" className="h-6 gap-1 px-2 text-xs" onClick={onResume}>
            <PlayIcon weight="fill" className="size-3" />
            Resume
          </Button>
        )}
      </div>
      <ol className="flex max-h-32 flex-col gap-1 overflow-y-auto overscroll-contain">
        {items.map((item, index) => (
          <li
            key={item.id}
            className="group/queued flex min-h-8 items-center gap-2 rounded-lg bg-control py-1 pr-1 pl-2.5 shadow-xs ring-1 ring-line"
          >
            <span className="w-3 shrink-0 text-xs text-muted-foreground tabular-nums">{index + 1}</span>
            <span className="min-w-0 flex-1 truncate text-sm" title={item.text}>
              {item.text || "(attachments only)"}
            </span>
            {item.attachments.length > 0 && (
              <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground tabular-nums">
                <PaperclipIcon className="size-3" />
                {item.attachments.length}
              </span>
            )}
            <Button
              size="icon-xs"
              variant="ghost"
              className="shrink-0 rounded-md text-muted-foreground"
              aria-label={`Remove queued message ${index + 1}`}
              onClick={() => onRemove(item.id)}
            >
              <XIcon className="size-3.5" />
            </Button>
          </li>
        ))}
      </ol>
    </div>
  );
}
