import type { FileEntry } from "@nightshift/protocol";
import { useRef, useState } from "react";
import { FileTypeBadge } from "../lib/file-icons.js";
import { useBrowcodeStore } from "../stores/browcode-store.js";
import {
  ArrowDown01Icon,
  ArrowRight01Icon,
  Delete02Icon,
  Edit02Icon,
  File01Icon,
  FileAddIcon,
  FileUploadIcon,
  Folder01Icon,
  FolderAddIcon,
  FolderOpenIcon,
  ReloadIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";

function HIcon({ icon, size = 14, className }: { icon: IconSvgElement; size?: number; className?: string }) {
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={1.5} className={className} aria-hidden="true" />;
}

export function FileExplorer() {
  const transport = useBrowcodeStore((s) => s.transport);
  const workspaceName = useBrowcodeStore((s) => s.sessionInfo?.workspace.name ?? "Workspace");
  const dirEntries = useBrowcodeStore((s) => s.dirEntries);
  const expandedDirs = useBrowcodeStore((s) => s.expandedDirs);
  const activeTabPath = useBrowcodeStore((s) => s.activeTabPath);
  const loadDir = useBrowcodeStore((s) => s.loadDir);
  const toggleDir = useBrowcodeStore((s) => s.toggleDir);
  const openFile = useBrowcodeStore((s) => s.openFile);

  const [creating, setCreating] = useState<{ parent: string; type: "file" | "dir" } | null>(null);
  const [createName, setCreateName] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const handleCreateSubmit = async () => {
    if (!transport || !creating || !createName.trim()) {
      setCreating(null);
      return;
    }
    const targetPath = creating.parent
      ? `${creating.parent}/${createName.trim()}`
      : createName.trim();
    try {
      setError(null);
      await transport.rpc.call("fs.create", { path: targetPath, type: creating.type });
      await loadDir(creating.parent);
      if (creating.type === "file") {
        await openFile(targetPath);
      }
      setCreating(null);
      setCreateName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRenameSubmit = async (entry: FileEntry) => {
    if (!transport || !renameValue.trim() || renameValue.trim() === entry.name) {
      setRenamingPath(null);
      return;
    }
    const parent = entry.path.includes("/")
      ? entry.path.slice(0, entry.path.lastIndexOf("/"))
      : "";
    const toPath = parent ? `${parent}/${renameValue.trim()}` : renameValue.trim();
    try {
      setError(null);
      await transport.rpc.call("fs.rename", { fromPath: entry.path, toPath });
      await loadDir(parent);
      setRenamingPath(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (entry: FileEntry) => {
    if (!transport) return;
    const parent = entry.path.includes("/")
      ? entry.path.slice(0, entry.path.lastIndexOf("/"))
      : "";
    try {
      setError(null);
      await transport.rpc.call("fs.delete", {
        path: entry.path,
        recursive: entry.type === "dir",
      });
      await loadDir(parent);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUploadFiles = async (files: FileList | null) => {
    if (!transport || !files || files.length === 0) return;
    try {
      setError(null);
      for (const file of Array.from(files)) {
        const buf = await file.arrayBuffer();
        const base64 = arrayBufferToBase64(buf);
        await transport.rpc.call("fs.writeFile", {
          path: file.name,
          content: base64,
          encoding: "base64",
        });
      }
      await loadDir("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const renderEntries = (dirPath: string, depth: number) => {
    const entries = dirEntries[dirPath] ?? [];
    return (
      <div className={depth > 0 ? "relative" : undefined}>
        {depth > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 top-0 w-px bg-border"
            style={{ left: `${depth * 14 + 6}px` }}
          />
        )}

        {creating && creating.parent === dirPath && (
          <div
            className="flex select-none items-center gap-1.5 py-1 pr-2"
            style={{ paddingLeft: `${depth * 14 + 10}px` }}
          >
            {creating.type === "dir" ? (
              <HIcon icon={Folder01Icon} size={16} className="shrink-0 text-muted-foreground" />
            ) : (
              <HIcon icon={File01Icon} size={16} className="shrink-0 text-muted-foreground" />
            )}
            <input
              autoFocus
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreateSubmit();
                if (e.key === "Escape") setCreating(null);
              }}
              onBlur={() => setCreating(null)}
              placeholder={creating.type === "dir" ? "folder-name" : "file.ts"}
              className="w-full rounded border border-primary bg-background px-1.5 py-0.5 text-xs text-foreground outline-none"
            />
          </div>
        )}

        {entries.map((entry) => {
          const isDir = entry.type === "dir";
          const isExpanded = Boolean(expandedDirs[entry.path]);
          const isActive = activeTabPath === entry.path;

          return (
            <div key={entry.path}>
              <div
                onClick={() => {
                  if (renamingPath === entry.path) return;
                  if (isDir) {
                    void toggleDir(entry.path);
                  } else {
                    void openFile(entry.path);
                  }
                }}
                style={{ paddingLeft: `${depth * 14 + 8}px` }}
                className={`group flex h-7 cursor-pointer select-none items-center justify-between pr-2 text-xs ${
                  isActive
                    ? "bg-surface-hover text-foreground font-medium"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  {isDir ? (
                    <>
                      {isExpanded ? (
                        <HIcon icon={ArrowDown01Icon} size={14} className="shrink-0 text-faint" />
                      ) : (
                        <HIcon icon={ArrowRight01Icon} size={14} className="shrink-0 text-faint" />
                      )}
                      {isExpanded ? (
                        <HIcon icon={FolderOpenIcon} size={16} className="shrink-0 text-foreground" />
                      ) : (
                        <HIcon icon={Folder01Icon} size={16} className="shrink-0 text-muted-foreground" />
                      )}
                    </>
                  ) : (
                    <>
                      <span className="w-3 shrink-0" />
                      <FileTypeBadge fileName={entry.name} />
                    </>
                  )}

                  {renamingPath === entry.path ? (
                    <input
                      autoFocus
                      value={renameValue}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleRenameSubmit(entry);
                        if (e.key === "Escape") setRenamingPath(null);
                      }}
                      onBlur={() => setRenamingPath(null)}
                      className="w-full select-text rounded border border-primary bg-background px-1 py-0.5 text-xs text-foreground outline-none"
                    />
                  ) : (
                    <span className="truncate select-none">{entry.name}</span>
                  )}
                </div>

                <div
                  className="hidden shrink-0 items-center gap-0.5 group-hover:flex"
                  onClick={(e) => e.stopPropagation()}
                >
                  {isDir && (
                    <button
                      type="button"
                      title="New File"
                      onClick={() => {
                        if (!isExpanded) void toggleDir(entry.path);
                        setCreating({ parent: entry.path, type: "file" });
                        setCreateName("");
                      }}
                      className="btn-tactile rounded p-1 text-faint hover:bg-border-strong hover:text-foreground"
                    >
                      <HIcon icon={FileAddIcon} size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    title="Rename"
                    onClick={() => {
                      setRenamingPath(entry.path);
                      setRenameValue(entry.name);
                    }}
                    className="btn-tactile rounded p-1 text-faint hover:bg-border-strong hover:text-foreground"
                  >
                    <HIcon icon={Edit02Icon} size={14} />
                  </button>
                  <button
                    type="button"
                    title="Delete"
                    onClick={() => void handleDelete(entry)}
                    className="btn-tactile rounded p-1 text-faint hover:bg-danger-bg hover:text-destructive"
                  >
                    <HIcon icon={Delete02Icon} size={14} />
                  </button>
                </div>
              </div>

              {isDir && isExpanded && renderEntries(entry.path, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex h-full select-none flex-col bg-surface">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3">
        <span className="truncate text-xs font-semibold text-muted-foreground">
          {workspaceName}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            title="New File"
            onClick={() => {
              setCreating({ parent: "", type: "file" });
              setCreateName("");
            }}
            className="btn-tactile rounded p-1 text-faint hover:bg-surface-hover hover:text-foreground"
          >
            <HIcon icon={FileAddIcon} size={16} />
          </button>
          <button
            type="button"
            title="New Folder"
            onClick={() => {
              setCreating({ parent: "", type: "dir" });
              setCreateName("");
            }}
            className="btn-tactile rounded p-1 text-faint hover:bg-surface-hover hover:text-foreground"
          >
            <HIcon icon={FolderAddIcon} size={16} />
          </button>
          <button
            type="button"
            title="Upload Files"
            onClick={() => uploadInputRef.current?.click()}
            className="btn-tactile rounded p-1 text-faint hover:bg-surface-hover hover:text-foreground"
          >
            <HIcon icon={FileUploadIcon} size={16} />
          </button>
          <button
            type="button"
            title="Refresh"
            onClick={() => void loadDir("")}
            className="btn-tactile rounded p-1 text-faint hover:bg-surface-hover hover:text-foreground"
          >
            <HIcon icon={ReloadIcon} size={16} />
          </button>
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleUploadFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {error && (
        <div className="border-b border-destructive/30 bg-danger-bg px-3 py-1.5 text-xs text-danger-fg">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-1">{renderEntries("", 0)}</div>
    </div>
  );
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
