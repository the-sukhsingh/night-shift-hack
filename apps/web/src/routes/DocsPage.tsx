import { ArrowUp, ArrowUpRight, Check, Copy, Github, Menu, Moon, Sun, X } from "lucide-react";
import { useEffect, useState } from "react";
import { BrowcodeMark, BrowcodeWordmark } from "@/components/BrowcodeLogo";
import { Button } from "@/components/ui/button";
import { APP_ORIGIN, SITE_MODE } from "@/lib/site-config";
import { toggleTheme, useTheme } from "@/lib/theme";
import "./landing.css";
import "./docs.css";

const GITHUB_URL = "https://github.com/the-sukhsingh/browcode";

const toc = [
  ["quick-start", "Quick start"],
  ["architecture", "Architecture"],
  ["self-host-local", "Run locally from source"],
  ["self-host-prod", "Self-host in production"],
  ["daemon-cli", "Daemon CLI options"],
  ["env-vars", "Environment variables"],
  ["coding-agent", "Coding agent"],
  ["security", "Security"],
] as const;

function navigatePath(e: React.MouseEvent<HTMLAnchorElement>, path: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0 });
}

function CodeBlock({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  return (
    <div className="lp-docs-code">
      <div className="lp-docs-code-head">
        <span>{label}</span>
        <button type="button" className="lp-docs-copy" onClick={onCopy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function DocsPage() {
  const dark = useTheme() === "dark";
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    document.title = "Documentation — Browcode";
  }, []);

  return (
    <div className="landing lp" id="lp-top" tabIndex={-1}>
      <header className="lp-header">
        <div className="lp-nav-bar">
          <a
            href="/"
            className="lp-logo"
            aria-label="Browcode home"
            onClick={(e) => navigatePath(e, "/")}
          >
            <BrowcodeMark size={29} />
            <BrowcodeWordmark />
          </a>
          <nav data-open={menu} id="lp-nav" aria-label="Main">
            <a href="/" onClick={(e) => { setMenu(false); navigatePath(e, "/"); }}>
              Home
            </a>
            <a href="/docs" aria-current="page" onClick={(e) => { setMenu(false); navigatePath(e, "/docs"); }}>
              Docs
            </a>
            <a href="/blog" onClick={(e) => { setMenu(false); navigatePath(e, "/blog"); }}>
              Blog
            </a>
          </nav>
          <div className="lp-actions">
            <a href={GITHUB_URL} rel="noopener noreferrer" aria-label="Browcode on GitHub" title="Browcode on GitHub">
              <Github size={17} />
            </a>
            <button
              className="lp-theme"
              aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
              onClick={toggleTheme}
            >
              {dark ? <Sun size={18} /> : <Moon size={17} />}
            </button>
            <Button
              render={
                SITE_MODE === "landing" ? (
                  <a href={`${APP_ORIGIN}/pair`} />
                ) : (
                  <a href="/pair" onClick={(e) => navigatePath(e, "/pair")} />
                )
              }
              nativeButton={false}
              variant="default"
              size="lg"
              className="btn-tactile"
            >
              Open workspace <ArrowUpRight />
            </Button>
            <button
              className="lp-menu"
              aria-label="Toggle navigation"
              aria-controls="lp-nav"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>

      <main className="lp-width lp-docs-wrap">
        <aside className="lp-docs-aside" aria-label="Documentation sections">
          <div className="lp-docs-aside-title">On this page</div>
          {toc.map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
            </a>
          ))}
        </aside>

        <article className="lp-docs-main">
          <header className="lp-docs-hero">
            <h1>Self-host and run Browcode</h1>
            <p>
              Run Browcode directly on your machine with one command, or self-host the relay, web IDE, and daemon on
              your own infrastructure.
            </p>
          </header>

          <section className="lp-docs-section" id="quick-start">
            <h2>Quick start</h2>
            <p>
              If you want to connect your local folder to the hosted web IDE and relay, run the CLI inside any project
              directory. Requires Node.js 20 or newer (and Git if you use the source control panel).
            </p>
            <CodeBlock label="Terminal" code="npx browcode ." />
            <p>
              The daemon registers a room on the relay and prints a pairing URL, a pairing code, and a QR code. Open the
              link in your browser or scan the QR code from your phone.
            </p>
          </section>

          <section className="lp-docs-section" id="architecture">
            <h2>Architecture</h2>
            <p>Browcode is a pnpm monorepo built with Turborepo consisting of three runtime services and three shared packages:</p>
            <div className="lp-docs-table-wrap">
              <table className="lp-docs-table">
                <thead>
                  <tr>
                    <th>Path</th>
                    <th>Package</th>
                    <th>Role</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><code>apps/daemon</code></td>
                    <td><code>browcode</code></td>
                    <td>Node CLI that serves files, Git, PTY terminals, and the OpenCode agent for one folder.</td>
                  </tr>
                  <tr>
                    <td><code>apps/web</code></td>
                    <td><code>@nightshift/web</code></td>
                    <td>React + Vite web IDE with Monaco editor, xterm terminal, Git panel, and agent sidebar.</td>
                  </tr>
                  <tr>
                    <td><code>apps/relay</code></td>
                    <td><code>@nightshift/relay</code></td>
                    <td>WebSocket signaling and fallback relay. Stores rooms in memory and only sees ciphertext.</td>
                  </tr>
                  <tr>
                    <td><code>packages/crypto</code></td>
                    <td><code>@nightshift/crypto</code></td>
                    <td>X25519 key exchange, HKDF key derivation, and AES-256-GCM session encryption.</td>
                  </tr>
                  <tr>
                    <td><code>packages/protocol</code></td>
                    <td><code>@nightshift/protocol</code></td>
                    <td>Zod schemas for JSON-RPC methods, events, relay frames, and chunking.</td>
                  </tr>
                  <tr>
                    <td><code>packages/transport-client</code></td>
                    <td><code>@nightshift/transport-client</code></td>
                    <td>Browser transport with authentication, WebRTC data channels, and relay fallback.</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <ol>
              <li>The daemon registers a room on the relay and prints a pairing URL with the secret in the URL fragment (<code>/connect#&lt;token&gt;</code>), so the relay never sees it.</li>
              <li>The browser and daemon perform an X25519 key exchange and prove shared secret possession with an HMAC.</li>
              <li>Both peers attempt direct WebRTC data channels. If NAT traversal fails, encrypted AES-256-GCM frames travel over the relay WebSocket.</li>
              <li>A reconnect token is stored in the browser for 12 hours by default so reloads reconnect without re-pairing.</li>
            </ol>
          </section>

          <section className="lp-docs-section" id="self-host-local">
            <h2>Run locally from source</h2>
            <p>
              To run the entire stack on your own machine or local network, you need Node.js 20+, pnpm 11
              (<code>corepack enable</code>), Git, and C++ build tools for <code>node-pty</code> if prebuilt binaries
              are unavailable for your platform.
            </p>
            <CodeBlock
              label="1. Clone and build"
              code={`git clone https://github.com/the-sukhsingh/browcode.git\ncd browcode\npnpm install\npnpm build`}
            />
            <p>Start the relay, web IDE, and daemon in three separate terminals:</p>
            <CodeBlock
              label="2. Start all three processes"
              code={`# Terminal 1 — Relay on ws://127.0.0.1:8787/ws\npnpm --filter @nightshift/relay start\n\n# Terminal 2 — Web IDE on http://localhost:3000\npnpm --filter @nightshift/web dev\n\n# Terminal 3 — Daemon for a project folder\nnode apps/daemon/dist/cli.js /path/to/project`}
            />
            <div className="lp-docs-note">
              <strong>Developing daemon changes:</strong> The compiled CLI runs from <code>dist</code>. Rebuild with{" "}
              <code>pnpm --filter browcode build</code>, or run with live reload using{" "}
              <code>pnpm --filter browcode dev</code>.
            </div>
            <p>
              To pair from another device on your LAN, bind the web IDE and relay to reachable addresses and pass them
              explicitly with <code>--web</code> and <code>--relay</code>.
            </p>
          </section>

          <section className="lp-docs-section" id="self-host-prod">
            <h2>Self-host in production</h2>
            <h3>1. Deploy the relay</h3>
            <p>
              Run <code>@nightshift/relay</code> on any Node.js host or container behind a TLS reverse proxy (Caddy,
              Nginx, Cloudflare, or Fly/Render) so browsers can connect over <code>wss://</code>.
            </p>
            <CodeBlock
              label="Relay server"
              code={`HOST=0.0.0.0 PORT=8787 pnpm --filter @nightshift/relay start`}
            />

            <h3>2. Build and serve the web IDE</h3>
            <p>
              Bake your self-hosted relay URL into the static web bundle at build time using{" "}
              <code>VITE_BROWCODE_RELAY_URL</code>:
            </p>
            <CodeBlock
              label="Build static web app"
              code={`VITE_BROWCODE_RELAY_URL=wss://relay.example.com/ws pnpm --filter @nightshift/web build`}
            />
            <p>
              Serve <code>apps/web/dist</code> from any static host or CDN with SPA fallback routing to{" "}
              <code>index.html</code>. You can also build standalone app-only or landing-only bundles via{" "}
              <code>build:app</code> and <code>build:landing</code>.
            </p>

            <h3>3. Connect your daemon</h3>
            <p>Point the CLI at your self-hosted relay and web origin (or set them via environment variables):</p>
            <CodeBlock
              label="Connect to self-hosted stack"
              code={`npx browcode /path/to/project \\\n  --relay wss://relay.example.com/ws \\\n  --web https://ide.example.com`}
            />
          </section>

          <section className="lp-docs-section" id="daemon-cli">
            <h2>Daemon CLI options</h2>
            <CodeBlock
              label="Usage"
              code={`browcode [dir] [options]\n\n  -r, --relay <url>              Relay WebSocket URL (default: wss://relay.browcode.sukhjitsingh.tech/ws)\n  -w, --web <url>                Web IDE origin URL (default: https://app.browcode.sukhjitsingh.tech)\n      --allow-workspace-switch   Allow switching folders from the browser UI\n      --roots <paths>            Comma-separated allowed workspace root folders\n      --session-ttl <hours>      Reconnect token TTL in hours (default: 12)\n      --opencode-url <url>       Connect to an existing opencode serve URL\n      --no-qr                    Suppress terminal QR code output\n  -h, --help                     Show this help message`}
            />
          </section>

          <section className="lp-docs-section" id="env-vars">
            <h2>Environment variables</h2>
            <div className="lp-docs-table-wrap">
              <table className="lp-docs-table">
                <thead>
                  <tr>
                    <th>Variable</th>
                    <th>Service</th>
                    <th>Purpose</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><code>BROWCODE_RELAY_URL</code></td>
                    <td>daemon</td>
                    <td>Relay WebSocket URL used when <code>--relay</code> is omitted.</td>
                  </tr>
                  <tr>
                    <td><code>BROWCODE_WEB_URL</code></td>
                    <td>daemon</td>
                    <td>Web origin used to build pairing URLs when <code>--web</code> is omitted.</td>
                  </tr>
                  <tr>
                    <td><code>BROWCODE_OPENCODE_BIN</code></td>
                    <td>daemon</td>
                    <td>Explicit path to the <code>opencode</code> binary.</td>
                  </tr>
                  <tr>
                    <td><code>VITE_BROWCODE_RELAY_URL</code></td>
                    <td>web</td>
                    <td>Default relay URL baked into the web build.</td>
                  </tr>
                  <tr>
                    <td><code>VITE_APP_URL</code></td>
                    <td>web</td>
                    <td>App origin linked from the landing-only build.</td>
                  </tr>
                  <tr>
                    <td><code>VITE_LANDING_URL</code></td>
                    <td>web</td>
                    <td>Landing origin linked from the app-only build.</td>
                  </tr>
                  <tr>
                    <td><code>HOST</code>, <code>PORT</code></td>
                    <td>relay</td>
                    <td>Listen address and port. Defaults are <code>0.0.0.0</code> and <code>8787</code>.</td>
                  </tr>
                  <tr>
                    <td><code>ROOM_TTL_MS</code></td>
                    <td>relay</td>
                    <td>Idle room lifetime in milliseconds. Default is 24 hours.</td>
                  </tr>
                  <tr>
                    <td><code>MAX_MESSAGE_BYTES</code></td>
                    <td>relay</td>
                    <td>Maximum WebSocket frame size. Default is 1 MiB.</td>
                  </tr>
                  <tr>
                    <td><code>ICE_SERVERS</code></td>
                    <td>relay</td>
                    <td>JSON array of STUN/TURN servers sent to peers.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="lp-docs-section" id="coding-agent">
            <h2>Coding agent</h2>
            <p>
              The agent sidebar connects to OpenCode via <code>@opencode-ai/sdk</code>. On first use, the daemon looks
              for an OpenCode binary in this order:
            </p>
            <ol>
              <li><code>BROWCODE_OPENCODE_BIN</code> environment variable</li>
              <li>The <code>opencode-ai@1.19.6</code> package bundled with the daemon</li>
              <li><code>opencode</code> on your system <code>PATH</code></li>
            </ol>
            <p>
              The SDK targets the OpenCode 1.x server API. If you already run <code>opencode serve</code>, pass its URL
              with <code>--opencode-url</code> so the daemon reuses your running server.
            </p>
          </section>

          <section className="lp-docs-section" id="security">
            <h2>Security</h2>
            <ul>
              <li><strong>Untrusted relay:</strong> The relay routes frames by room ID and cannot decrypt RPC payloads.</li>
              <li><strong>Private pairing links:</strong> Anyone with the pairing URL or code has full shell and file access to the served folder. Keep it private.</li>
              <li><strong>Folder confinement:</strong> The daemon serves a single directory and rejects paths outside it. Switching folders is disabled unless <code>--allow-workspace-switch</code> is passed, and <code>--roots</code> restricts allowed directories.</li>
              <li><strong>Local credentials:</strong> Agent API keys are stored on the machine running the daemon, never in the browser or relay.</li>
            </ul>
          </section>
        </article>
      </main>

      <footer>
        <div className="lp-width lp-footer-bar">
          <a
            href="/"
            className="lp-logo"
            aria-label="Browcode home"
            onClick={(e) => navigatePath(e, "/")}
          >
            <BrowcodeMark size={29} />
            <BrowcodeWordmark />
          </a>
          <div className="lp-links">
            <a href="/" onClick={(e) => navigatePath(e, "/")}>Home</a>
            <a href="/docs" onClick={(e) => navigatePath(e, "/docs")}>Docs</a>
            <a href="/blog" onClick={(e) => navigatePath(e, "/blog")}>Blog</a>
            <a href={GITHUB_URL} rel="noopener noreferrer">
              <Github size={16} /> GitHub
            </a>
          </div>
          <button
            className="lp-up"
            aria-label="Back to top"
            title="Back to top"
            onClick={() => document.getElementById("lp-top")?.scrollTo({ top: 0, behavior: "smooth" })}
          >
            <ArrowUp size={17} />
          </button>
        </div>
      </footer>
    </div>
  );
}
