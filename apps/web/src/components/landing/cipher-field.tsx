import { useEffect, useMemo, useRef, useState } from "react";
import {
  CanvasTexture,
  Color,
  SRGBColorSpace,
  DataTexture,
  LinearFilter,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderer,
} from "three";
import { cn } from "@/lib/utils";

/**
 * The hero's one WebGL job: show what the relay sees. Every cell is a base64 glyph that rerolls now
 * and then. Inside the lens (the pointer, or a slow drift on touch screens) the same cells show the
 * plaintext, which is real Browcode source. Reduced motion, a missing WebGL context, or a lost
 * context all swap the canvas for a static poster built from the same characters.
 */

const CELL_W = 8.4;
const CELL_H = 19;
const ATLAS_COLS = 16;
const ATLAS_ROWS = 6;
const GLYPH_W = 24;
const GLYPH_H = 40;
const MAX_DPR = 1.5;

const VERT = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uAtlas;
uniform sampler2D uPlain;
uniform vec2 uGrid;
uniform vec2 uCell;
uniform vec2 uRes;
uniform vec2 uLens;
uniform float uLensR;
uniform float uTime;
uniform float uReveal;
uniform vec3 uInk;
uniform vec3 uPlainInk;
uniform float uInkAlpha;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float b64(float i) {
  if (i < 26.0) return 65.0 + i;
  if (i < 52.0) return 97.0 + i - 26.0;
  if (i < 62.0) return 48.0 + i - 52.0;
  return i < 63.0 ? 43.0 : 47.0;
}

float glyph(float code, vec2 local) {
  float idx = code - 32.0;
  vec2 tile = vec2(mod(idx, ${ATLAS_COLS}.0), floor(idx / ${ATLAS_COLS}.0));
  vec2 uv = (tile + local) / vec2(${ATLAS_COLS}.0, ${ATLAS_ROWS}.0);
  return texture2D(uAtlas, uv).r;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 cell = floor(px / uCell);
  vec2 local = fract(px / uCell);
  float seed = hash(cell);

  // Cells arrive in a sweep from the right during the intro.
  float arrive = smoothstep(0.0, 0.25, uReveal * 1.25 - (1.0 - (cell.x / uGrid.x)) * 0.6 - seed * 0.25);

  float d = distance((cell + 0.5) * uCell, uLens) / uLensR;
  float inside = 1.0 - smoothstep(0.42, 1.12, d);

  // Per-pixel falloff so the lens edge fades smoothly instead of ending at an outline.
  float pd = distance(px, uLens) / uLensR;
  float soft = 1.0 - smoothstep(0.5, 1.08, pd);

  // Ciphertext: each cell rerolls at its own pace; the edge of the lens rerolls fast.
  float rate = mix(0.35 + seed * 0.6, 14.0, smoothstep(0.55, 0.85, d) * (1.0 - smoothstep(0.85, 1.2, d)));
  float tick = floor(uTime * rate + seed * 17.0);
  float cipher = b64(floor(hash(cell + tick * 0.173) * 64.0));
  float present = step(seed, 0.5);
  float cipherInk = glyph(cipher, local) * present * uInkAlpha;

  vec2 puv = (cell + 0.5) / uGrid;
  float plain = floor(texture2D(uPlain, puv).r * 255.0 + 0.5) + 32.0;
  float plainInk = plain > 32.5 ? glyph(plain, local) : 0.0;

  float ink = mix(cipherInk, plainInk, inside) * arrive;
  vec3 col = mix(uInk, uPlainInk, max(inside, soft));
  gl_FragColor = vec4(col, max(ink, soft * 0.09 * arrive));
}
`;

function buildAtlas(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = ATLAS_COLS * GLYPH_W;
  c.height = ATLAS_ROWS * GLYPH_H;
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#fff";
  ctx.font = `500 ${Math.round(GLYPH_H * 0.72)}px "Geist Mono", "JetBrains Mono", ui-monospace, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 95; i++) {
    const x = (i % ATLAS_COLS) * GLYPH_W + GLYPH_W / 2;
    const y = Math.floor(i / ATLAS_COLS) * GLYPH_H + GLYPH_H / 2;
    ctx.fillText(String.fromCharCode(32 + i), x, y);
  }
  return c;
}

/**
 * Lays the source out as blocks tiled across and down the field, each block a few rows lower than
 * the one before, so the lens finds code wherever it goes.
 */
