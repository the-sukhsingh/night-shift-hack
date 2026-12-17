import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * The "how it works" diagram. One drawing with four states; each group lists the steps it belongs
 * to in `data-on`, and CSS in `index.css` (`.plot`) dims everything else. Solid lines are things
 * that exist, dotted lines are construction, dashes are the fallback path.
 */
export function ChannelDiagram({ step, className }: { step: number; className?: string }) {
  const hatch = `hatch-${useId().replace(/:/g, "")}`;
  const direct = "M200 196 C 250 120, 310 120, 360 196";
  return (
    <svg
      viewBox="0 12 560 410"
      role="img"
      aria-label={LABELS[step] ?? LABELS[0]}
      data-step={step}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.25}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("plot h-auto w-full text-foreground", className)}
    >
      <defs>
        <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" strokeWidth="1" />
        </pattern>
      </defs>

      <line x1="8" y1="236" x2="552" y2="236" className="center" />

      {/* Daemon */}
      <g data-on="0 1 2 3">
        <text x="30" y="132" className="mute">your machine or VM</text>
        <rect x="30" y="146" width="170" height="180" rx="10" className="fill-bg" />
        <path d="M48 166h18l5 6h26v26H48z" />
        <text x="48" y="226" className="strong">daemon</text>
        <text x="48" y="246" className="mute">./project</text>
      </g>
      <g data-on="0">
        <line x1="48" y1="268" x2="182" y2="268" className="guide" />
        <text x="48" y="290">link  /connect#…</text>
        <text x="48" y="308">code  7K2-QX9-41F</text>
      </g>

      {/* Browser */}
      <g data-on="1 2 3">
        <text x="360" y="132" className="mute">any browser</text>
        <rect x="360" y="146" width="170" height="180" rx="10" className="fill-bg" />
        <line x1="360" y1="170" x2="530" y2="170" />
        <circle cx="374" cy="158" r="2.5" />
        <circle cx="384" cy="158" r="2.5" />
        <circle cx="394" cy="158" r="2.5" />
        <text x="378" y="226" className="strong">web IDE</text>
        <path d="M378 250h96M378 266h70M378 282h112M378 298h54" className="mute" />
      </g>

      {/* Relay */}
      <g data-on="0 3">
        <rect x="230" y="352" width="100" height="40" rx="6" className="fill-bg" />
        <rect x="230" y="352" width="100" height="40" rx="6" fill={`url(#${hatch})`} stroke="none" className="hatch" />
        <text x="280" y="376" textAnchor="middle" className="knock">relay</text>
      </g>

      {/* 0: the daemon registers a room */}
      <g data-on="0">
        <path d="M200 300 C 230 300, 250 320, 262 350" className="fallback" />
        <text x="290" y="318" className="mute">registers a room</text>
      </g>

      {/* 1: the link travels to the browser; the fragment stays local */}
      <g data-on="1">
        <rect x="150" y="50" width="260" height="32" rx="16" className="fill-bg" />
        <rect x="318" y="57" width="74" height="18" rx="4" fill={`url(#${hatch})`} stroke="none" className="accent-hatch" />
        <text x="168" y="70" className="url">
          <tspan>/connect</tspan>
          <tspan className="accent-text">#7fK2q9vA</tspan>
        </text>
        <path d="M115 146 C 115 100, 140 74, 150 70" className="guide" />
        <path d="M410 66 C 440 70, 445 110, 445 146" className="accent" />
        <path d="M440 138l5 8 5-8" className="accent" />
        <text x="280" y="30" textAnchor="middle" className="accent-text">the part after # never leaves the browser</text>
      </g>

      {/* 2: public keys cross; each side derives the same keys */}
      <g data-on="2">
        <path d="M200 206H358" />
        <path d="M351 201l7 5-7 5" />
        <path d="M360 262H202" />
        <path d="M209 257l-7 5 7 5" />
        <text x="280" y="196" textAnchor="middle" className="mute">X25519 public key</text>
        <text x="280" y="282" textAnchor="middle" className="mute">X25519 public key</text>
        <path d="M115 326 L115 368 L235 368" className="guide" data-on="2" />
        <path d="M445 326 L445 368 L325 368" className="guide" data-on="2" />
        <path d="M280 356l12 12-12 12-12-12z" className="accent fill-bg" />
        <text x="280" y="406" textAnchor="middle" className="accent-text">HMAC proves the secret · HKDF → two AES keys</text>
      </g>

      {/* 3: direct channel first, relay as fallback */}
      <g data-on="3">
        <path d={direct} className="accent flow" />
        <text x="280" y="106" textAnchor="middle" className="accent-text knock">WebRTC, tried first</text>
        <circle r="3.5" className="packet" style={{ "--p": `path('${direct}')` } as React.CSSProperties} />
        <circle
          r="3.5"
          className="packet"
          style={{ "--p": `path('${direct}')`, animationDelay: "1.6s" } as React.CSSProperties}
        />
        <path d="M200 300 C 230 300, 250 330, 230 372 M330 372 C 310 330, 330 300, 360 300" className="fallback" />
        <text x="280" y="412" textAnchor="middle" className="mute">WebSocket through the relay if not</text>
      </g>
    </svg>
  );
}

const LABELS = [
  "The daemon starts in your folder, registers a room on the relay and prints a link and a code",
  "The link opens in a browser; the secret after the # is never sent to a server",
  "Browser and daemon swap X25519 public keys, prove the pairing secret and derive two AES keys",
  "Encrypted frames travel over a direct WebRTC channel, or through the relay when that fails",
];
