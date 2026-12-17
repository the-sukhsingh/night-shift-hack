export interface BlogSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  code?: {
    lang: string;
    snippet: string;
  };
}

export interface BlogFaq {
  q: string;
  a: string;
}

export interface BlogPost {
  slug: string;
  title: string;
  description: string;
  tldr: string;
  publishedAt: string;
  updatedAt: string;
  readingTime: string;
  category: string;
  keywords: string[];
  sections: BlogSection[];
  faq: BlogFaq[];
}

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: "introducing-browcode-local-ide-anywhere",
    title: "Introducing Browcode: Your Local IDE, Anywhere Without Uploading Your Code",
    description:
      "How Browcode lets you access your local files, terminal, Git, and AI coding agents from any desktop or mobile browser while keeping your source code on your machine.",
    tldr: "Browcode is a local-first browser IDE. You run npx browcode . in any project folder, open the printed pairing link or QR code in any browser, and work on your files, shell, Git, and AI agents over an end-to-end encrypted channel without syncing code to the cloud.",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    readingTime: "5 min read",
    category: "Overview",
    keywords: [
      "Browcode",
      "browser IDE",
      "local IDE",
      "remote development",
      "npx browcode",
      "end-to-end encrypted IDE",
    ],
    sections: [
      {
        heading: "Why keep code on your own machine?",
        paragraphs: [
          "Most browser-based IDEs require uploading your repository to a remote container or cloud VM. That introduces sync delays, duplicate environment setup, and third-party custody of your source code and secrets.",
          "Browcode flips the model: your laptop, workstation, or VM remains the single source of truth. A lightweight Node.js daemon runs directly inside your project directory and exposes files, Git, PTY terminals, and coding agents to any browser on demand.",
        ],
      },
      {
        heading: "The three-part architecture",
        paragraphs: [
          "Browcode is split into three focused runtime components that communicate over a zero-trust boundary:",
        ],
        bullets: [
          "Local Daemon (apps/daemon, npm package browcode): Runs on Node.js 20+ in your project folder, executes file, Git, PTY, and AI agent operations locally, and prints a pairing URL and QR code.",
          "Web IDE (apps/web at app.browcode.sukhjitsingh.tech): A React 19 and Vite application featuring Monaco Editor, an xterm.js terminal, a Git panel, quick search, and an AI agent sidebar.",
          "Signaling & Fallback Relay (apps/relay): An in-memory WebSocket server that introduces browser and daemon peers and forwards AES-256-GCM ciphertext when direct WebRTC cannot traverse NAT.",
        ],
      },
      {
        heading: "Getting started in one command",
        paragraphs: [
          "Navigate to any project folder on a machine with Node.js 20 or newer and run the CLI via npx. The daemon registers an ephemeral room and outputs both a pairing link and a terminal QR code so you can connect from a phone, tablet, or secondary laptop.",
        ],
        code: {
          lang: "sh",
          snippet: "npx browcode .\n# Or target a specific folder and custom session TTL:\nnpx browcode ./my-app --session-ttl 24",
        },
      },
    ],
    faq: [
      {
        q: "Does Browcode upload my repository to a cloud server?",
        a: "No. Your files stay on the machine running the Browcode daemon. The browser fetches files on demand over an end-to-end encrypted channel and writes saves back to your local disk.",
      },
      {
        q: "Can I use Browcode from a phone or tablet?",
        a: "Yes. Scan the terminal QR code to open the responsive web IDE in your mobile browser with no native app installation required.",
      },
    ],
  },
  {
    slug: "end-to-end-encryption-x25519-aes-gcm",
    title: "How Browcode Encrypts Your Workspace End-to-End With X25519, HKDF, and AES-256-GCM",
    description:
      "A deep dive into packages/crypto: URL-fragment pairing secrets, ephemeral X25519 key exchange, directional HKDF key derivation, and anti-replay AES-256-GCM framing.",
    tldr: "Browcode keeps pairing secrets in the URL fragment (#roomId.secret) so the relay never sees them. Browser and daemon run an ephemeral X25519 ECDH exchange, derive separate directional AES-256-GCM keys via HKDF-SHA256, authenticate via HMAC, and enforce a 64-packet sliding anti-replay window.",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    readingTime: "6 min read",
    category: "Security",
    keywords: [
      "X25519",
      "HKDF",
      "AES-256-GCM",
      "end-to-end encryption",
      "URL fragment secret",
      "SessionCipher",
    ],
    sections: [
      {
        heading: "Zero-knowledge secret delivery via URL fragments",
        paragraphs: [
          "When the daemon starts, generateRoomId() creates a 128-bit URL-safe room identifier and generatePairingSecret() creates a 256-bit random pairing secret. The CLI formats them as /connect#<roomId>.<secret>.",
          "Because browsers never transmit URL fragments (anything after #) in HTTP requests or WebSocket handshakes, the relay server only ever learns the roomId. Possession of the secret stays strictly between your terminal and your browser.",
        ],
      },
      {
        heading: "X25519 key exchange and directional HKDF keys",
        paragraphs: [
          "Built on @noble/curves and @noble/hashes in packages/crypto/src/handshake.ts, both peers generate ephemeral X25519 key pairs via generateX25519KeyPair(). During connection setup, deriveSessionKeys() combines the X25519 shared secret with the pairing secret using HKDF-SHA256.",
          "Rather than sharing a single symmetric key in both directions, HKDF expands three distinct 32-byte keys with domain-separated info strings:",
        ],
        bullets: [
          "browcode-v1-auth: An HMAC authentication key used to prove both sides know the pairing secret without exposing it.",
          "browcode-v1-d2b: The AES-256-GCM key for daemon-to-browser traffic (direction byte 1).",
          "browcode-v1-b2d: The AES-256-GCM key for browser-to-daemon traffic (direction byte 2).",
        ],
      },
      {
        heading: "Stateful AEAD framing and anti-replay protection",
        paragraphs: [
          "Every RPC request, file chunk, terminal byte stream, and agent delta is encrypted by SessionCipher in packages/crypto/src/cipher.ts. Each packet is prefixed with a 9-byte header: 1 byte for direction and 8 bytes for a monotonic uint64 sequence number.",
          "The sequence number and direction byte form the 96-bit AES-GCM nonce and are authenticated as Additional Authenticated Data (AAD). On decryption, SessionCipher checks a 64-packet sliding replay bitmap so replayed or out-of-order stale frames are rejected immediately.",
        ],
        code: {
          lang: "text",
          snippet: "Packet layout: [ dir (1B) | seq (8B uint64) | AES-256-GCM ciphertext + 16B auth tag ]",
        },
      },
    ],
    faq: [
      {
        q: "What can the Browcode relay server see?",
        a: "The relay sees room IDs, WebSocket connection metadata, frame sizes, and timing. It cannot read file contents, terminal output, Git diffs, or AI agent prompts because all payloads are encrypted end-to-end.",
      },
      {
        q: "What happens if someone intercepts my pairing URL?",
        a: "Anyone with the full pairing URL (including the # fragment) can pair with your daemon and access the workspace with your user permissions. Treat pairing links and QR codes as private credentials.",
      },
    ],
  },
  {
    slug: "webrtc-data-channels-and-relay-fallback",
    title: "Direct WebRTC Data Channels With Automatic Encrypted Relay Fallback",
    description:
      "How Browcode negotiates peer-to-peer WebRTC data channels via apps/relay and seamlessly falls back to AES-256-GCM WebSocket frames when NAT blocks direct connections.",
    tldr: "Browcode uses an in-memory WebSocket relay (apps/relay) to exchange SDP offers and ICE candidates, prefers direct WebRTC data channels for low latency, and automatically falls back to sending AES-256-GCM encrypted frames through the relay if P2P fails.",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    readingTime: "5 min read",
    category: "Networking",
    keywords: [
      "WebRTC data channel",
      "WebSocket relay",
      "ICE servers",
      "STUN",
      "reconnect token",
      "transport-client",
    ],
    sections: [
      {
        heading: "Ephemeral room signaling in apps/relay",
        paragraphs: [
          "The relay server (apps/relay/src/rooms.ts) maintains an in-memory RoomRegistry mapping each roomId to a daemon WebSocket and connected browser peers. Idle rooms expire automatically based on ROOM_TTL_MS (24 hours by default).",
          "When a browser joins a room, the relay forwards signaling messages—such as SDP offers, answers, and ICE candidates—between the browser and daemon using Cloudflare and Google STUN servers (configurable via ICE_SERVERS).",
        ],
      },
      {
        heading: "Peer-to-peer first, encrypted relay fallback",
        paragraphs: [
          "Once the X25519 + HMAC handshake completes, packages/transport-client and apps/daemon/src/transport-host.ts attempt to establish a direct WebRTC data channel. On home networks or standard NATs, traffic flows peer-to-peer with minimal latency and zero relay bandwidth.",
          "On strict corporate firewalls or symmetric NATs where direct UDP traversal fails, Browcode transparently routes the exact same SessionCipher AES-256-GCM frames over the relay WebSocket—preserving end-to-end encryption without interrupting your session.",
        ],
      },
      {
        heading: "Large payload chunking and 12-hour reconnect tokens",
        paragraphs: [
          "Because WebRTC data channels and WebSocket frames have practical message size limits (1 MiB max on the relay by default), packages/protocol/src/chunking.ts splits large payloads such as big source files or search results into ordered chunks and reassembles them on the receiving peer.",
          "After your first pairing, the browser receives a scoped reconnect token valid for 12 hours by default (--session-ttl). Reloading the tab or switching networks reconnects automatically without re-scanning the QR code.",
        ],
      },
    ],
    faq: [
      {
        q: "Do I need to open firewall ports or configure port forwarding?",
        a: "No. Both the daemon and browser make outbound connections to the relay and STUN servers. When direct WebRTC is blocked by a strict firewall, traffic falls back to the encrypted WebSocket relay.",
      },
      {
        q: "How long does a paired browser session stay valid?",
        a: "Reconnect tokens last 12 hours by default and can be adjusted using the --session-ttl <hours> flag when starting the daemon.",
      },
    ],
  },
  {
    slug: "ai-coding-agents-in-the-browser",
    title: "Running OpenCode, Claude, Codex, Gemini, and Kiro From Any Browser",
    description:
      "How Browcode integrates @opencode-ai/sdk in the daemon, streams reasoning and tool approvals to the browser sidebar, and keeps your API keys on your local disk.",
    tldr: "Browcode embeds an OpenCode 1.x agent bridge inside the local daemon, streaming messages, reasoning traces, tool approval prompts, todo lists, and checkpoints to the browser sidebar while storing all agent API keys strictly on the daemon machine.",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    readingTime: "6 min read",
    category: "AI Agents",
    keywords: [
      "OpenCode",
      "AI coding agent",
      "Claude",
      "Codex",
      "Gemini",
      "Kiro",
      "opencode-ai sdk",
    ],
    sections: [
      {
        heading: "How the daemon manages OpenCode",
        paragraphs: [
          "Instead of running AI agents in the cloud where they lack access to your local build tools and uncommitted files, Browcode runs the agent server right alongside your workspace.",
          "On first use in the agent sidebar, the daemon resolves the OpenCode binary in a predictable order: BROWCODE_OPENCODE_BIN, the bundled opencode-ai@1.19.6 package, or opencode on your PATH. If you already run opencode serve, pass --opencode-url <url> and Browcode connects to your existing instance.",
        ],
      },
      {
        heading: "Streaming reasoning, tool approvals, and checkpoints",
        paragraphs: [
          "The browser sidebar (AgentChatPanel.tsx and AgentWorkspace.tsx) communicates with the daemon over typed agent.* RPC methods and events defined in packages/protocol/src/agent.ts:",
        ],
        bullets: [
          "Model & agent mode selection across supported providers including OpenCode, Claude, Codex, Gemini, and Kiro.",
          "Real-time streamed message deltas, collapsible reasoning traces, and context window usage.",
          "Interactive tool approval prompts and permission requests before commands or edits execute.",
          "Workspace file mentions: type @ in the composer to attach files from your local folder.",
          "Session checkpoints and revert support to roll a conversation back to an earlier message.",
        ],
      },
      {
        heading: "Where agent credentials live",
        paragraphs: [
          "When you sign in or save an API key in the Manage Agents dialog, the browser sends it over the encrypted channel to the daemon, which persists it to disk on your local machine. Neither the browser localStorage nor the relay server ever stores your provider API keys.",
        ],
      },
    ],
    faq: [
      {
        q: "Which OpenCode version does Browcode support?",
        a: "Browcode targets the OpenCode 1.x server API via @opencode-ai/sdk and bundles opencode-ai@1.19.6 with the daemon.",
      },
      {
        q: "Are my LLM API keys stored in the browser or on the relay?",
        a: "No. API keys are saved to disk on the machine running the Browcode daemon. The browser and relay never store them.",
      },
    ],
  },
  {
    slug: "monaco-editor-and-local-filesystem-rpc",
    title: "Real-Time File Editing in the Browser With Monaco Editor and Sandboxed FS RPC",
    description:
      "Inside apps/daemon/src/fs-service.ts and apps/web: how Browcode powers a full Monaco code editor, file explorer, grep, and live file watching with strict path confinement.",
    tldr: "Browcode pairs Monaco Editor and Shiki in the browser with a sandboxed fs.* JSON-RPC service in the daemon that enforces workspace root boundaries, watches for external file changes, and supports fast file search and grep.",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    readingTime: "5 min read",
    category: "Editor & Files",
    keywords: [
      "Monaco Editor",
      "JSON-RPC filesystem",
      "path traversal protection",
      "file watcher",
      "browser code editor",
    ],
    sections: [
      {
        heading: "Typed filesystem RPC over an encrypted pipe",
        paragraphs: [
          "Every file tree expansion, file open, save, rename, delete, quick-open search, and text grep maps to a Zod-validated method in packages/protocol/src/fs.ts: fs.listDir, fs.readFile, fs.writeFile, fs.stat, fs.create, fs.rename, fs.delete, fs.searchFiles, and fs.grep.",
          "When you save a file in Monaco Editor (apps/web/src/components/EditorArea.tsx), the edit is written straight to your local disk—no sync daemon or commit step required.",
        ],
      },
      {
        heading: "Strict workspace root confinement",
        paragraphs: [
          "Security starts at the filesystem layer. apps/daemon/src/fs-service.ts resolves and canonicalizes every incoming path against the active workspace directory, rejecting any path traversal attempt outside the allowed root.",
          "By default, switching folders from the browser is disabled. If you want to switch projects remotely, you can opt in with --allow-workspace-switch and optionally lock allowed directories using --roots <paths>.",
        ],
      },
      {
        heading: "Live file watching and quick navigation",
        paragraphs: [
          "The daemon emits fs.watch events whenever files change on disk—whether from your AI coding agent, a build script, or a git checkout—so the file explorer and open editor tabs stay synchronized. Ctrl/Cmd+P opens QuickOpenModal backed by fs.searchFiles for instant fuzzy navigation.",
        ],
      },
    ],
    faq: [
      {
        q: "Can the browser access files outside the folder I started Browcode in?",
        a: "No. fs-service.ts rejects any file operation outside the active workspace folder. Workspace switching is off unless you pass --allow-workspace-switch, and --roots restricts which folders can be opened.",
      },
      {
        q: "Does Browcode support syntax highlighting and language features?",
        a: "Yes. Browcode uses Monaco Editor for editing and Shiki for code block highlighting across TypeScript, JavaScript, Python, Rust, Go, Markdown, and more.",
      },
    ],
  },
  {
    slug: "integrated-terminal-and-git-source-control",
    title: "Integrated PTY Terminal and Git Source Control Over Encrypted RPC",
    description:
      "How Browcode streams a real local shell via node-pty and xterm.js and exposes Git status, diffs, branching, and commits from any browser.",
    tldr: "Browcode spawns real local pseudo-terminals using node-pty in the daemon and streams them to xterm.js in the browser, alongside a Git panel backed by local git commands for reviewing diffs, staging files, and committing.",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    readingTime: "4 min read",
    category: "Terminal & Git",
    keywords: [
      "xterm.js",
      "node-pty",
      "remote terminal",
      "git diff browser",
      "source control",
    ],
    sections: [
      {
        heading: "Your real local shell in xterm.js",
        paragraphs: [
          "apps/daemon/src/pty-manager.ts spawns a native pseudo-terminal via node-pty using your machine's shell, PATH, toolchains, and environment variables. In the browser, TerminalPanel.tsx renders @xterm/xterm with @xterm/addon-fit so resizing the browser pane automatically updates PTY columns and rows.",
          "Because commands execute locally on your machine, running pnpm test, docker compose, or database migrations behaves identically to sitting at your desk.",
        ],
      },
      {
        heading: "Git source control without leaving the browser",
        paragraphs: [
          "apps/daemon/src/git-service.ts wraps your local git binary and exposes git.* RPC methods for repository status, file diffs, staging, unstaging, discarding changes, branch listing, and committing.",
          "The Git panel in the web IDE shows live changed-file counts, side-by-side or inline diff previews, and commit authoring—using your existing local git config and SSH/GPG setup.",
        ],
      },
    ],
    faq: [
      {
        q: "Does the integrated terminal have access to my local tools and environment variables?",
        a: "Yes. The daemon spawns a real PTY shell on your machine, so it inherits your local PATH, installed runtimes, and environment.",
      },
      {
        q: "Do I need git installed for Browcode to work?",
        a: "Git is optional for file editing and terminal use, and required only if you want to use the built-in Git source control panel.",
      },
    ],
  },
  {
    slug: "protocol-design-and-monorepo-architecture",
    title: "Inside Browcode’s TypeScript Monorepo: Zod RPC Schemas, Turborepo, and Split Deployments",
    description:
      "How Browcode structures its pnpm + Turborepo monorepo, shares Zod schemas across daemon, relay, and browser, and separates the landing site from the web IDE.",
    tldr: "Browcode is organized as a pnpm and Turborepo TypeScript monorepo with shared packages for Zod RPC schemas (@nightshift/protocol), cryptography (@nightshift/crypto), and WebRTC/WebSocket transport (@nightshift/transport-client), plus split Vite builds for browcode.sukhjitsingh.tech and app.browcode.sukhjitsingh.tech.",
    publishedAt: "2026-12-14",
    updatedAt: "2026-12-14",
    readingTime: "5 min read",
    category: "Architecture",
    keywords: [
      "TypeScript monorepo",
      "Zod RPC",
      "Turborepo",
      "pnpm workspace",
      "Vite split build",
    ],
    sections: [
      {
        heading: "Shared contracts across three runtimes",
        paragraphs: [
          "Browcode runs TypeScript across three distinct environments: a Node.js CLI daemon, a Node.js WebSocket relay, and a React 19 browser SPA. Every wire message is defined once in packages/protocol using Zod schemas.",
          "Sharing schemas for fs.*, git.*, pty.*, agent.*, session.*, and WebRTC signaling guarantees that daemon and browser never drift out of sync at compile time or runtime.",
        ],
      },
      {
        heading: "Split landing and workspace builds",
        paragraphs: [
          "In apps/web, vite.config.ts supports three build modes: landing (targeting browcode.sukhjitsingh.tech), app (targeting app.browcode.sukhjitsingh.tech), and all.",
          "Splitting the marketing/documentation site from the interactive IDE keeps the landing page fast and indexable with static pre-rendered SEO/AEO metadata, while keeping the workspace app focused and non-indexed.",
        ],
      },
    ],
    faq: [
      {
        q: "Is Browcode open source?",
        a: "Yes. The full monorepo—including the CLI daemon, relay server, web IDE, protocol schemas, and cryptography library—is available on GitHub at github.com/the-sukhsingh/browcode.",
      },
    ],
  },
];

export function getBlogPostBySlug(slug: string): BlogPost | undefined {
  return BLOG_POSTS.find((post) => post.slug === slug);
}
