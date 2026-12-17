import type { AgentContextAttachment, AgentMessage, AgentPermissionRequest } from "@nightshift/protocol";
import { FileCode as FileCodeIcon, Folder as FolderIcon, Loading as LoaderCircleIcon, SecurityWarning as ShieldAlertIcon, SourceCode as SourceCodeIcon } from "@/components/icons/huge";
import * as React from "react";
import { promptEnterDelay } from "@/lib/prompt-enter";
import { cn } from "@/lib/utils";
import { AgentComposer, type WorkspaceSkill } from "@/components/agent/agent-composer";
import {
  changedFiles,
  contextUsage,
  isEditTool,
  latestTodos,
  messageSources,
} from "@/components/agent/agent-data";
import { AgentHeader } from "@/components/agent/agent-header";
import { EmptyChat } from "@/components/agent/empty-chat";
import { describeAgentError, ErrorNotice } from "@/components/agent/error-notice";
import { PromptQueue } from "@/components/agent/prompt-queue";
import { QuestionPrompt } from "@/components/agent/question-prompt";
import { SuggestionChips } from "@/components/agent/suggestion-chips";
import { pickEffort } from "@/lib/effort";
import {
  MessageText,
  Sources,
  StepList,
  WorkspaceRootContext,
} from "@/components/agent/message-parts";
import {
  ChangesTree,
  CheckpointMarker,
  ContextIndicator,
  RestoredMarker,
  TodoQueue,
} from "@/components/agent/session-elements";
import { OrbProgress } from "@/components/agent/orb-progress";
import { ToolApproval } from "@/components/agents/tool-approval";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Kbd } from "@/components/ui/kbd";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  useMessageScroller,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { useBrowcodeStore } from "../stores/browcode-store.js";

/**
 * The agent chat. `sidebar` is the narrow panel beside the editor in IDE mode; `full` is the
 * chats-only layout of Agent mode: a centered column, no code or file panels.
 */
