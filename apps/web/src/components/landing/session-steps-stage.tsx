import { BrowcodeMark } from "@/components/BrowcodeLogo";
import { useTheme } from "@/lib/theme";
import {
  Badge,
  Card,
  Check,
  Code,
  Connector,
  Icon,
  Prompt,
  Stage,
  States,
  Window,
  type Act,
} from "./stageshow/kit";
import "./session-steps-stage.css";

const CODE_PREVIEW = [
  "const session = pair({",
  "  txKey, rxKey,",
  "  link: webrtc ?? ws,",
  "});",
];

type S = { arrived: boolean };
const initial: S = { arrived: false };
const poster: S = { arrived: true };

const enterScript = async (a: Act<S>) => {
  await a.wait(160);
  await a.set({ arrived: true });
};

/**
 * "Four moves from a folder to a session" built with the Stageshow kit.
 * Desktop passes the scroll-driven `step` (0..3) into one persistent Stage;
 * mobile renders each step card at `compact` (358px) with its own entrance.
 */
export function SessionStepsStage({ step }: { step: number }) {
  const theme = useTheme();
  const clamped = Math.max(0, Math.min(3, step));

  return (
    <Stage
      width={520}
      height={440}
      compact={{ below: 420, width: 358, height: 340 }}
      initial={initial}
      poster={poster}
      script={enterScript}
      play="once"
      theme={theme === "dark" ? "dark" : "light"}
      className="sss"
    >
      {(s, rect, layout) => {
        const compact = layout === "compact";
        const daemon = rect("daemon");
        const relay = rect("relay");
        const browser = rect("browser");
        const content = rect("content");
        const ready = daemon.width > 0 && relay.width > 0 && browser.width > 0;
        const showConn = ready && (s.arrived || clamped > 0);

        // Direct WebRTC link in Step 3
        const directFrom = compact
          ? { x: daemon.x + daemon.width * 0.5, y: daemon.y + daemon.height }
          : { x: daemon.x + daemon.width, y: daemon.y + 74 };
        const directTo = compact
          ? { x: daemon.x + daemon.width * 0.5, y: browser.y }
          : { x: browser.x + 150, y: daemon.y + 74 };
        const packetPath = `M${directFrom.x} ${directFrom.y}L${directTo.x} ${directTo.y}`;

        return (
          <>
            {/* 1. Hero Browser (fills right & bottom, bled cleanly) */}
            <Window
              url={
                clamped === 3 ? (
                  <>
                    browcode.app/<span className="sss-url-accent">ide</span>
                  </>
                ) : (
                  <>
                    browcode.app/connect
                    <span className={`sss-frag${clamped >= 1 ? " is-local" : ""}`}>#7fK2q9vA</span>
                  </>
                )
              }
              urlShape="pill"
              className="sss-browser"
              data-target="browser"
            >
              <div className="sss-browser-body">
                {/* Step 0: Quiet pairing screen */}
                <div className="sss-pane" data-on={clamped === 0 || undefined}>
                  <div className="sss-browser-content" data-target="content">
                    <BrowcodeMark size={22} />
                    <div className="sss-wait-title">Connect to Browcode</div>
                    <div className="sss-wait-sub">Open the pairing link or paste the code from your terminal.</div>
                    <div className="sss-wait-field">Pairing link or code</div>
                  </div>
                </div>

                {/* Step 1: Fragment parsed locally */}
                <div className="sss-pane" data-on={clamped === 1 || undefined}>
                  <div className="sss-browser-content">
                    <div className="sss-view-head">
                      <Icon name="lock" size={13} filled className="sss-view-icon" />
                      <span>Secret stays local</span>
                    </div>
                    <div className="sss-url-split">
                      <span className="sss-url-path">/connect</span>
                      <span className="sss-url-secret">#7fK2q9vA</span>
                    </div>
                    <div className="sss-note-row">
                      <span>Browsers never send the fragment after # to a server.</span>
                      <Badge tone="accent">Local only</Badge>
                    </div>
                  </div>
                </div>

                {/* Step 2: Key agreement */}
                <div className="sss-pane" data-on={clamped === 2 || undefined}>
                  <div className="sss-browser-content">
                    <div className="sss-view-head">
                      <Icon name="lock" size={13} filled className="sss-view-icon" />
                      <span>Keys derived</span>
                    </div>
                    <div className="sss-key-list">
                      <div className="sss-key-row">
                        <span className="sss-mono-label">X25519</span>
                        <Badge tone="success" icon={<Check on size={11} />}>
                          HMAC ok
                        </Badge>
                      </div>
                      <div className="sss-key-row">
                        <span className="sss-mono-label">AES-256</span>
                        <span className="sss-mono-pill">tx / rx</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Step 3: Live IDE workspace */}
                <div className="sss-pane" data-on={clamped === 3 || undefined}>
                  <div className="sss-ide">
                    <div className="sss-ide-bar">
                      <BrowcodeMark size={14} />
                      <span className="sss-ide-spacer" />
                      <Badge tone="success" dot>
                        Encrypted
                      </Badge>
                      <Badge tone="accent">WebRTC</Badge>
                    </div>
                    <div className="sss-ide-panes">
                      <aside className="sss-ide-tree">
                        <div className="sss-tree-item" data-selected>
                          <span className="sss-ts-badge">TS</span>
                          <span className="sss-tree-file">pair.ts</span>
                        </div>
                      </aside>
                      <div className="sss-ide-editor">
                        <div className="sss-ide-tab">pair.ts</div>
                        <Code lines={CODE_PREVIEW} start={14} className="sss-ide-code" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </Window>

            {/* 2. Daemon terminal satellite (straddles Browser's left margin) */}
            <Window
              chrome="terminal"
              title="dev-vm — zsh"
              className="sss-daemon"
              data-target="daemon"
            >
              <div className="ss-term sss-term-body">
                <Prompt path="~/app">npx browcode ./app</Prompt>
                <div>
                  Room r_8f2a · <span className="sss-term-code">7K2-QX9-41F</span>
                </div>
                {clamped === 0 || clamped === 1 ? (
                  <div className="dim">
                    /connect<span className="sss-term-frag">#7fK2q9vA</span>
                  </div>
                ) : clamped === 2 ? (
                  <div>X25519 · HKDF → AES-256</div>
                ) : (
                  <div className="ok">WebRTC direct · encrypted</div>
                )}
              </div>
            </Window>

            {/* 3. Relay node (bottom-left, below Daemon) */}
            <Card
              pad="small"
              gap={6}
              tone="surface"
              lift
              className="sss-relay"
              data-target="relay"
              data-active={clamped === 0 || undefined}
            >
              <div className="sss-relay-head">
                <Icon name="globe" size={13} className="sss-relay-icon" />
                <span>Relay</span>
                <span className="sss-relay-dot" />
              </div>
              <div className="sss-relay-status">
                <States
                  align="start"
                  value={`s${clamped}` as "s0" | "s1" | "s2" | "s3"}
                  states={{
                    s0: compact ? "Room ready" : "Room r_8f2a ready",
                    s1: compact ? "Room id only" : "Sees room id only",
                    s2: compact ? "Ciphertext only" : "Forwards handshake",
                    s3: compact ? "WS standby" : "Fallback standby",
                  }}
                />
              </div>
            </Card>

            {/* Step 0 connector: Daemon -> Relay */}
            <Connector
              show={showConn && clamped === 0}
              from={
                compact
                  ? { x: daemon.x + daemon.width, y: daemon.y + 52 }
                  : { x: daemon.x + 86, y: daemon.y + daemon.height }
              }
              to={
                compact
                  ? { x: relay.x, y: daemon.y + 52 }
                  : { x: relay.x + 86, y: relay.y }
              }
              route="straight"
              dashed
              arrow
              label={compact ? undefined : "Room r_8f2a"}
            />

            {/* Step 1 connector: Daemon -> Browser URL bar / content */}
            <Connector
              show={showConn && clamped === 1}
              from={
                compact
                  ? { x: daemon.x + daemon.width * 0.5, y: daemon.y + daemon.height }
                  : { x: daemon.x + daemon.width, y: daemon.y + 72 }
              }
              to={
                compact
                  ? { x: daemon.x + daemon.width * 0.5, y: browser.y }
                  : { x: content.x > 0 ? content.x - 6 : browser.x + 126, y: daemon.y + 72 }
              }
              route="straight"
              arrow
              label={compact ? "# stays local" : undefined}
            />

            {/* Step 2 connectors: X25519 + HMAC/AES exchange */}
            <Connector
              show={showConn && clamped === 2}
              from={
                compact
                  ? { x: daemon.x + 62, y: daemon.y + daemon.height }
                  : { x: daemon.x + daemon.width, y: daemon.y + 54 }
              }
              to={
                compact
                  ? { x: daemon.x + 62, y: browser.y }
                  : { x: content.x > 0 ? content.x - 6 : browser.x + 126, y: daemon.y + 54 }
              }
              route="straight"
              arrow
              label={compact ? "X25519" : undefined}
            />
            <Connector
              show={showConn && clamped === 2}
              from={
                compact
                  ? { x: daemon.x + 146, y: browser.y }
                  : { x: content.x > 0 ? content.x - 6 : browser.x + 126, y: daemon.y + 102 }
              }
              to={
                compact
                  ? { x: daemon.x + 146, y: daemon.y + daemon.height }
                  : { x: daemon.x + daemon.width, y: daemon.y + 102 }
              }
              route="straight"
              dashed
              arrow
              label={compact ? "AES" : undefined}
            />

            {/* Step 3 connectors: Direct WebRTC primary + quiet WS fallback */}
            <Connector
              show={showConn && clamped === 3}
              from={directFrom}
              to={directTo}
              route="straight"
              dots="both"
              label={compact ? "WebRTC" : undefined}
            />
            <Connector
              show={showConn && clamped === 3}
              className="sss-fallback-conn"
              from={
                compact
                  ? { x: relay.x + relay.width * 0.5, y: relay.y + relay.height }
                  : { x: daemon.x + 86, y: daemon.y + daemon.height }
              }
              to={
                compact
                  ? { x: relay.x + relay.width * 0.5, y: browser.y }
                  : { x: relay.x + 86, y: relay.y }
              }
              route="straight"
              dashed
              dots="none"
              label={compact ? "WS" : "WS fallback"}
            />
            {showConn && clamped === 3 ? (
              <svg className="sss-packet-svg" aria-hidden="true">
                <circle r="3" className="sss-packet-dot" style={{ offsetPath: `path('${packetPath}')` }} />
                <circle
                  r="3"
                  className="sss-packet-dot"
                  style={{ offsetPath: `path('${packetPath}')`, animationDelay: "1.2s" }}
                />
              </svg>
            ) : null}
          </>
        );
      }}
    </Stage>
  );
}
