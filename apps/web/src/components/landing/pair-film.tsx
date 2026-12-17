import { AnimatePresence, motion } from "motion/react";
import { useCallback } from "react";
import { AgentLogo } from "@/components/agent/agent-logo";
import { BrowcodeMark } from "@/components/BrowcodeLogo";
import { useTheme } from "@/lib/theme";
import {
  Badge,
  Card,
  Caret,
  Collapse,
  Field,
  Prompt,
  Spinner,
  Stage,
  States,
  Stream,
  Window,
  useReducedMotion,
  type Act,
} from "./stageshow/kit";
import "./pair-film.css";

export type SetupStep = 0 | 1 | 2;
const command = "npx browcode .";
const code = "7K2-QX9-41F";
const answer = "The health check is in server.ts. It returns a 200 response when the service is running.";
const words = answer.split(" ").length;

type Scene = {
  step: SetupStep;
  command: string;
  ready: boolean;
  field: string;
  connecting: boolean;
  words: number;
};
const initial: Scene = { step: 0, command: "", ready: false, field: "", connecting: false, words: 0 };
const starts: [Scene, Scene, Scene] = [initial, { ...initial, step: 1 }, { ...initial, step: 2 }];
const stills: [Scene, Scene, Scene] = [
  { ...initial, command, ready: true },
  { ...starts[1], field: code },
  { ...starts[2], words },
];

async function script(a: Act<Scene>, start: SetupStep, single: boolean, onStep: (step: SetupStep) => void) {
  onStep(start);
  if (start === 0) {
    await a.wait(420);
    await a.type("command", command, { interval: 52 });
    await a.wait(260);
    await a.set({ ready: true });
    if (single) return;
    await a.wait(2600);
  }
  if (start <= 1) {
    onStep(1);
    await a.set({ step: 1 });
    await a.wait(650);
    await a.move("field");
    await a.click();
    await a.type("field", code, { interval: 52 });
    if (single) return;
    await a.wait(420);
    await a.move("connect");
    await a.click();
    await a.set({ connecting: true });
    await a.wait(900);
    await a.move("rest");
  }
  onStep(2);
  await a.set({ step: 2 });
  await a.wait(600);
  for (let i = 1; i <= words; i++) {
    a.put({ words: i });
    await a.wait(62);
  }
}

type Props = { start: SetupStep; single: boolean; onStep: (step: SetupStep) => void };

export function PairFilm({ start, onStep, single }: Props) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const play = useCallback((a: Act<Scene>) => script(a, start, single, onStep), [start, single, onStep]);
  return (
    <Stage
      width={460}
      height={364}
      compact={{ below: 420, width: 324, height: 254 }}
      initial={starts[start]}
      poster={stills[start]}
      script={play}
      play="once"
      cursor={start === 1 || !single ? { at: "rest" } : undefined}
      theme={theme}
      greys="cool"
      fidelity="realistic"
      className="pf"
    >
      {(s, _rect, layout) => (
        <>
          <AnimatePresence initial={false}>
            <motion.div
              key={s.step}
              className="pf-scene"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.2, ease: "easeOut" }}
            >
              {s.step === 0 && (
                <Window className="pf-term" chrome="terminal" title="acme-api — zsh">
                  <div className="ss-term pf-term-body">
                    <div className="pf-history">
                      <Prompt path="~/acme-api">ls</Prompt>
                      <div>package.json　src　tsconfig.json</div>
                    </div>
                    <Prompt path="~/acme-api">
                      {s.command}
                      {!s.ready && <Caret />}
                    </Prompt>
                    <div className="pf-output" aria-hidden={!s.ready}>
                      <span className="ok">✓ Browcode is ready</span>
                      <div>
                        <span>Workspace</span> ~/acme-api
                      </div>
                      <div>
                        <span>Pair code</span> <b>{code}</b>
                      </div>
                    </div>
                  </div>
                  <div className="pf-status">
                    <span>acme-api</span>
                    <span>main</span>
                  </div>
                </Window>
              )}
              {s.step === 1 && (
                <Window
                  className="pf-browser"
                  {...(layout === "wide"
                    ? { url: "browcode.app/pair", urlShape: "pill" as const }
                    : { title: "Browcode" })}
                >
                  <div className="pf-pair">
                    <BrowcodeMark size={32} />
                    <strong>Connect to Browcode</strong>
                    <div
                      className="pf-field"
                      data-target="field"
                      data-cursor="ibeam"
                      data-filled={s.field ? true : undefined}
                    >
                      {s.field || "Pairing link or code"}
                    </div>
                    <div className="pf-connect" data-target="connect" data-cursor="pointer">
                      <States
                        value={s.connecting ? "busy" : "idle"}
                        states={{
                          idle: <span>Connect</span>,
                          busy: (
                            <span className="pf-busy">
                              <Spinner size={12} />
                              Connecting
                            </span>
                          ),
                        }}
                      />
                    </div>
                  </div>
                </Window>
              )}
              {s.step === 2 && (
                <Window
                  className="pf-browser"
                  title="acme-api"
                  toolbar={
                    <Badge tone="success" dot>
                      Connected
                    </Badge>
                  }
                >
                  <div className="pf-agent">
                    <div className="pf-head">
                      <AgentLogo id="opencode" className="size-4" />
                      OpenCode
                    </div>
                    <Card tone="sunken" pad="small" className="pf-question">
                      Where is the health check?
                    </Card>
                    <Stream className="pf-answer" text={answer} count={s.words} />
                    <Collapse open={s.words === words}>
                      <div className="pf-source">
                        <b>TS</b>server.ts <span>8–10</span>
                      </div>
                    </Collapse>
                    <Field className="pf-composer" value="" placeholder="Ask a follow-up…" />
                  </div>
                </Window>
              )}
            </motion.div>
          </AnimatePresence>
          <span data-target="rest" className="pf-rest" />
        </>
      )}
    </Stage>
  );
}