export function AgentChatPanel({ layout = "sidebar" }: { layout?: "sidebar" | "full" }) {
  const full = layout === "full";
  const column = full ? "mx-auto w-full max-w-3xl" : "";
  // One gutter for the whole conversation: messages, dock, queue, errors, composer and
  // chips all start and end on this edge, in both layouts.
  const gutter = full ? "px-4" : "px-3";
  const transport = useBrowcodeStore((s) => s.transport);
  const sessionInfo = useBrowcodeStore((s) => s.sessionInfo);
  const adapters = useBrowcodeStore((s) => s.adapters);
  const agentMode = useBrowcodeStore((s) => s.agentMode);
  const models = useBrowcodeStore((s) => s.models);
  const selectedModels = useBrowcodeStore((s) => s.selectedModels);
  const draftAdapterId = useBrowcodeStore((s) => s.draftAdapterId);
  const sessions = useBrowcodeStore((s) => s.agentSessions);
  const activeSessionId = useBrowcodeStore((s) => s.activeAgentSessionId);
  const messagesBySession = useBrowcodeStore((s) => s.messagesBySession);
  const pendingPermissions = useBrowcodeStore((s) => s.pendingPermissions);
  const pendingQuestions = useBrowcodeStore((s) => s.pendingQuestions);
  const agentError = useBrowcodeStore((s) => s.agentError);
  const selectionContext = useBrowcodeStore((s) => s.selectionContext);

  const openFile = useBrowcodeStore((s) => s.openFile);
  const startNewChat = useBrowcodeStore((s) => s.startNewChat);
  const setDraftAdapter = useBrowcodeStore((s) => s.setDraftAdapter);
  const clearAgentError = useBrowcodeStore((s) => s.clearAgentError);
  const refreshModels = useBrowcodeStore((s) => s.refreshModels);
  const selectAgentSession = useBrowcodeStore((s) => s.selectAgentSession);
  const deleteAgentSession = useBrowcodeStore((s) => s.deleteAgentSession);
  const renameAgentSession = useBrowcodeStore((s) => s.renameAgentSession);
  const revertAgentSession = useBrowcodeStore((s) => s.revertAgentSession);
  const unrevertAgentSession = useBrowcodeStore((s) => s.unrevertAgentSession);
  const sendAgentPrompt = useBrowcodeStore((s) => s.sendAgentPrompt);
  const queueAgentPrompt = useBrowcodeStore((s) => s.queueAgentPrompt);
  const removeQueuedPrompt = useBrowcodeStore((s) => s.removeQueuedPrompt);
  const resumeAgentQueue = useBrowcodeStore((s) => s.resumeAgentQueue);
  const queuedPrompts = useBrowcodeStore((s) => s.queuedPrompts);
  const queuePaused = useBrowcodeStore((s) => s.queuePaused);
  const abortAgentPrompt = useBrowcodeStore((s) => s.abortAgentPrompt);
  const respondPermission = useBrowcodeStore((s) => s.respondPermission);
  const respondQuestion = useBrowcodeStore((s) => s.respondQuestion);
  const setManageAgentsOpen = useBrowcodeStore((s) => s.setManageAgentsOpen);
  const setAgentMode = useBrowcodeStore((s) => s.setAgentMode);
  const setSelectedModel = useBrowcodeStore((s) => s.setSelectedModel);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;
  // A chat keeps the agent it started with; with no chat open, the picker's choice applies.
  const activeAdapterId = activeSession?.adapterId ?? draftAdapterId;
  const adapter = adapters.find((a) => a.id === activeAdapterId);
  const agentModels = React.useMemo(
    () => models.filter((m) => (m.adapterId ?? "opencode") === activeAdapterId),
    [models, activeAdapterId],
  );
  const selectedModel = selectedModels[activeAdapterId] ?? null;
  const reasoningEffort = useBrowcodeStore((s) => s.reasoningEffort);
  const setReasoningEffort = useBrowcodeStore((s) => s.setReasoningEffort);
  // The selected model's effort levels; ACP agents set effort per chat, so any of their models carries it.
  const currentModel = agentModels.find(
    (m) => m.providerId === selectedModel?.providerId && m.modelId === selectedModel?.modelId,
  );
  const effortLevels = (currentModel ?? (activeAdapterId !== "opencode" ? agentModels[0] : undefined))?.efforts;
  const effortSupported = pickEffort(reasoningEffort, effortLevels) !== undefined;
  const canRestore = adapter?.capabilities.checkpoints !== false;
  const allMessages = activeSessionId ? (messagesBySession[activeSessionId] ?? []) : [];
  const isRunning = activeSession?.status === "running";
  const rootPath = sessionInfo?.workspace?.rootPath;

  // A restored checkpoint hides everything from the reverted message onward.
  const revertIdx = activeSession?.revertMessageId
    ? allMessages.findIndex((m) => m.id === activeSession.revertMessageId)
    : -1;
  const messages = revertIdx >= 0 ? allMessages.slice(0, revertIdx) : allMessages;
  const hiddenCount = revertIdx >= 0 ? allMessages.length - revertIdx : 0;

  const sessionPermissions = pendingPermissions.filter(
    (p) => !activeSessionId || p.sessionId === activeSessionId,
  );
  const sessionQuestions = pendingQuestions.filter((q) => !activeSessionId || q.sessionId === activeSessionId);
  // OpenCode writes one assistant message per step; a turn reads as one reply, so they render merged.
  const turns = React.useMemo(() => mergeAssistantRuns(messages), [messages]);
  const lastAssistant = [...turns].reverse().find((m) => m.role === "assistant");
  const lastIsUser = messages[messages.length - 1]?.role === "user";
  const lastUser = [...messages].reverse().find((m) => m.role === "user");

  const errorView = React.useMemo(() => (agentError ? describeAgentError(agentError) : null), [agentError]);
  const isEmpty = messages.length === 0 && hiddenCount === 0 && sessionPermissions.length === 0 && sessionQuestions.length === 0;

  const usage = React.useMemo(() => contextUsage(allMessages, models), [allMessages, models]);
  const todos = React.useMemo(() => latestTodos(messages), [messages]);
  // Agent mode shows chats only, so the list of changed files (which opens code) is left out.
  const files = React.useMemo(() => (full ? [] : changedFiles(messages)), [messages, full]);
  const showDock = todos.length > 0 || files.length > 0;

  // OpenCode's model list can miss the first load (it fetches its catalogue on start); try again
  // once whenever the agent is ready and the list is still empty.
  const modelsMissing = agentModels.length === 0;
  React.useEffect(() => {
    if (transport && adapter?.available && activeAdapterId === "opencode" && modelsMissing) void refreshModels("opencode");
  }, [transport, adapter?.available, activeAdapterId, modelsMissing, refreshModels]);

  const chooseAgent = (adapterId: string) => {
    setDraftAdapter(adapterId);
    // An empty chat belongs to the agent it was made with, so switching starts a fresh one.
    if (activeSession && activeSession.adapterId !== adapterId) startNewChat();
  };

  const handleOpenFile = (fp: string, line?: number) => {
    if (full) return;
    const rel = rootPath && fp.replace(/\\/g, "/").toLowerCase().startsWith(rootPath.replace(/\\/g, "/").toLowerCase())
      ? fp.replace(/\\/g, "/").slice(rootPath.replace(/\\/g, "/").replace(/\/$/, "").length + 1)
      : fp;
    void openFile(rel, { line });
  };

  // Skills installed in this folder: a SKILL.md under a known skills root. The first root
  // wins when the same skill is installed in more than one place.
  const listSkills = React.useCallback(async (): Promise<WorkspaceSkill[]> => {
    if (!transport) return [];
    const roots = [".agents/skills", ".claude/skills", ".opencode/skills", "skills"];
    const found: WorkspaceSkill[] = [];
    const seen = new Set<string>();
    for (const source of roots) {
      let entries;
      try {
        entries = (await transport.rpc.call("fs.listDir", { path: source })).entries;
      } catch {
        continue;
      }
      const dirs = entries.filter((e) => e.type === "dir").sort((a, b) => a.name.localeCompare(b.name));
      for (const dir of dirs) {
        const path = `${source}/${dir.name}/SKILL.md`;
        let content: string;
        try {
          content = (await transport.rpc.call("fs.readFile", { path, maxBytes: 4096 })).content;
        } catch {
          continue;
        }
        const meta = parseSkillFrontmatter(content);
        const name = meta.name ?? dir.name;
        if (seen.has(name)) continue;
        seen.add(name);
        found.push({ name, description: meta.description, path, source });
      }
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }, [transport]);

  return (
    <WorkspaceRootContext.Provider value={rootPath}>
    <TooltipProvider delay={400}>
      <div
        className={
          full
            ? "flex h-full min-h-0 flex-col bg-background [&_[data-slot=trace-line]]:text-sm"
            : "flex h-full min-h-0 flex-col border-l bg-sidebar text-sidebar-foreground [&_[data-slot=trace-line]]:text-sm"
        }
      >
        {!full && (
        <AgentHeader
          adapters={adapters}
          activeAdapterId={activeAdapterId}
          onSelectAdapter={allMessages.length === 0 ? chooseAgent : undefined}
          onManageAgents={() => setManageAgentsOpen(true)}
          isRunning={isRunning}
          sessions={sessions}
          activeSession={activeSession}
          onSelectSession={(id) => void selectAgentSession(id)}
          onNewSession={startNewChat}
          onDeleteSession={(id) => void deleteAgentSession(id)}
          onRenameSession={(id, title) => void renameAgentSession(id, title)}
          trailing={<ContextIndicator usage={usage} />}
        />
        )}


        <MessageScrollerProvider autoScroll defaultScrollPosition="end">
          <ScrollToEndOnSend turnId={lastUser?.id} />
          <MessageScroller className="min-h-0 flex-1">
            <MessageScrollerViewport>
              <MessageScrollerContent className={full ? `mx-auto w-full max-w-3xl gap-6 ${gutter} py-6` : `gap-5 ${gutter} py-4`}>
                {isEmpty && (
                  <MessageScrollerItem className="my-auto">
                    <EmptyChat
                      compact={!full}
                      hint={
                        full ? (
                          <>
                            <Kbd>@</Kbd> attach files · <Kbd>/</Kbd> commands · paste a screenshot
                          </>
                        ) : (
                          <>
                            Type <Kbd>@</Kbd> to attach files or <Kbd>/</Kbd> for commands, select lines in the editor to add
                            them as context, or paste a screenshot.
                          </>
                        )
                      }
                    />
                  </MessageScrollerItem>
                )}

                {turns.map((msg, i) => {
                  const next = turns[i + 1];
                  const turnEnd = msg.role === "assistant" && next?.role === "user";
                  return (
                    <React.Fragment key={msg.id}>
                      <MessageScrollerItem messageId={msg.id}>
                        <ChatMessage
                          message={msg}
                          streaming={isRunning && msg.id === lastAssistant?.id}
                          onOpenFile={handleOpenFile}
                        />
                      </MessageScrollerItem>
                      {turnEnd && canRestore && (
                        <MessageScrollerItem>
                          <CheckpointMarker
                            label={checkpointLabel(turns, i)}
                            disabled={isRunning}
                            onRestore={() => void revertAgentSession(next.id)}
                          />
                        </MessageScrollerItem>
                      )}
                    </React.Fragment>
                  );
                })}

                {hiddenCount > 0 && (
                  <MessageScrollerItem>
                    <RestoredMarker hidden={hiddenCount} onUndo={() => void unrevertAgentSession()} />
                  </MessageScrollerItem>
                )}

                {sessionPermissions.map((perm) => (
                  <MessageScrollerItem key={perm.permissionId}>
                    <PermissionPrompt
                      permission={perm}
                      onRespond={(d) => void respondPermission(perm.permissionId, d)}
                    />
                  </MessageScrollerItem>
                ))}

                {sessionQuestions.map((ask) => (
                  <MessageScrollerItem key={ask.questionId}>
                    <QuestionPrompt
                      request={ask}
                      onSubmit={(answers) => void respondQuestion(ask.questionId, answers)}
                      onDismiss={() => void respondQuestion(ask.questionId)}
                    />
                  </MessageScrollerItem>
                ))}

                {isRunning && (
                  <MessageScrollerItem>
                    <RunProgress
                      key={lastUser?.id ?? "run"}
                      startedAt={lastUser?.createdAt}
                      label={lastIsUser || !lastAssistant ? "Thinking" : "Working"}
                    />
                  </MessageScrollerItem>
                )}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>

        {showDock && (
          <div
            className={`flex max-h-[40%] shrink-0 flex-col gap-1.5 overflow-y-auto overscroll-contain ${gutter} pt-2.5 pb-1 ${
              full ? column : "border-t"
            }`}
          >
            <TodoQueue todos={todos} live={isRunning} />
            <ChangesTree files={files} root={rootPath} onOpenFile={(p) => handleOpenFile(p)} />
          </div>
        )}

        {activeSessionId && (
          <div className={`${column} ${gutter}`}>
          <PromptQueue
            items={queuedPrompts[activeSessionId] ?? []}
            paused={queuePaused[activeSessionId] === true}
            onRemove={(id) => removeQueuedPrompt(activeSessionId, id)}
            onResume={() => resumeAgentQueue(activeSessionId)}
          />
          </div>
        )}

        <div className={`${column} ${gutter}`}>
        {((adapter && !adapter.available) || agentError) && (
          <div className="flex flex-col gap-2 pt-2">
            {adapter && !adapter.available && (
              <ErrorNotice
                tone="warning"
                title={`${adapter.displayName} is not ready`}
                message={adapter.reason ?? "The agent could not be found."}
              />
            )}
            {agentError && <ErrorNotice {...errorView!} onDismiss={clearAgentError} />}
          </div>
        )}
        {/* The composer pads itself p-2; pull it back so its card edge lands on the gutter. */}
        <div className="-mx-2">
        <AgentComposer
          disabled={!transport}
          isRunning={isRunning}
          models={agentModels}
          selectedModel={selectedModel}
          onSelectModel={setSelectedModel}
          mode={agentMode}
          onModeChange={(m) => void setAgentMode(m)}
          selectionContext={full ? null : selectionContext}
          searchFiles={async (query) => {
            if (!transport) return [];
            const res = await transport.rpc.call("fs.searchFiles", { query, limit: 20 });
            return res.files;
          }}
          onSend={(text, attachments) =>
            isRunning ? queueAgentPrompt(text, attachments) : sendAgentPrompt(text, attachments)
          }
          onStop={() => void abortAgentPrompt()}
          listSkills={listSkills}
          onNewChat={startNewChat}
          extras={full ? <ContextIndicator usage={usage} side="top" /> : undefined}
          onReloadModels={activeAdapterId === "opencode" ? () => void refreshModels(activeAdapterId) : undefined}
          effort={
            effortSupported
              ? {
                  level: reasoningEffort,
                  onChange: setReasoningEffort,
                  modelName: currentModel?.displayName.split(" / ").pop(),
                }
              : undefined
          }
          agent={{
            adapters,
            activeId: activeAdapterId,
            locked: allMessages.length > 0,
            onSelect: chooseAgent,
            onManage: () => setManageAgentsOpen(true),
          }}
        />
        </div>
        {isEmpty && (
          <SuggestionChips
            className="pb-3"
            arrowsOutside={full}
            disabled={!transport}
            onPick={(text) => void sendAgentPrompt(text, [])}
          />
        )}
        </div>
      </div>
    </TooltipProvider>
    </WorkspaceRootContext.Provider>
  );
}

/** Joins consecutive assistant messages into one, keeping the first id and the latest usage. */
function mergeAssistantRuns(messages: AgentMessage[]): AgentMessage[] {
  const out: AgentMessage[] = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    if (m.role === "assistant" && last?.role === "assistant") {
      out[out.length - 1] = {
        ...last,
        parts: [...last.parts, ...m.parts],
        usage: m.usage ?? last.usage,
        providerId: m.providerId ?? last.providerId,
        modelId: m.modelId ?? last.modelId,
      };
    } else {
      out.push(m);
    }
  }
  return out;
}

