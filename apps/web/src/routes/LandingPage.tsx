import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ArrowUp,
  Copy,
  Sun,
  Github,
  Menu,
  Moon,
  Plus,
  Terminal,
  X,
} from "lucide-react";
import { motion, MotionConfig } from "motion/react";
import { useReducedMotion } from "@/components/landing/stageshow/kit/reduced-motion";
import { useEffect, useRef, useState } from "react";
import { BrowcodeMark, BrowcodeWordmark } from "@/components/BrowcodeLogo";
import { SetupSteps } from "@/components/landing/setup-steps";
import { SignalWave } from "@/components/landing/signal-wave";
import { WorkspacePreview } from "@/components/landing/workspace-preview";
import { toggleTheme, useTheme } from "@/lib/theme";
import { Features } from "@/components/landing/feature-grid";
import { Button } from "@/components/ui/button";
import { getDefaultRelayUrl, loadReconnectSession } from "@/lib/session-storage";
import { APP_ORIGIN, SITE_MODE } from "@/lib/site-config";
import "./landing.css";

const github = "https://github.com/the-sukhsingh/browcode";
const portfolio = "https://sukhjitsingh.tech";
const sections = [
  ["features", "Features"],
  ["how", "How it works"],
  ["faq", "FAQ"],
] as const;
const questions = [
  [
    "What do I need to get started?",
    "Install Node.js 20 or newer on the machine that holds your project. Run the command above from your project folder to get a pairing link. Install Git there if you want to use the source control panel.",
  ],
  [
    "Can I use Browcode from my phone?",
    "Yes. Scan the QR code in your terminal to open the workspace in your phone’s browser. Your phone needs to be able to reach the web app and relay. Nothing needs to be installed on the phone.",
  ],
  [
    "Does my computer need to stay on?",
    "Yes. The machine running Browcode needs to stay awake and connected. If you want to close your laptop, you can run Browcode on a remote development machine instead.",
  ],
  [
    "Do I have to pair again after a refresh?",
    "Your browser saves a reconnect token that lasts 12 hours by default. While the same session is running, you can reopen it in that browser. After the token expires, use the pairing link again.",
  ],
  [
    "Where does my code live?",
    "Your project stays on the machine running Browcode. The browser requests files as you open them and saves edits back to that same folder.",
  ],
  [
    "What can the relay see?",
    "The relay sees the room ID, frame sizes and timing. Your browser and daemon encrypt files, shell output and agent conversations end to end, even when a direct WebRTC connection is unavailable.",
  ],
  [
    "Who can access my workspace?",
    "Keep your pairing link and code private. Anyone who pairs can use the files and terminal with the permissions of the account running Browcode.",
  ],
  [
    "Where are agent credentials stored?",
    "API keys you save are written to disk on the machine running the daemon. The browser and relay do not store them.",
  ],
];
const settle = { type: "spring", stiffness: 280, damping: 22 } as const;

function Logo({ onClick }: { onClick: () => void }) {
  return (
    <button className="lp-logo" onClick={onClick} aria-label="Browcode home">
      <BrowcodeMark size={29} />
      <BrowcodeWordmark />
    </button>
  );
}

function Command() {
  const relay = getDefaultRelayUrl();
  const command =
    relay === "ws://127.0.0.1:8787/ws" || relay === "wss://relay.browcode.sukhjitsingh.tech/ws"
      ? "npx browcode ."
      : `npx browcode . --relay ${relay}`;
  const [status, setStatus] = useState("");
  const timer = useRef<number | undefined>(undefined);
  const code = useRef<HTMLElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setStatus("Copied");
    } catch {
      if (code.current) window.getSelection()?.selectAllChildren(code.current);
      setStatus("Copy the selected command");
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus(""), 2000);
  }
  return (
    <div className="lp-command">
      <motion.button
        aria-label={`Copy command: ${command}`}
        title={command}
        onClick={copy}
        whileTap={{ scale: 0.98 }}
        transition={settle}
      >
        <Terminal size={16} />
        <code ref={code}>{command}</code>
        <motion.span
          key={status}
          initial={{ scale: 0.65 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 520, damping: 16 }}
        >
          {status === "Copied" ? <Check size={15} /> : <Copy size={15} />}
        </motion.span>
      </motion.button>
      <span role="status">{status}</span>
    </div>
  );
}

function Setup() {
  return (
    <section className="lp-width lp-section" id="how" tabIndex={-1}>
      <h2>How it works</h2>
      <SetupSteps />
    </section>
  );
}

function WorkspaceActions({ label }: { label: string }) {
  return (
    <div className="lp-cta">
      <Button
        render={SITE_MODE === "landing" ? <a href={`${APP_ORIGIN}/pair`} /> : <Link to="/pair" />}
        nativeButton={false}
        variant="default"
        size="lg"
        className="btn-tactile"
      >
        <span>{label}</span>
        <ArrowUpRight />
      </Button>
      <Command />
    </div>
  );
}

