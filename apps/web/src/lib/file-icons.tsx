import {
  ConsoleIcon,
  CssFile01Icon,
  Database01Icon,
  File01Icon,
  File02Icon,
  FileBoxIcon,
  FileBracesIcon,
  FileCodeIcon,
  FileCogIcon,
  FileLockIcon,
  HtmlFile01Icon,
  Image01Icon,
  JavaScriptIcon,
  Jsx01Icon,
  Music01Icon,
  Pdf01Icon,
  PythonIcon,
  Typescript01Icon,
  Video01Icon,
  Xml01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";

interface FileIconSpec {
  icon: IconSvgElement;
  color: string;
}

const TS: FileIconSpec = { icon: Typescript01Icon, color: "#3b82f6" };
const JS: FileIconSpec = { icon: JavaScriptIcon, color: "#ca8a04" };
const JSON_: FileIconSpec = { icon: FileBracesIcon, color: "#d97706" };
const STYLE: FileIconSpec = { icon: CssFile01Icon, color: "#a855f7" };
const MARKUP: FileIconSpec = { icon: HtmlFile01Icon, color: "#ea580c" };
const CODE: FileIconSpec = { icon: FileCodeIcon, color: "#16a34a" };
const CONFIG: FileIconSpec = { icon: FileCogIcon, color: "#64748b" };
const SHELL: FileIconSpec = { icon: ConsoleIcon, color: "#16a34a" };

const EXT_SPECS: Record<string, FileIconSpec> = {
  ts: TS,
  mts: TS,
  cts: TS,
  tsx: { ...TS, color: "#0ea5e9" },
  js: JS,
  mjs: JS,
  cjs: JS,
  jsx: { icon: Jsx01Icon, color: "#ca8a04" },
  json: JSON_,
  jsonc: JSON_,
  css: STYLE,
  scss: { ...STYLE, color: "#ec4899" },
  html: MARKUP,
  xml: { icon: Xml01Icon, color: "#ea580c" },
  svg: { icon: Image01Icon, color: "#16a34a" },
  png: { icon: Image01Icon, color: "#16a34a" },
  jpg: { icon: Image01Icon, color: "#16a34a" },
  jpeg: { icon: Image01Icon, color: "#16a34a" },
  gif: { icon: Image01Icon, color: "#16a34a" },
  webp: { icon: Image01Icon, color: "#16a34a" },
  md: { icon: File02Icon, color: "#0ea5e9" },
  mdx: { icon: File02Icon, color: "#0ea5e9" },
  py: { icon: PythonIcon, color: "#16a34a" },
  rs: { ...CODE, color: "#ea580c" },
  go: { ...CODE, color: "#06b6d4" },
  yaml: { ...CONFIG, color: "#ef4444" },
  yml: { ...CONFIG, color: "#ef4444" },
  toml: CONFIG,
  sql: { icon: Database01Icon, color: "#a855f7" },
  sh: SHELL,
  bash: SHELL,
  ps1: { ...SHELL, color: "#3b82f6" },
  bmp: { icon: Image01Icon, color: "#16a34a" },
  ico: { icon: Image01Icon, color: "#16a34a" },
  avif: { icon: Image01Icon, color: "#16a34a" },
  mp3: { icon: Music01Icon, color: "#ec4899" },
  wav: { icon: Music01Icon, color: "#ec4899" },
  ogg: { icon: Music01Icon, color: "#ec4899" },
  m4a: { icon: Music01Icon, color: "#ec4899" },
  flac: { icon: Music01Icon, color: "#ec4899" },
  aac: { icon: Music01Icon, color: "#ec4899" },
  mp4: { icon: Video01Icon, color: "#8b5cf6" },
  m4v: { icon: Video01Icon, color: "#8b5cf6" },
  webm: { icon: Video01Icon, color: "#8b5cf6" },
  mov: { icon: Video01Icon, color: "#8b5cf6" },
  pdf: { icon: Pdf01Icon, color: "#ef4444" },
  lock: { icon: FileLockIcon, color: "#64748b" },
};

/** A Hugeicons file icon, tinted by file type, for a filename. */
export function FileTypeBadge({ fileName }: { fileName: string }) {
  const lower = fileName.toLowerCase();
  let spec: FileIconSpec | undefined;

  if (lower === "dockerfile" || lower.startsWith("dockerfile.")) {
    spec = { icon: FileBoxIcon, color: "#3b82f6" };
  } else if (lower.startsWith(".env")) {
    spec = { icon: FileLockIcon, color: "#16a34a" };
  } else if (lower === "package.json") {
    spec = { ...JSON_, color: "#ef4444" };
  } else if (lower.startsWith("tsconfig")) {
    spec = { ...JSON_, color: "#3b82f6" };
  } else if (lower.includes(".")) {
    spec = EXT_SPECS[lower.split(".").pop() ?? ""];
  }

  const resolved = spec ?? { icon: File01Icon, color: "#7d879b" };
  return (
    <HugeiconsIcon
      icon={resolved.icon}
      size={16}
      strokeWidth={1.5}
      color={resolved.color}
      className="shrink-0"
      aria-hidden="true"
    />
  );
}
