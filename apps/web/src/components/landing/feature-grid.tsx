import {
  Check,
  ChevronDown,
  Code2,
  FileCode2,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { motion, useSpring } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { AgentLogo } from "@/components/agent/agent-logo";
import { useTheme } from "@/lib/theme";
import { Badge, Card, Code, Collapse, Stage, States, Window, useReducedMotion, type Act } from "./stageshow/kit";
import { Row } from "./stageshow/kit/parts/Row";
import "./feature-grid.css";

const tiles = [
  {
    id: "editor",
    title: "Code editor",
    text: "Edit the files on your laptop or VM. Every save goes straight to disk.",
  },
  {
    id: "agents",
    title: "Coding agents",
    text: "Work with OpenCode, Claude, Codex, Gemini or Kiro in the same project.",
  },
  {
    id: "terminal",
    title: "Integrated terminal",
    text: "Run builds and tests with your own shell, tools and environment variables.",
  },
  {
    id: "git",
    title: "Source control",
    text: "Review diffs, stage changes and commit with your existing Git setup.",
  },
] as const;
type Tile = (typeof tiles)[number];
type Beat = { ready: boolean; command: string };
const before: Beat = { ready: false, command: "" };
const after: Beat = { ready: true, command: "npm test" };
const scripts = tiles.map(({ id }, index) => async (a: Act<Beat>) => {
  await a.wait(400 + index * 110);
  if (id === "terminal") {
    await a.type("command", after.command, { interval: 70 });
    await a.wait(320);
  }
  await a.set({ ready: true });
});

function Editor({ wide, ready }: { wide: boolean; ready: boolean }) {
  return (
    <Window
      className="fg-window"
      title="storefront"
      toolbar={
        <States
          value={ready ? "saved" : "editing"}
          align="end"
          states={{
            editing: <Badge dot>Editing</Badge>,
            saved: (
              <Badge dot tone="success">
                Saved
              </Badge>
            ),
          }}
        />
      }
    >
      <div className="fg-editor">
        {wide && (
          <div className="fg-tree">
            <Row pad={6} lead={<FolderOpen size={15} />} title="src" meta={<ChevronDown size={13} />} />
            {["app.ts", "cart.ts", "products.ts", "types.ts"].map((name) => (
              <Row key={name} lead={<b>TS</b>} selected={name === "cart.ts"} pad={6} title={name} />
            ))}
          </div>
        )}
        <div className="fg-source">
          <div className="fg-file">
            <b>TS</b>cart.ts <X size={13} />
          </div>
          <Code
            start={12}
            lines={["export function price(", "  item: Product", ") {", "  return item.price;", "}"]}
          />
        </div>
      </div>
    </Window>
  );
}

function Agents({ ready }: { ready: boolean }) {
  return (
    <div className="fg-agents" data-ready={ready}>
      {["kiro", "claude", "opencode", "codex", "gemini"].map((id, i) => (
        <div className="fg-key" key={id} style={{ transitionDelay: i * 65 + "ms" }}>
          <AgentLogo id={id} />
        </div>
      ))}
    </div>
  );
}

function Shell({ command, ready }: Beat) {
  return (
    <div className="fg-shell">
      <div className="fg-path">
        <Terminal size={16} /> <span>~/storefront</span> <GitBranch size={14} /> <span>main</span>
      </div>
      <div>
        <span>❯</span> {command}
        <span className="fg-caret" data-finished={ready} />
      </div>
      <Collapse open={ready}>
        <div>
          <span>✓</span> cart.test.ts (8)
        </div>
        <div>
          <span>✓</span> checkout.test.ts (4)
        </div>
        <div className="fg-passed">
          Tests <span>12 passed</span> (12)
        </div>
      </Collapse>
    </div>
  );
}

function Changes({ ready, wide }: { ready: boolean; wide: boolean }) {
  return (
    <Card className="fg-changes" lift>
      <div className="fg-branch">
        <GitBranch size={15} /> fix/timeout <GitCommitHorizontal size={16} />
        {wide && "e5c82af"}
      </div>
      <div className="fg-filename">
        <FileCode2 size={16} />
        client.ts{" "}
        <States
          value={ready ? "staged" : "modified"}
          align="end"
          states={{
            modified: <Badge>Modified</Badge>,
            staged: (
              <Badge tone="success" icon={<Check size={12} />}>
                Staged
              </Badge>
            ),
          }}
        />
      </div>
      <Code
        start={18}
        lines={[
          "const config = {",
          { text: "  timeout: 1000,", kind: "del" },
          { text: "  timeout: 5000,", kind: "add" },
          "  retries: 3,",
          "};",
        ]}
      />
    </Card>
  );
}

function TileBadge({ id }: { id: Tile["id"] }) {
  const Icon =
    id === "editor" ? Code2 : id === "agents" ? Sparkles : id === "terminal" ? Terminal : GitBranch;
  return (
    <div className="fg-corner" aria-hidden="true">
      <div className="fg-badge">
        <Icon size={18} strokeWidth={2} />
      </div>
    </div>
  );
}

// Each illustration keeps native type sizes. The article owns the crop at every width.
function FeatureTile({ tile, index }: { tile: Tile; index: number }) {
  const reduced = useReducedMotion();
  const x = useSpring(0, { stiffness: 400, damping: 36 });
  const y = useSpring(0, { stiffness: 400, damping: 36 });
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);
  const theme = useTheme();
  useLayoutEffect(() => {
    const node = host.current;
    if (!node) return;
    const measure = () => setWidth(Math.max(1, node.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const wide = width >= 505;
  return (
    <article
      data-crop=""
      className={"fg-tile fg-" + tile.id + "-tile"}
      onPointerEnter={(event) => {
        if (reduced || event.pointerType !== "mouse") return;
        const rect = event.currentTarget.getBoundingClientRect();
        x.jump(event.clientX - rect.left);
        y.jump(event.clientY - rect.top);
      }}
      onPointerMove={(event) => {
        if (reduced || event.pointerType !== "mouse") return;
        const rect = event.currentTarget.getBoundingClientRect();
        x.set(event.clientX - rect.left);
        y.set(event.clientY - rect.top);
      }}
    >
      <motion.div aria-hidden="true" className="fg-glow" style={{ x, y }} />
      <TileBadge id={tile.id} />
      <div className="fg-copy">
        <h3>{tile.title}</h3>
        <p>{tile.text}</p>
      </div>
      <div className="fg-art" ref={host} aria-hidden="true">
        <Stage
          width={width}
          height={228}
          initial={before}
          poster={after}
          theme={tile.id === "terminal" ? "dark" : theme}
          greys="cool"
          fidelity="realistic"
          play="once"
          script={scripts[index]}
        >
          {(state) => {
            switch (tile.id) {
              case "editor":
                return <Editor wide={wide} ready={state.ready} />;
              case "agents":
                return <Agents ready={state.ready} />;
              case "terminal":
                return <Shell {...state} />;
              case "git":
                return <Changes ready={state.ready} wide={wide} />;
            }
          }}
        </Stage>
      </div>
    </article>
  );
}

export function Features() {
  return (
    <section id="features" tabIndex={-1} className="lp-width lp-section">
      <h2>Features</h2>
      <div className="fg-grid">
        {tiles.map((tile, index) => (
          <FeatureTile key={tile.id} tile={tile} index={index} />
        ))}
      </div>
    </section>
  );
}
