import { Code2, GitBranch, Lock, QrCode, Terminal } from "lucide-react";
import { useCallback } from "react";
import { BrowcodeMark } from "@/components/BrowcodeLogo";
import { useTheme } from "@/lib/theme";
import {
  Badge,
  Button,
  Card,
  Caret,
  Check,
  Collapse,
  Field,
  Prompt,
  Spinner,
  Stage,
  States,
  type Act,
} from "./stageshow/kit";
import { Row } from "./stageshow/kit/parts/Row";
import "./setup-steps.css";

const steps = [
  {
    id: "start",
    title: "Start in your project folder",
    body: "Run npx browcode . on your computer or VM.",
    icon: Terminal,
  },
  {
    id: "pair",
    title: "Pair your browser",
    body: "Open the link from your terminal or scan the QR code.",
    icon: QrCode,
  },
  {
    id: "work",
    title: "Get to work",
    body: "Edit files, run tests, and ask your agent in one workspace.",
    icon: Code2,
  },
] as const;

type S1 = { cmd: string; step: number };
const s1Init: S1 = { cmd: "", step: 0 };
const s1Poster: S1 = { cmd: "npx browcode .", step: 3 };
async function s1Script(a: Act<S1>) {
  await a.wait(320);
  await a.type("cmd", "npx browcode .", { interval: 44 });
  await a.wait(220);
  await a.set({ step: 1 });
  await a.wait(320);
  await a.set({ step: 2 });
  await a.wait(320);
  await a.set({ step: 3 });
  await a.wait(2400);
}

type S2 = { code: string; status: "idle" | "connecting" | "connected" };
const s2Init: S2 = { code: "", status: "idle" };
const s2Poster: S2 = { code: "7K2-QX9-41F", status: "connected" };
async function s2Script(a: Act<S2>) {
  await a.wait(420);
  await a.move("field");
  await a.click();
  await a.type("code", "7K2-QX9-41F", { interval: 44 });
  await a.wait(260);
  await a.move("connect");
  await a.click();
  await a.set({ status: "connecting" });
  await a.wait(640);
  await a.set({ status: "connected" });
  await a.move("rest");
  await a.wait(2400);
}

type S3 = { phase: 0 | 1 | 2 };
const s3Init: S3 = { phase: 0 };
const s3Poster: S3 = { phase: 2 };
async function s3Script(a: Act<S3>) {
  await a.wait(550);
  await a.set({ phase: 1 });
  await a.wait(650);
  await a.set({ phase: 2 });
  await a.wait(2500);
}

/* Card 1: Dark CLI terminal bleeding right + bottom */
function BootStage() {
  const script = useCallback(s1Script, []);
  return (
    <Stage
      width={344}
      height={240}
      initial={s1Init}
      poster={s1Poster}
      script={script}
      play="loop"
      theme="dark"
      greys="cool"
      fidelity="realistic"
      className="hw-stage-box hw-stage-dark"
    >
      {(s) => (
        <div className="hw-cli">
          <div className="hw-cli-prompt">
            <Prompt>
              {s.cmd}
              <Caret still={s.step > 0} />
            </Prompt>
          </div>
          <div className="hw-cli-steps">
            <Collapse open={s.step >= 1}>
              <Row pad={8} lead={<Check on size={13} />} title="Daemon listening" />
            </Collapse>
            <Collapse open={s.step >= 2}>
              <Row pad={8} lead={<Lock size={13} />} title="E2EE keys ready" />
            </Collapse>
            <Collapse open={s.step >= 3}>
              <Row
                pad={8}
                lead={<QrCode size={13} />}
                title="Room ready"
                meta={<Badge tone="success">7K2-QX9</Badge>}
              />
            </Collapse>
          </div>
        </div>
      )}
    </Stage>
  );
}

/* Card 2: Offset pairing card bleeding right + bottom with interactive cursor */
function PairStage() {
  const theme = useTheme();
  const script = useCallback(s2Script, []);
  return (
    <Stage
      width={344}
      height={240}
      initial={s2Init}
      poster={s2Poster}
      script={script}
      play="loop"
      cursor={{ at: "rest" }}
      theme={theme}
      greys="cool"
      fidelity="realistic"
      className="hw-stage-box hw-stage-pair"
    >
      {(s) => (
        <Card className="hw-pair-sheet" lift>
          <div className="hw-pair-top">
            <BrowcodeMark size={20} />
            <span className="hw-surface-title">Pair browser</span>
          </div>
          <Field
            data-target="field"
            label="Pairing code"
            value={s.code}
            placeholder="XXX-XXX-XXX"
          />
          <Button
            data-target="connect"
            variant="primary"
            className="hw-pair-btn"
          >
            <States
              value={s.status}
              states={{
                idle: <span>Connect</span>,
                connecting: (
                  <span className="hw-btn-row">
                    <Spinner size={14} /> Connecting
                  </span>
                ),
                connected: (
                  <span className="hw-btn-row">
                    <Check on size={14} /> Connected
                  </span>
                ),
              }}
            />
          </Button>
          <div data-target="rest" className="hw-rest" />
        </Card>
      )}
    </Stage>
  );
}

/* Card 3: Centered workspace receipt/confirmation card with animated progress track */
function WorkStage() {
  const theme = useTheme();
  const script = useCallback(s3Script, []);
  return (
    <Stage
      width={344}
      height={240}
      initial={s3Init}
      poster={s3Poster}
      script={script}
      play="loop"
      theme={theme}
      greys="cool"
      fidelity="realistic"
      className="hw-stage-box hw-stage-work"
    >
      {(s) => (
        <Card className="hw-receipt" lift>
          <div className="hw-receipt-band" />
          <div className="hw-receipt-head">
            <span className="hw-branch-row">
              <GitBranch size={14} /> storefront
            </span>
            <States
              value={s.phase === 2 ? "synced" : "running"}
              align="end"
              states={{
                running: <Badge dot>Running</Badge>,
                synced: (
                  <Badge dot tone="success">
                    Synced
                  </Badge>
                ),
              }}
            />
          </div>
          <div className="hw-receipt-stat">
            <States
              value={s.phase === 0 ? "edit" : s.phase === 1 ? "test" : "pass"}
              states={{
                edit: <span>cart.ts saved</span>,
                test: <span>Running tests</span>,
                pass: <span>12 tests passed</span>,
              }}
            />
          </div>
          <div className="hw-track" aria-hidden="true">
            <div
              className="hw-track-fill"
              data-phase={s.phase}
            />
            <span className="hw-track-dot" data-phase={s.phase} />
          </div>
          <div className="hw-receipt-foot">
            <span>Saved to local disk</span>
            <span>main</span>
          </div>
        </Card>
      )}
    </Stage>
  );
}

export function SetupSteps() {
  return (
    <div className="hw-grid">
      {steps.map(({ id, title, body, icon: Icon }, index) => (
        <div className="hw-col" key={id}>
          <div className="hw-node-row">
            <span className="hw-node">
              <Icon size={16} />
            </span>
            {index < steps.length - 1 && <span className="hw-connector" aria-hidden="true" />}
          </div>
          <h3 className="hw-title">{title}</h3>
          <p className="hw-body">{body}</p>
          <div className="hw-stage" aria-hidden="true">
            {id === "start" && <BootStage />}
            {id === "pair" && <PairStage />}
            {id === "work" && <WorkStage />}
          </div>
        </div>
      ))}
    </div>
  );
}
