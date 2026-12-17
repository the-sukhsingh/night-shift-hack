import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";

function Code({ code, language }: { code: string; language: string }) {
  const lines = useHighlightedCode(code, language || "text");
  return (
    <CodeBlock size="sm">
      <CodeBlockHeader>
        <CodeBlockTitle className="font-mono text-xs font-normal text-muted-foreground">
          {language || "text"}
        </CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

const components: Components = {
  h1: (p) => <h1 className="mt-6 mb-3 border-b border-border pb-2 text-xl font-semibold first:mt-0" {...strip(p)} />,
  h2: (p) => <h2 className="mt-6 mb-2 border-b border-border pb-1.5 text-lg font-semibold first:mt-0" {...strip(p)} />,
  h3: (p) => <h3 className="mt-5 mb-2 text-base font-semibold" {...strip(p)} />,
  h4: (p) => <h4 className="mt-4 mb-1.5 text-base font-semibold" {...strip(p)} />,
  h5: (p) => <h5 className="mt-4 mb-1.5 text-base font-medium" {...strip(p)} />,
  h6: (p) => <h6 className="mt-4 mb-1.5 text-base font-medium text-muted-foreground" {...strip(p)} />,
  p: (p) => <p className="my-3 leading-7" {...strip(p)} />,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="text-info-fg underline underline-offset-2 hover:text-primary"
    >
      {children}
    </a>
  ),
  ul: (p) => <ul className="my-3 list-disc space-y-1 pl-6 marker:text-muted-foreground" {...strip(p)} />,
  ol: (p) => <ol className="my-3 list-decimal space-y-1 pl-6 marker:text-muted-foreground" {...strip(p)} />,
  li: (p) => <li className="leading-7 has-[input]:list-none has-[input]:-ml-6" {...strip(p)} />,
  input: (p) => <input {...strip(p)} disabled className="mr-2 align-middle accent-primary" />,
  blockquote: (p) => (
    <blockquote className="my-3 border-l-2 border-border-strong pl-4 text-muted-foreground" {...strip(p)} />
  ),
  hr: () => <hr className="my-6 border-border" />,
  table: (p) => (
    <div className="my-4 overflow-x-auto">
      <table className="w-full border-collapse text-sm" {...strip(p)} />
    </div>
  ),
  th: (p) => <th className="border border-border bg-muted px-3 py-1.5 text-left font-medium" {...strip(p)} />,
  td: (p) => <td className="border border-border px-3 py-1.5" {...strip(p)} />,
  img: ({ src, alt }) => <img src={src} alt={alt ?? ""} className="my-3 max-w-full rounded-md" />,
  pre: ({ children }) => <div className="my-4">{children}</div>,
  code: ({ className, children }) => {
    const text = String(children ?? "");
    const language = /language-([\w-]+)/.exec(className ?? "")?.[1];
    // Fenced blocks carry a language class or span lines; everything else is inline code.
    if (language || text.includes("\n")) return <Code code={text.replace(/\n$/, "")} language={language ?? ""} />;
    return <code className="rounded-sm bg-muted px-1 font-mono text-[0.9em]">{children}</code>;
  },
};

/** Drops the AST node react-markdown passes so it does not reach the DOM. */
function strip<T extends { node?: unknown }>(props: T) {
  const { node: _node, ...rest } = props;
  return rest;
}

/** Rendered markdown (GitHub flavored). Re-renders as the text changes. */
export function MarkdownPreview({ source }: { source: string }) {
  return (
    <div className="size-full overflow-y-auto overscroll-contain">
      <article className="mx-auto max-w-3xl px-8 py-6 text-base text-foreground">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
          {source}
        </ReactMarkdown>
      </article>
    </div>
  );
}

/** An SVG file drawn as an image, on a checkerboard so transparent areas are visible. */
export function SvgPreview({ source }: { source: string }) {
  const src = React.useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`, [source]);
  return (
    <div
      className="flex size-full items-center justify-center overflow-auto p-6"
      style={{
        backgroundImage: "conic-gradient(var(--muted) 25%, transparent 0 50%, var(--muted) 0 75%, transparent 0)",
        backgroundSize: "16px 16px",
      }}
    >
      <img src={src} alt="SVG preview" className="max-h-full max-w-full object-contain" />
    </div>
  );
}
