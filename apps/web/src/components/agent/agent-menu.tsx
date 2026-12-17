import type { AgentAdapterInfo } from "@nightshift/protocol";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { AgentLogo } from "@/components/agent/agent-logo";
import { summarizeAgent } from "../../lib/agent-status.js";
import { useBrowcodeStore } from "../../stores/browcode-store.js";

function Row({ adapter: a, subtitle }: { adapter: AgentAdapterInfo; subtitle: string }) {
  return (
    <>
      <span className="grid size-7 shrink-0 place-items-center rounded-md bg-muted/70 text-foreground">
        <AgentLogo id={a.id} className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate font-medium text-foreground">{a.displayName}</span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">{subtitle}</span>
      </span>
    </>
  );
}

/**
 * The agent list in the pickers: agents that can run are selectable, the rest sit under "Needs setup"
 * and open the Manage agents dialog instead of looking disabled.
 */
export function AgentMenuBody({
  adapters,
  activeId,
  onSelect,
  onManage,
  label = "Agent for this chat",
}: {
  adapters: AgentAdapterInfo[];
  activeId: string;
  /** Absent when the chat already has messages and keeps its agent. */
  onSelect?: (adapterId: string) => void;
  onManage?: () => void;
  label?: string;
}) {
  const auth = useBrowcodeStore((s) => s.agentAuth);
  const ready = adapters.filter((a) => summarizeAgent(a, auth[a.id]).ready);
  const setup = adapters.filter((a) => !summarizeAgent(a, auth[a.id]).ready);

  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        {adapters.length === 0 && <p className="px-1.5 py-2 text-sm text-muted-foreground">Connecting…</p>}
        <DropdownMenuRadioGroup value={activeId} onValueChange={(v) => onSelect?.(String(v))}>
          {ready.map((a) => (
            <DropdownMenuRadioItem
              key={a.id}
              value={a.id}
              disabled={!onSelect && a.id !== activeId}
              closeOnClick
              className="gap-2.5 py-1.5"
            >
              <Row adapter={a} subtitle={a.version ? `Ready · ${a.version}` : "Ready"} />
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>

      {setup.length > 0 && (
        <DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Needs setup</DropdownMenuLabel>
          {setup.map((a) => (
            <DropdownMenuItem key={a.id} onClick={onManage} className="gap-2.5 py-1.5 opacity-90">
              <Row adapter={a} subtitle={summarizeAgent(a, auth[a.id]).label} />
              <span className="shrink-0 pr-1 text-xs font-medium text-primary">Set up</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      )}

      {onManage && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onManage} className="py-1.5 text-muted-foreground">
            Models and agents…
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}