/** "Checkpoint" or "Checkpoint · 2 files changed" for the turn ending at `index`. */
function checkpointLabel(messages: AgentMessage[], index: number) {
  const files = new Set<string>();
  for (let i = index; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role === "user") break;
    for (const p of m.parts) {
      if (p.partType === "tool" && isEditTool(p.toolName) && p.status === "completed") {
        for (const f of p.diffs?.map((d) => d.path) ?? p.filePaths ?? []) files.add(f);
      }
    }
  }
  return files.size > 0 ? `Checkpoint · ${files.size} file${files.size === 1 ? "" : "s"} changed` : "Checkpoint";
}

/** Jumps to the newest content when the user sends a message, even if they had scrolled up. */
function ScrollToEndOnSend({ turnId }: { turnId?: string }) {
  const { scrollToEnd } = useMessageScroller();
  const seen = React.useRef(turnId);
  React.useEffect(() => {
    if (turnId && turnId !== seen.current) scrollToEnd({ behavior: "smooth" });
    seen.current = turnId;
  }, [turnId, scrollToEnd]);
  return null;
}

/** The agent's loading state: a random thinking orb per turn, a verb and a live timer. */
function RunProgress({ startedAt, label }: { startedAt?: number; label: string }) {
  return <OrbProgress label={label} startedAt={startedAt} className="py-1" />;
}