export function LandingPage() {
  const saved = loadReconnectSession();
  const label = saved ? `Resume ${saved.workspaceName}` : "Open workspace";
  const [menu, setMenu] = useState(false);
  const dark = useTheme() === "dark";
  const menuRef = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    document.title = "Browcode — Your local IDE, anywhere.";
  }, []);
  useEffect(() => {
    if (menu) document.querySelector<HTMLButtonElement>("#lp-nav button")?.focus();
  }, [menu]);
  function jump(id: string) {
    setMenu(false);
    const target = document.getElementById(id);
    if (id === "lp-top") {
      target?.scrollTo({ top: 0, behavior: reduced ? "instant" : "smooth" });
      target?.focus({ preventScroll: true });
      return;
    }
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ behavior: reduced ? "instant" : "smooth" });
  }
  return (
    <MotionConfig reducedMotion="user">
      <div
        className="landing lp"
        id="lp-top"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (menu && event.key === "Escape") {
            setMenu(false);
            menuRef.current?.focus();
          }
        }}
      >
        <header
          className="lp-header"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false);
          }}
        >
          <div className="lp-nav-bar">
            <Logo onClick={() => jump("lp-top")} />
            <nav data-open={menu} id="lp-nav" aria-label="Main">
              {sections.map(([id, title]) => (
                <button key={id} onClick={() => jump(id)}>
                  {title}
                </button>
              ))}
              <a
                href="/docs"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  setMenu(false);
                  window.history.pushState(null, "", "/docs");
                  window.dispatchEvent(new PopStateEvent("popstate"));
                  window.scrollTo({ top: 0 });
                }}
              >
                Docs
              </a>
              <a
                href="/blog"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  setMenu(false);
                  window.history.pushState(null, "", "/blog");
                  window.dispatchEvent(new PopStateEvent("popstate"));
                  window.scrollTo({ top: 0 });
                }}
              >
                Blog
              </a>
            </nav>
            <div className="lp-actions">
              <a href={github} rel="noopener noreferrer" aria-label="Browcode on GitHub" title="Browcode on GitHub">
                <Github size={17} />
              </a>
              <button
                className="lp-theme"
                aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
                onClick={toggleTheme}
              >
                {dark ? <Sun size={18} /> : <Moon size={17} />}
              </button>
              <Button variant="default" size="lg" className="btn-tactile" onClick={() => jump("how")}>
                Get started <ArrowRight />
              </Button>
              <button
                ref={menuRef}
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
        <main>
          <section className="lp-hero">
            <SignalWave />
            <div className="lp-intro">
              <h1>
                Your local IDE, <span>anywhere.</span>
              </h1>
              <p>
                Edit files, run terminal commands, and use AI agents from any browser.
              </p>
              <WorkspaceActions label={label} />
            </div>
            <figure className="lp-workspace bg-transparent">
              <WorkspacePreview />
              <figcaption className="sr-only">
                Switch between the editor and agent views of an OpenCode session adding a health check.
              </figcaption>
            </figure>
          </section>
          <Features />
          <Setup />
          <section className="lp-width lp-section lp-split" id="faq" tabIndex={-1}>
            <div className="lp-faq-intro">
              <h2>
                Questions
                <br />
                developers ask
              </h2>
              <p>Still deciding? Ask a question or report an issue on GitHub.</p>
              <a className="lp-faq-pill" href={github + "/issues"} rel="noopener noreferrer">
                Open an issue
              </a>
            </div>
            <div className="lp-faq-list">
              {questions.map(([title, body], index) => (
                <details key={title} open={index === 0}>
                  <summary>
                    <span>{title}</span>
                    <span className="lp-faq-icon" aria-hidden="true">
                      <Plus size={15} />
                    </span>
                  </summary>
                  <p>{body}</p>
                </details>
              ))}
            </div>
          </section>
        </main>
        <footer>
          <div className="lp-final">
            <h2>
              Your workspace, <span>one link away.</span>
            </h2>
            <WorkspaceActions label={label} />
          </div>
          <div className="lp-width lp-footer-bar">
            <Logo onClick={() => jump("lp-top")} />
            <div className="lp-links">
              {sections.map(([id, title]) => (
                <button key={id} onClick={() => jump(id)}>
                  {title}
                </button>
              ))}
              <a
                href="/docs"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  window.history.pushState(null, "", "/docs");
                  window.dispatchEvent(new PopStateEvent("popstate"));
                  window.scrollTo({ top: 0 });
                }}
              >
                Docs
              </a>
              <a
                href="/blog"
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  window.history.pushState(null, "", "/blog");
                  window.dispatchEvent(new PopStateEvent("popstate"));
                  window.scrollTo({ top: 0 });
                }}
              >
                Blog
              </a>
              <a href={github} rel="noopener noreferrer">
                <Github size={16} />
                GitHub
              </a>
            </div>
            <button className="lp-up" aria-label="Back to top" title="Back to top" onClick={() => jump("lp-top")}>
              <ArrowUp size={17} />
            </button>
          </div>
          <div className="lp-width lp-footnote">
            <span>© {new Date().getFullYear()} Browcode</span>
            <div className="lp-links">
              <a href={portfolio} target="_blank" rel="noopener noreferrer">
                Portfolio <ArrowUpRight size={13} />
              </a>
              <a href={github + "/releases"} rel="noopener noreferrer">
                Releases <ArrowUpRight size={13} />
              </a>
              <a href={github + "/issues"} rel="noopener noreferrer">
                Report an issue <ArrowUpRight size={13} />
              </a>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
