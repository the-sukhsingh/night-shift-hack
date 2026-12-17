import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/** 8x8 ordered Bayer threshold matrix (values 0..63). */
const BAYER_8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
] as const;

const CELL_PX = 3;

/**
 * Autonomous 8x8 Bayer-dithered light/shadow field for the `#start` colour block.
 * Drifts smoothly while visible on screen, pauses offscreen/hidden, and holds a
 * static frame under `prefers-reduced-motion: reduce`.
 */
export function DitherField({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 1;
    let h = 1;
    let img: ImageData | null = null;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const rect = host.getBoundingClientRect();
      w = Math.max(1, Math.ceil(rect.width / CELL_PX));
      h = Math.max(1, Math.ceil(rect.height / CELL_PX));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      img = ctx.createImageData(w, h);
    };

    const render = (t: number) => {
      if (!img) return;
      const data = img.data;
      data.fill(0);

      // Two slow drifting highlight lobes + one deep shadow lobe
      const h1x = 0.86 + 0.14 * Math.sin(t * 0.28);
      const h1y = 0.22 + 0.18 * Math.cos(t * 0.23);
      const h2x = 0.56 + 0.18 * Math.cos(t * 0.19 + 1.4);
      const h2y = 0.78 + 0.16 * Math.sin(t * 0.24 + 0.8);
      const sx = 0.78 + 0.16 * Math.sin(t * 0.17 + 2.6);
      const sy = 0.92 + 0.12 * Math.cos(t * 0.21 + 1.1);

      for (let y = 0; y < h; y++) {
        const ny = y / h;
        const row = BAYER_8[y & 7]!;
        for (let x = 0; x < w; x++) {
          const nx = x / w;
          const threshold = (row[x & 7]! + 0.5) / 64;

          // Keep the left edge calm behind the display headline
          const leftFade = Math.min(1, Math.max(0.18, (nx - 0.06) / 0.55));

          const d1 = Math.hypot((nx - h1x) * 0.85, (ny - h1y) * 1.15);
          const d2 = Math.hypot((nx - h2x) * 0.95, (ny - h2y) * 1.1);
          const l1 = Math.max(0, 1 - d1 / 0.78) ** 1.6 * 0.68;
          const l2 = Math.max(0, 1 - d2 / 0.68) ** 1.75 * 0.44;
          const highlight = Math.min(0.82, l1 + l2) * leftFade;

          const ds = Math.hypot((nx - sx) * 0.75, (ny - sy) * 1.25);
          const shadow = Math.max(0, 1 - ds / 0.72) ** 1.8 * 0.42 * leftFade;

          const idx = (y * w + x) * 4;
          if (highlight > threshold) {
            data[idx] = 255;
            data[idx + 1] = 255;
            data[idx + 2] = 255;
            data[idx + 3] = 46;
          } else if (shadow > threshold) {
            data[idx] = 0;
            data[idx + 1] = 10;
            data[idx + 2] = 40;
            data[idx + 3] = 44;
          }
        }
      }

      ctx.putImageData(img, 0, 0);
    };

    resize();
    render(0);

    const ro = new ResizeObserver(() => {
      resize();
      if (reduce) render(0);
    });
    ro.observe(host);

    if (reduce) {
      return () => ro.disconnect();
    }

    let raf = 0;
    let onScreen = true;
    let visible = document.visibilityState === "visible";
    let lastDraw = 0;
    const start = performance.now();

    const loop = (now: number) => {
      raf = 0;
      if (!onScreen || !visible) return;
      // ~24fps is plenty for slow dithered drift and keeps GPU/CPU quiet
      if (now - lastDraw >= 40) {
        lastDraw = now;
        render((now - start) / 1000);
      }
      raf = requestAnimationFrame(loop);
    };

    const kick = () => {
      if (!raf && onScreen && visible) raf = requestAnimationFrame(loop);
    };

    const io = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? false;
      kick();
    });
    io.observe(host);

    const onVisibility = () => {
      visible = document.visibilityState === "visible";
      kick();
    };
    document.addEventListener("visibilitychange", onVisibility);

    kick();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ imageRendering: "pixelated" }}
      className={cn("pointer-events-none absolute inset-0 size-full", className)}
    />
  );
}