/** The user's bubble. A freshly sent one fades in from just below (see lib/prompt-enter). */
function UserMessage({ text, attachments }: { text: string; attachments?: AgentContextAttachment[] }) {
  // Read once on mount: only a bubble that mounts right after a send is new.
  const [delay] = React.useState(() => promptEnterDelay(text));
  return (
    <Message align="end">
      <MessageContent>
        <Bubble
          align="end"
          variant="secondary"
          className={cn("max-w-[88%]", delay !== null && "prompt-in")}
          style={delay ? { animationDelay: `${delay}ms` } : undefined}
        >
          <BubbleContent className="flex flex-col gap-2 text-sm">
            {attachments && attachments.length > 0 && <UserAttachments attachments={attachments} />}
            {text && <span className="whitespace-pre-wrap">{text}</span>}
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}

/** The files attached to a prompt, shown inside its bubble: images as thumbnails, the rest as chips. */
function UserAttachments({ attachments }: { attachments: AgentContextAttachment[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {attachments.map((att, i) => {
        if (att.kind === "image") {
          return (
            <img
              key={i}
              src={`data:${att.mimeType};base64,${att.dataBase64}`}
              alt={att.filename}
              className="max-h-44 w-auto max-w-full rounded-lg object-cover ring-1 ring-black/10 dark:ring-white/10"
            />
          );
        }
        const Icon = att.kind === "selection" ? SourceCodeIcon : att.kind === "folder" ? FolderIcon : FileCodeIcon;
        return (
          <span
            key={i}
            className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-background/60 px-2 py-1 text-xs ring-1 ring-black/5 dark:bg-black/20 dark:ring-white/10"
          >
            <Icon className="size-3.5 shrink-0" />
            <span className="truncate font-mono">{attachmentLabel(att)}</span>
          </span>
        );
      })}
    </div>
  );
}

function attachmentLabel(att: AgentContextAttachment): string {
  if (att.kind === "image") return att.filename;
  if (att.kind === "selection") {
    const base = att.path.split(/[\\/]/).pop() ?? att.path;
    return `${base}:${att.startLine}-${att.endLine}`;
  }
  return att.path;
}

export function ChatMessage({
  message,
  streaming,
  onOpenFile,
}: {
  message: AgentMessage;
  streaming: boolean;
  onOpenFile: (filePath: string, line?: number) => void;
}) {
  if (message.role === "user") {
    const text = message.parts
      .filter((p) => p.partType === "text")
      .map((p) => p.text)
      .join("\n");
    return <UserMessage text={text} attachments={message.attachments} />;
  }

  if (message.parts.length === 0) return null;

  // Split the turn into text and runs of steps (reasoning + tools).
  const blocks: Array<
    { kind: "text"; key: string; text: string } | { kind: "steps"; key: string; parts: AgentMessage["parts"] }
  > = [];
  message.parts.forEach((part, idx) => {
    if (part.partType === "text") {
      if (part.text.trim()) blocks.push({ kind: "text", key: part.partId || `t${idx}`, text: part.text });
      return;
    }
    const last = blocks[blocks.length - 1];
    if (last?.kind === "steps") last.parts.push(part);
    else blocks.push({ kind: "steps", key: `s${idx}`, parts: [part] });
  });
  const lastBlock = blocks[blocks.length - 1];
  const sources = messageSources(message);
  const lastPart = message.parts[message.parts.length - 1];

  return (
    <Message>
      <MessageContent className="gap-3">
        {blocks.map((block) => {
          if (block.kind === "text") {
            return (
              <MessageText key={block.key} text={block.text} onOpenFile={onOpenFile} streaming={streaming && block === lastBlock} />
            );
          }
          const active = streaming && block === lastBlock;
          return <StepList key={block.key} parts={block.parts} streaming={active} onOpenFile={onOpenFile} />;
        })}
        {!streaming && <Sources urls={sources} />}
      </MessageContent>
    </Message>
  );
}

/** Reads the `name`/`description` lines from a SKILL.md's YAML frontmatter. */
function parseSkillFrontmatter(content: string): { name?: string; description?: string } {
  const pick = (key: string) => {
    const m = new RegExp(`^${key}:\\s*(.+)$`, "m").exec(content);
    const value = m?.[1]?.trim().replace(/^["']|["']$/g, "");
    return value || undefined;
  };
  return { name: pick("name"), description: pick("description") };
}

function PermissionPrompt({
  permission,
  onRespond,
}: {
  permission: AgentPermissionRequest;
  onRespond: (decision: "once" | "always" | "reject") => void;
}) {
  const pattern = Array.isArray(permission.pattern) ? permission.pattern.join(", ") : permission.pattern;
  // OpenCode often puts the command in both the title and the pattern; show it once.
  const showPattern = pattern && !permission.title.includes(pattern);
  return (
    <ToolApproval
      tool={permission.title}
      title="Allow this action?"
      parameters={
        showPattern ? [{ id: "pattern", label: "Pattern", value: <span className="font-mono">{pattern}</span> }] : undefined
      }
      onApprove={() => onRespond("once")}
      onAlwaysAllow={() => onRespond("always")}
      onDeny={() => onRespond("reject")}
    />
  );
}