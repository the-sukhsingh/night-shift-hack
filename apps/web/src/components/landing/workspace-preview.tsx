import {
  ArrowUpCircle,
  Bot,
  Check,
  FileCode2,
  ChevronDown,
  ChevronRight,
  FileJson,
  Folder,
  FolderOpen,
  GitBranch,
  History,
  LayoutPanelLeft,
  MessageSquare,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  SplitSquareHorizontal,
  Terminal,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { motion, useInView } from "motion/react";
import { AgentLogo } from "@/components/agent/agent-logo";
import { BrowcodeMark } from "@/components/BrowcodeLogo";
import { useTheme } from "@/lib/theme";
import {
  Stage,
  Window,
  Stream,
  Code,
  Card,
  Field,
  Collapse,
  Badge,
  useReducedMotion,
  type Act,
} from "./stageshow/kit";
import { Row } from "./stageshow/kit/parts/Row";
import "./workspace-preview.css";

const files = ["routes", "middleware", "config.ts", "server.ts", "index.ts"];
const source = [
  'import { Hono } from "hono";',
  'import { cors } from "hono/cors";',
  'import { routes } from "./routes";',
  "",
  "const app = new Hono();",
  'app.use("*", cors());',
  "",
  'app.get("/health", (c) => {',
  '  return c.json({ status: "ok" });',
  "});",
  "",
  'app.route("/api", routes);',
  "",
  "export default app;",
];
const answer =
  "Added a health check to server.ts. GET /health now returns a 200 response with the service status.";
const poster = { words: answer.split(" ").length, checked: true };
const initial = { words: 0, checked: false };

async function explain(a: Act<typeof initial>) {
  await a.wait(500);
  for (let words = 1; words <= poster.words; words++) {
    a.put({ words });
    await a.wait(70);
  }
  await a.wait(600);
  await a.set({ checked: true });
}

function Explorer() {
  return (
    <div className="wp-tree">
      <div className="wp-head">
        <BrowcodeMark size={19} />
        acme-api <ChevronDown size={13} />
        <Search size={15} className="wp-end" />
      </div>
      <div className="wp-files">
        <Row
          pad={6}
          lead={<ChevronRight size={13} />}
          title={
            <span>
              <Folder size={15} />
              public
            </span>
          }
        />
        <Row
          pad={6}
          lead={<ChevronDown size={13} />}
          title={
            <span>
              <FolderOpen size={15} />
              src
            </span>
          }
        />
        {files.map((file) => (
          <Row
            key={file}
            selected={file === "server.ts"}
            pad={6}
            title={
              file.includes(".") ? (
                <span>
                  <strong>TS</strong>
                  {file}
                </span>
              ) : (
                <span>
                  <ChevronRight size={13} />
                  <Folder size={15} />
                  {file}
                </span>
              )
            }
            className={file.includes(".") ? "wp-file" : "wp-directory"}
          />
        ))}
        <Row
          pad={6}
          lead={<ChevronRight size={13} />}
          title={
            <span>
              <Folder size={15} />
              tests
            </span>
          }
        />
        <Row
          pad={6}
          title={
            <span>
              <FileJson size={15} color="#bc8527" />
              package.json
            </span>
          }
          className="wp-directory"
        />
        <Row
          pad={6}
          title={
            <span>
              <FileJson size={15} color="#428fff" />
              tsconfig.json
            </span>
          }
          className="wp-directory"
        />
      </div>
      <div className="wp-branch">
        <GitBranch size={14} />
        main
      </div>
    </div>
  );
}

function Agent({ words, checked, compact }: typeof initial & { compact?: boolean }) {
  return (
    <div className="wp-agent">
      <div className="wp-head">
        <AgentLogo id="opencode" className="size-4" />
        OpenCode <ChevronDown size={13} />
        <Plus className="wp-end" size={15} />
        <History size={15} />
      </div>
      <div className="wp-chat">
        <Card tone="sunken" pad="small">
          Add a health check endpoint.
        </Card>
        <div className="wp-edit">
          <Check size={14} />
          Edited <b>server.ts</b> <span>+3</span>
        </div>
        <Stream text={answer} count={words} />
        <Collapse open={checked}>
          <div className="wp-edit">
            <Check size={14} />
            GET /health <span>200 OK</span>
          </div>
        </Collapse>
      </div>
      {!compact && (
        <Field
          value=""
          className="wp-compose"
          placeholder="Ask OpenCode…"
          trailing={<ArrowUpCircle size={18} />}
        />
      )}
    </div>
  );
}

function Editor({ terminal = true, compact }: { terminal?: boolean; compact?: boolean }) {
  return (
    <div className="wp-editor">
      <div className="wp-head">
        <span>
          <strong>TS</strong> server.ts <X size={12} />
        </span>
        <SplitSquareHorizontal className="wp-end" size={14} />
      </div>
      <Code lines={compact ? source.slice(4, 10) : source} start={compact ? 5 : 1} className="wp-code" />
      {terminal && (
        <div className="wp-shell">
          <div>
            <Terminal size={15} /> Terminal <Plus size={14} className="wp-end" />
          </div>
          <code>
            <b>➜</b> acme-api <i>git:(main)</i> npm run dev
          </code>
        </div>
      )}
    </div>
  );
}

const sessions = ["Health check endpoint", "Fix CORS for local dev", "Add request logging", "Update API docs"];

function AgentView({ compact }: { compact: boolean }) {
  return (
    <div className="wp-agent-view">
      {!compact && (
        <div className="wp-tree">
          <div className="wp-head">
            <BrowcodeMark size={19} />
            acme-api
            <Plus className="wp-end" size={15} />
          </div>
          <div className="wp-files">
            {sessions.map((name, i) => (
              <Row key={name} selected={i === 0} lead={<MessageSquare size={14} />} title={name} pad={9} />
            ))}
          </div>
          <div className="wp-branch">
            <GitBranch size={14} />
            main
          </div>
        </div>
      )}
      <div className="wp-conversation">
        <div className="wp-head">
          <AgentLogo id="opencode" className="size-4" />
          OpenCode <ChevronDown size={13} />
          <History className="wp-end" size={15} />
        </div>
        <div className="wp-chat">
          <Card tone="sunken" pad="small">
            Add a health check endpoint.
          </Card>
          <div className="wp-edit">
            <Check size={14} /> Edited <b>server.ts</b> <span>+3</span>
          </div>
          <p>{answer}</p>
          <Card className="wp-request" pad="small" gap={0}>
            <code>curl localhost:3000/health</code>
            <code>{'{"status":"ok"}'}</code>
          </Card>
          <div className="wp-edit">
            <Check size={14} /> GET /health <span>200 OK</span>
          </div>
        </div>
        <Field
          className="wp-compose"
          value=""
          placeholder="Ask a follow-up…"
          trailing={<ArrowUpCircle size={18} />}
        />
      </div>
      {!compact && (
        <div className="wp-changes">
          <div className="wp-head">
            <GitBranch size={15} />
            Changes <Badge>1 file</Badge>
          </div>
          <Row title="server.ts" pad={14} lead={<FileCode2 size={15} />} meta={<Badge tone="success">+3</Badge>} />
          <Code
            start={7}
            lines={source.slice(6, 12).map((text, i) => ({ text, kind: i > 0 && i < 4 ? "add" : undefined }))}
          />
        </div>
      )}
    </div>
  );
}

const modes = [
  ["Editor", LayoutPanelLeft],
  ["Agent", Bot],
] as const;
type Mode = (typeof modes)[number][0];

export function WorkspacePreview() {
  const theme = useTheme();
  const host = useRef<HTMLDivElement>(null);
  const visible = useInView(host, { amount: 0.36 });
  const reduced = useReducedMotion();
  const [mode, setMode] = useState<Mode>("Editor");
  const [automatic, setAutomatic] = useState(true);
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    if (!automatic || !visible || reduced) return;
    const timer = window.setTimeout(() => {
      setMode("Agent");
      setAutomatic(false);
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [automatic, visible, reduced]);

  const instant = reduced || keyboard;
  const fade = instant ? { duration: 0 } : { duration: 0.26, ease: [0.23, 1, 0.32, 1] as const };
  return (
    <div ref={host} className="wp-showcase">
      <div className="wp-switch" role="group" aria-label="Workspace preview">
        {modes.map(([name, Icon]) => (
          <button
            key={name}
            aria-pressed={mode === name}
            onClick={(event) => {
              setAutomatic(false);
              setKeyboard(event.detail === 0);
              setMode(name);
            }}
          >
            {name === mode && <motion.span className="wp-selection" layoutId="workspace-mode" transition={fade} />}
            <Icon size={14} />
            {name}
          </button>
        ))}
      </div>
      <Stage
        width={1080}
        height={490}
        compact={{ below: 760, width: 358, height: 446 }}
        className="wp"
        theme={theme}
        greys="cool"
        fidelity="realistic"
        initial={initial}
        poster={poster}
        script={explain}
        play="once"
      >
        {(state, _rect, layout) => {
          const compact = layout === "compact";
          const content = (
            <div className="wp-panes">
              <motion.div
                initial={false}
                className="wp-body"
                aria-hidden={mode !== "Editor"}
                animate={{ opacity: mode === "Editor" ? 1 : 0 }}
                transition={fade}
              >
                {!compact && <Explorer />}
                <Editor compact={compact} terminal={!compact} />
                <Agent {...state} compact={compact} />
              </motion.div>
              <motion.div
                initial={false}
                aria-hidden={mode !== "Agent"}
                animate={{ opacity: mode === "Agent" ? 1 : 0 }}
                transition={fade}
              >
                <AgentView compact={compact} />
              </motion.div>
            </div>
          );
          return compact ? (
            content
          ) : (
            <Window
              lightsSize="large"
              className="wp-window"
              toolbar={
                <div className="wp-controls">
                  <PanelLeft size={15} />
                  <PanelRight size={15} />
                </div>
              }
            >
              {content}
            </Window>
          );
        }}
      </Stage>
    </div>
  );
}
