import { DiffEditor } from "@monaco-editor/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import * as React from "react";
import { detectMonacoLanguage } from "../../lib/language.js";
import { ensureMonacoSetup } from "../../lib/monaco-setup.js";
import { useTheme } from "../../lib/theme.js";
import { cn } from "@/lib/utils";
import { useBrowcodeStore } from "../../stores/browcode-store.js";
import { FileTypeBadge } from "../../lib/file-icons.js";

ensureMonacoSetup();

function statusLetter(file: { staged?: string; unstaged?: string }) {
  if (file.unstaged === "untracked") return "U";
  return (file.unstaged ?? file.staged)?.[0]?.toUpperCase() ?? "";
}

/** Files with changes in the working tree, and the diff of the one you pick. */
export function ChangesPanel() {
  const monacoTheme = useTheme() === "dark" ? "browcode-dark" : "browcode-light";
  const gitStatus = useBrowcodeStore((s) => s.gitStatus);
  const diffTab = useBrowcodeStore((s) => s.diffTab);
  const openGitDiff = useBrowcodeStore((s) => s.openGitDiff);
  const closeDiffTab = useBrowcodeStore((s) => s.closeDiffTab);

  const files = gitStatus?.files ?? [];
  // One row per file. A file with unstaged edits opens that diff, otherwise its staged diff.
  const signature = files.map((f) => `${f.path}:${f.staged ?? ""}:${f.unstaged ?? ""}`).join("|");

  React.useEffect(() => {
    const current = useBrowcodeStore.getState().diffTab;
    const list = useBrowcodeStore.getState().gitStatus?.files ?? [];
    if (current) {
      const still = list.find((f) => f.path === current.path);
      if (!still) closeDiffTab();
      else void openGitDiff(current.path, current.staged); // refresh after the agent edits the file
      return;
    }
    const first = list[0];
    if (first) void openGitDiff(first.path, !first.unstaged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  if (!gitStatus?.isRepo) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
        Changes appear here for workspaces that are Git repositories.
      </div>
    );
  }
  if (files.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
        No changes. Edits the agent makes will show up here.
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ul className="max-h-[38%] shrink-0 overflow-y-auto overscroll-contain border-b border-border py-1">
        {files.map((f) => {
          const staged = !f.unstaged;
          const selected = diffTab?.path === f.path;
          return (
            <li key={f.path}>
              <button
                type="button"
                onClick={() => void openGitDiff(f.path, staged)}
                className={cn(
                  "flex h-8 w-full items-center gap-2 px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset",
                  selected ? "bg-surface-hover text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <FileTypeBadge fileName={f.path.slice(f.path.lastIndexOf("/") + 1)} />
                <span className="min-w-0 flex-1 truncate" title={f.path}>
                  {f.path}
                </span>
                {staged && <span className="shrink-0 text-xs text-muted-foreground">Staged</span>}
                <span
                  className={cn(
                    "w-3 shrink-0 text-center font-mono text-xs font-medium",
                    staged ? "text-success" : "text-warning-fg",
                  )}
                >
                  {statusLetter(f)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="flex min-h-0 flex-1 flex-col">
        {diffTab ? (
          <>
            <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-3">
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={diffTab.path}>
                {diffTab.path} {diffTab.staged ? "(staged)" : ""}
              </span>
              <button
                type="button"
                aria-label="Close diff"
                onClick={closeDiffTab}
                className="btn-tactile grid size-5 place-items-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
              >
                <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.5} />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <DiffEditor
                height="100%"
                theme={monacoTheme}
                language={detectMonacoLanguage(diffTab.path)}
                original={diffTab.originalContent}
                modified={diffTab.modifiedContent}
                options={{
                  readOnly: true,
                  renderSideBySide: false,
                  minimap: { enabled: false },
                  fontSize: 12,
                  lineHeight: 18,
                  scrollBeyondLastLine: false,
                  renderOverviewRuler: false,
                  automaticLayout: true,
                }}
              />
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
            Select a file to see what changed.
          </div>
        )}
      </div>
    </div>
  );
}
