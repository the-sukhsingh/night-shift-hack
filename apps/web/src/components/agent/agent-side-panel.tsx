import * as React from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useBrowcodeStore, type AgentPanelTab } from "../../stores/browcode-store.js";
import { GitPanel } from "../GitPanel.js";
import { SidebarRightIcon } from "../icons/bar-icons.js";
import { TerminalPanel } from "../TerminalPanel.js";
import { ChangesPanel } from "./changes-panel.js";

const TABS: Array<{ id: AgentPanelTab; label: string }> = [
  { id: "changes", label: "Changes" },
  { id: "git", label: "Source control" },
  { id: "terminal", label: "Terminal" },
];

/** The right panel of Agent mode: what changed, source control, and a terminal. */
export function AgentSidePanel() {
  const tab = useBrowcodeStore((s) => s.agentPanel.tab);
  const setAgentPanel = useBrowcodeStore((s) => s.setAgentPanel);
  const changeCount = useBrowcodeStore((s) => s.gitStatus?.files.length ?? 0);

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-2">
        <div className="tabs-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto" role="tablist" aria-label="Side panel">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setAgentPanel({ tab: t.id })}
              className={cn(
                "btn-tactile flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary",
                tab === t.id ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              {t.id === "changes" && changeCount > 0 && (
                <span className="rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground tabular-nums">
                  {changeCount}
                </span>
              )}
            </button>
          ))}
        </div>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label="Hide side panel" onClick={() => setAgentPanel({ open: false })} />
            }
          >
            <SidebarRightIcon className="size-4" />
          </TooltipTrigger>
          <TooltipContent>Hide side panel</TooltipContent>
        </Tooltip>
      </div>

      <div className="min-h-0 flex-1" role="tabpanel">
        {tab === "changes" && <ChangesPanel />}
        {tab === "git" && <GitPanel onOpenDiff={() => setAgentPanel({ tab: "changes" })} />}
        {tab === "terminal" && <TerminalPanel onHide={() => setAgentPanel({ open: false })} />}
      </div>
    </div>
  );
}