function buildPlain(cols: number, rows: number, lines: string[]): Uint8Array {
  const data = new Uint8Array(cols * rows);
  const blockW = Math.max(...lines.map((l) => l.length)) + 4;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const block = Math.floor(c / blockW);
      const line = lines[(r + block * 7) % lines.length] ?? "";
      const ch = line.charCodeAt((c % blockW) - 2);
      data[r * cols + c] = ch >= 32 && ch <= 126 ? ch - 32 : 0;
    }
  }
  return data;
}

/** Resolves a CSS colour variable (oklch included) to linear-free sRGB 0..1 through a 1px canvas. */
function readColor(el: HTMLElement, name: string): [number, number, number] {
  const value = getComputedStyle(el).getPropertyValue(name).trim() || "#000";
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [0, 0, 0];
  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const d = ctx.getImageData(0, 0, 1, 1).data;
  return [(d[0] ?? 0) / 255, (d[1] ?? 0) / 255, (d[2] ?? 0) / 255];
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function CipherField({ source, className }: { source: string; className?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const lensRingRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(prefersReducedMotion);
  const lines = useMemo(() => source.replace(/\t/g, "  ").split("\n"), [source]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || failed) return;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ alpha: true, antialias: false, powerPreference: "low-power" });
    } catch {
      setFailed(true);
      return;
    }
    const canvas = renderer.domElement;
    canvas.className = "absolute inset-0 size-full";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);

    const atlas = new CanvasTexture(buildAtlas());
    atlas.flipY = false;
    atlas.minFilter = LinearFilter;
    atlas.magFilter = LinearFilter;
    atlas.generateMipmaps = false;

    let plain = new DataTexture(new Uint8Array(1), 1, 1, RedFormat, UnsignedByteType);
    const uniforms = {
      uAtlas: { value: atlas },
      uPlain: { value: plain },
      uGrid: { value: new Vector2(1, 1) },
      uCell: { value: new Vector2(CELL_W, CELL_H) },
      uRes: { value: new Vector2(1, 1) },
      uLens: { value: new Vector2(-9999, -9999) },
      uLensR: { value: 180 },
      uTime: { value: 0 },
      uReveal: { value: 0 },
      uInk: { value: new Color(0, 0, 0) },
      uPlainInk: { value: new Color(0, 0, 1) },
      uInkAlpha: { value: 0.2 },
    };
    // Colours follow the theme: foreground for ciphertext, primary for plaintext.
    const applyTheme = () => {
      const fg = readColor(host, "--foreground");
      const primary = readColor(host, "--primary");
      uniforms.uInk.value.setRGB(fg[0], fg[1], fg[2], SRGBColorSpace);
      uniforms.uPlainInk.value.setRGB(primary[0], primary[1], primary[2], SRGBColorSpace);
      uniforms.uInkAlpha.value = document.documentElement.classList.contains("dark") ? 0.19 : 0.16;
    };
    applyTheme();
    const themeObserver = new MutationObserver(applyTheme);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    const material = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true });
    const geometry = new PlaneGeometry(2, 2);
    const scene = new Scene();
    scene.add(new Mesh(geometry, material));
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

    let width = 0;
    let height = 0;
    let dpr = 1;
    const resize = () => {
      const rect = host.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
      const cols = Math.ceil(width / CELL_W);
      const rows = Math.ceil(height / CELL_H);
      plain.dispose();
      plain = new DataTexture(buildPlain(cols, rows, lines), cols, rows, RedFormat, UnsignedByteType);
      plain.minFilter = NearestFilter;
      plain.magFilter = NearestFilter;
      plain.flipY = false;
      plain.needsUpdate = true;
      uniforms.uPlain.value = plain;
      uniforms.uGrid.value.set(cols, rows);
      uniforms.uCell.value.set(CELL_W * dpr, CELL_H * dpr);
      uniforms.uRes.value.set(width * dpr, height * dpr);
      uniforms.uLensR.value = Math.min(220, Math.max(120, width * 0.14)) * dpr;
      if (lensRingRef.current) {
        const diameter = (uniforms.uLensR.value / dpr) * 2;
        lensRingRef.current.style.width = `${diameter}px`;
        lensRingRef.current.style.height = `${diameter}px`;
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    // Lens: follows a fine pointer, drifts on its own otherwise. Positions are CSS px.
    const target = { x: width * 0.7, y: height * 0.5 };
    const lens = { x: target.x, y: target.y };
    let pointerActive = false;
    let idleSince = 0;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.type === "pointermove") return;
      const rect = host.getBoundingClientRect();
      target.x = e.clientX - rect.left;
      target.y = e.clientY - rect.top;
      pointerActive = true;
      idleSince = performance.now();
    };
    const onLeave = () => {
      pointerActive = false;
    };
    const section = host.parentElement ?? host;
    section.addEventListener("pointermove", onMove);
    section.addEventListener("pointerdown", onMove);
    section.addEventListener("pointerleave", onLeave);
    window.addEventListener("blur", onLeave);

    let visible = true;
    let onScreen = true;
    let raf = 0;
    const start = performance.now();
    const introMs = 1400;

    const frame = (now: number) => {
      raf = 0;
      const t = (now - start) / 1000;
      const rCss = uniforms.uLensR.value / dpr;
      if (!pointerActive || now - idleSince > 4000) {
        // Keep the drifting lens (and its tag) inside the field.
        // Margin covers the ring plus the tag that rides its perimeter.
        const marginX = Math.min(rCss * 1.06, width * 0.38);
        const marginY = Math.min(rCss * 1.06, height * 0.4);
        target.x = Math.min(Math.max(width * (0.68 + 0.2 * Math.sin(t * 0.17)), marginX), width - marginX);
        target.y = Math.min(Math.max(height * (0.44 + 0.24 * Math.sin(t * 0.29 + 1.2)), marginY), height - marginY);
      }
      lens.x += (target.x - lens.x) * 0.12;
      lens.y += (target.y - lens.y) * 0.12;
      uniforms.uLens.value.set(lens.x * dpr, lens.y * dpr);
      uniforms.uTime.value = t;
      uniforms.uReveal.value = Math.min(1, (now - start) / introMs);
      renderer.render(scene, camera);
      if (lensRingRef.current) {
        lensRingRef.current.style.transform = `translate3d(${lens.x - rCss}px, ${lens.y - rCss}px, 0)`;
      }
      schedule();
    };
    const schedule = () => {
      if (!raf && visible && onScreen) raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? false;
      schedule();
    });
    io.observe(host);
    const onVisibility = () => {
      visible = document.visibilityState === "visible";
      schedule();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const onLost = (e: Event) => {
      e.preventDefault();
      setFailed(true);
    };
    canvas.addEventListener("webglcontextlost", onLost);

    // The atlas uses the mono face; redraw it once the font is in.
    void document.fonts?.load(`500 24px "Geist Mono"`).then(() => {
      atlas.image = buildAtlas();
      atlas.needsUpdate = true;
    });
    schedule();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      themeObserver.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      section.removeEventListener("pointermove", onMove);
      section.removeEventListener("pointerdown", onMove);
      section.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      canvas.removeEventListener("webglcontextlost", onLost);
      geometry.dispose();
      material.dispose();
      atlas.dispose();
      plain.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, [failed, lines]);

  return (
    <div ref={hostRef} className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)} aria-hidden="true">
      {failed ? <CipherPoster lines={lines} /> : null}
      {!failed && (
        <div
          ref={lensRingRef}
          className="pointer-events-none absolute top-0 left-0 will-change-transform"
          style={{ transform: "translate3d(-9999px, -9999px, 0)" }}
        >
          <span aria-hidden="true" className="absolute -inset-[10%] rounded-full bg-primary/10 blur-xl" />
          <span className="absolute top-[14.64%] left-[85.36%] hidden -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary px-2 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap text-primary-foreground pointer-fine:block">
            your key
          </span>
        </div>
      )}
    </div>
  );
}

/** The still frame: deterministic ciphertext with one plaintext window, the same story at rest. */
function CipherPoster({ lines }: { lines: string[] }) {
  const rows = useMemo(() => {
    const set = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let s = 7;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    return Array.from({ length: 60 }, () =>
      Array.from({ length: 220 }, () => (rand() < 0.62 ? set[Math.floor(rand() * 64)] : " ")).join(""),
    );
  }, []);
  return (
    <>
      <pre className="absolute inset-0 m-0 overflow-hidden font-mono text-[13px] leading-[19px] text-foreground/15 select-none">
        {rows.join("\n")}
      </pre>
      <pre className="absolute top-[8%] right-[4%] m-0 max-w-[62%] overflow-hidden rounded-xl border border-transparent bg-background px-3 py-2.5 font-mono text-[10px] leading-[15px] text-primary shadow-[var(--shadow-border)] sm:max-w-[44%] md:top-[10%] md:right-[2%] md:max-w-[30%] md:px-4 md:py-3 md:text-[12px] md:leading-[18px] xl:max-w-[22%]">
        {lines.slice(0, 14).join("\n")}
      </pre>
    </>
  );
}
