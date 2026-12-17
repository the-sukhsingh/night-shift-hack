import { useEffect, useState } from "react";
import { FileTypeBadge } from "../lib/file-icons.js";
import { baseName } from "../lib/language.js";
import { useBrowcodeStore } from "../stores/browcode-store.js";
import { SearchIcon } from "./icons/index.js";

export function QuickOpenModal() {
  const visible = useBrowcodeStore((s) => s.quickOpenVisible);
  const transport = useBrowcodeStore((s) => s.transport);
  const setQuickOpenVisible = useBrowcodeStore((s) => s.setQuickOpenVisible);
  const openFile = useBrowcodeStore((s) => s.openFile);

  const [query, setQuery] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    if (!visible || !transport) return;
    let cancelled = false;
    void transport.rpc
      .call("fs.searchFiles", { query, limit: 40 })
      .then((res) => {
        if (!cancelled) {
          setFiles(res.files);
          setSelectedIdx(0);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [visible, query, transport]);

  if (!visible) return null;

  const choose = (filePath: string) => {
    setQuickOpenVisible(false);
    setQuery("");
    void openFile(filePath);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-sunken/80 pt-20"
      onClick={() => setQuickOpenVisible(false)}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-lg bg-surface kumo-float"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 bg-card px-4 py-3 ring-1 ring-hairline focus-within:ring-2 focus-within:ring-primary">
          <SearchIcon className="h-4 w-4 text-muted-foreground"  />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuickOpenVisible(false);
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(files.length - 1, i + 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              }
              if (e.key === "Enter" && files[selectedIdx]) {
                choose(files[selectedIdx]!);
              }
            }}
            placeholder="Open file by name..."
            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          <kbd className="select-none rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-line text-muted-foreground">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 select-none overflow-y-auto p-1.5">
          {files.length === 0 ? (
            <div className="px-3 py-3 text-xs text-faint">No matching files.</div>
          ) : (
            files.map((filePath, idx) => {
              const name = baseName(filePath);
              const dir = filePath.includes("/")
                ? filePath.slice(0, filePath.lastIndexOf("/"))
                : "";
              return (
                <button
                  key={filePath}
                  type="button"
                  onClick={() => choose(filePath)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs ${
                    idx === selectedIdx
                      ? "bg-surface-hover text-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileTypeBadge fileName={name} />
                    <span className="truncate font-medium">{name}</span>
                  </div>
                  {dir && (
                    <span className="truncate font-mono text-[10.5px] text-faint">
                      {dir}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
