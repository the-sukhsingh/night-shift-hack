import { Music01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import * as React from "react";
import { base64ToBlob, formatBytes, MAX_MEDIA_BYTES, type MediaKind } from "../lib/media.js";

export interface MediaPayload {
  kind: MediaKind;
  mime: string;
  size: number;
  /** Base64 file content. Absent when the file is over the preview limit. */
  base64?: string;
}

/** An object URL for the file, revoked when the file changes or the viewer unmounts. */
function useObjectUrl(media: MediaPayload) {
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!media.base64) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(base64ToBlob(media.base64, media.mime));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [media.base64, media.mime]);
  return url;
}

export function MediaViewer({ name, media }: { name: string; media: MediaPayload }) {
  const url = useObjectUrl(media);

  if (!media.base64) {
    return (
      <Centered>
        <p className="text-sm text-muted-foreground">
          {name} is {formatBytes(media.size)}, over the {formatBytes(MAX_MEDIA_BYTES)} preview limit.
        </p>
      </Centered>
    );
  }
  if (!url) return <Centered>{null}</Centered>;

  switch (media.kind) {
    case "image":
      return <ImageView name={name} url={url} size={media.size} />;
    case "audio":
      return (
        <Centered>
          <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-xl bg-surface p-6 shadow-xs ring-1 ring-line">
            <HugeiconsIcon icon={Music01Icon} size={32} strokeWidth={1.5} className="text-muted-foreground" />
            <div className="flex min-w-0 flex-col items-center gap-0.5">
              <span className="max-w-full truncate text-sm font-medium">{name}</span>
              <span className="text-xs text-muted-foreground">{formatBytes(media.size)}</span>
            </div>
            <audio controls src={url} className="w-full" />
          </div>
        </Centered>
      );
    case "video":
      return (
        <Centered>
          <video controls src={url} className="max-h-full max-w-full rounded-lg bg-black" />
        </Centered>
      );
    case "pdf":
      return <iframe title={name} src={url} className="size-full border-0 bg-background" />;
  }
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex size-full items-center justify-center overflow-auto p-6">{children}</div>;
}

function ImageView({ name, url, size }: { name: string; url: string; size: number }) {
  const [natural, setNatural] = React.useState<{ w: number; h: number } | null>(null);
  const [actualSize, setActualSize] = React.useState(false);
  return (
    <div className="flex size-full flex-col">
      <div
        className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-6"
        style={{
          backgroundImage:
            "conic-gradient(var(--muted) 25%, transparent 0 50%, var(--muted) 0 75%, transparent 0)",
          backgroundSize: "16px 16px",
        }}
      >
        <img
          src={url}
          alt={name}
          draggable={false}
          onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          onClick={() => setActualSize((v) => !v)}
          className={
            actualSize
              ? "max-w-none cursor-zoom-out"
              : "max-h-full max-w-full cursor-zoom-in object-contain"
          }
        />
      </div>
      <div className="flex h-7 shrink-0 items-center gap-3 border-t border-border bg-surface px-3 text-xs text-muted-foreground tabular-nums">
        {natural && (
          <span>
            {natural.w} × {natural.h}
          </span>
        )}
        <span>{formatBytes(size)}</span>
        <span className="ml-auto">{actualSize ? "Actual size" : "Fit to view"}, click to switch</span>
      </div>
    </div>
  );
}
