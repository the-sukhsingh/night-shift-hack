import type { FsGrepMatch } from "@nightshift/protocol";
import { useMemo, useState } from "react";
import { FileTypeBadge } from "../lib/file-icons.js";
import { baseName } from "../lib/language.js";
import { useBrowcodeStore } from "../stores/browcode-store.js";
import { CaseSensitiveIcon, RegexIcon, SearchIcon } from "./icons/index.js";

export function SearchPanel() {
  const transport = useBrowcodeStore((s) => s.transport);
  const openFile = useBrowcodeStore((s) => s.openFile);

  const [query, setQuery] = useState("");
  const [includeGlob, setIncludeGlob] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regex, setRegex] = useState(false);
  const [matches, setMatches] = useState<FsGrepMatch[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!transport || !query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const res = await transport.rpc.call("fs.grep", {
        query: query.trim(),
        caseSensitive,
        regex,
        includeGlob: includeGlob.trim() || undefined,
        maxResults: 250,
      });
      setMatches(res.matches);
      setTruncated(res.truncated);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  const grouped = useMemo(() => {
    const map = new Map<string, FsGrepMatch[]>();
    for (const m of matches) {
      const list = map.get(m.path) ?? [];
      list.push(m);
      map.set(m.path, list);
    }
    return Array.from(map.entries());
  }, [matches]);

  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex h-9 shrink-0 select-none items-center border-b border-border px-3 text-xs font-semibold text-muted-foreground">
        Search
      </div>

      <form
        onSubmit={(e) => void runSearch(e)}
        className="space-y-1.5 border-b border-border p-2.5"
      >
        <div className="flex items-center gap-1 kumo-field rounded-lg px-2 py-1">
          <SearchIcon className="h-3.5 w-3.5 shrink-0 text-faint" accentColor="#e8834a" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search workspace..."
            className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
          <button
            type="button"
            title="Match Case"
            onClick={() => setCaseSensitive((v) => !v)}
            className={`btn-tactile rounded p-0.5 ${
              caseSensitive
                ? "bg-primary/20 text-foreground"
                : "text-faint hover:text-foreground"
            }`}
          >
            <CaseSensitiveIcon
              className="h-3.5 w-3.5"
              accentColor={caseSensitive ? "#e8834a" : undefined}
            />
          </button>
          <button
            type="button"
            title="Use Regular Expression"
            onClick={() => setRegex((v) => !v)}
            className={`btn-tactile rounded p-0.5 ${
              regex ? "bg-primary/20 text-foreground" : "text-faint hover:text-foreground"
            }`}
          >
            <RegexIcon
              className="h-3.5 w-3.5"
              accentColor={regex ? "#e8834a" : undefined}
            />
          </button>
        </div>

        <input
          value={includeGlob}
          onChange={(e) => setIncludeGlob(e.target.value)}
          placeholder="Include glob (e.g. *.ts)"
          className="kumo-field w-full rounded-lg px-2 py-1 text-xs text-foreground outline-none placeholder:text-muted-foreground"
        />
      </form>

      {error && (
        <div className="border-b border-destructive/30 bg-danger-bg px-3 py-1.5 text-xs text-danger-fg">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-1">
        {searching && (
          <div className="select-none px-3 py-2 text-xs text-faint">Searching...</div>
        )}
        {!searching && matches.length === 0 && query.trim() && (
          <div className="select-none px-3 py-2 text-xs text-faint">No results found.</div>
        )}
        {truncated && (
          <div className="select-none px-3 py-1 text-xs text-warning">
            Showing first {matches.length} matches.
          </div>
        )}
        {grouped.map(([filePath, items]) => (
          <div key={filePath} className="mb-1">
            <div className="flex select-none items-center justify-between px-3 py-1 text-xs font-medium text-foreground">
              <span className="flex min-w-0 items-center gap-1.5">
                <FileTypeBadge fileName={baseName(filePath)} />
                <span className="truncate">{filePath}</span>
              </span>
              <span className="ml-2 rounded bg-surface-hover px-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                {items.length}
              </span>
            </div>
            {items.map((m, idx) => (
              <button
                key={`${filePath}:${m.line}:${m.column}:${idx}`}
                type="button"
                onClick={() => void openFile(filePath, { line: m.line, column: m.column })}
                className="flex w-full select-none items-baseline gap-2 px-4 py-0.5 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-primary">
                  {m.line}
                </span>
                <span className="truncate font-mono">{m.lineText.trim()}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
