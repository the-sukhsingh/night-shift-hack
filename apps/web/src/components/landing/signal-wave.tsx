import { useEffect, useRef } from "react";
import { useTheme } from "@/lib/theme";
import { useReducedMotion } from "./stageshow/kit/reduced-motion";

const vertex = `
  attribute vec2 position;
  varying vec2 uv;
  void main(){
    uv = position * vec2(.5, -.5) + .5;
    gl_Position = vec4(position, 0., 1.);
  }
`;

const fragment = `
  precision highp float;
  varying vec2 uv;
  uniform float time;
  uniform float night;
  uniform float compact;
  uniform vec2 resolution;

  // Sweeping bundle of fine luminous strands entering from the upper-left,
  // dipping below the hero CTAs, and fanning out gently toward the right.
  void main(){
    float x = uv.x;
    float y = uv.y;
    float px = 1.0 / max(resolution.y, 1.0);
    float t = time * 0.34;

    // Base catenary-like sweep: high on left, flattens out across center-right
    float sweep = 0.09 + 0.59 * (1.0 - exp(-3.55 * x));
    // Gentle upward lift on mobile so strands stay framed behind the hero
    sweep -= 0.05 * compact;

    vec3 colA = mix(vec3(0.16, 0.44, 0.98), vec3(0.24, 0.56, 1.00), night);
    vec3 colB = mix(vec3(0.32, 0.78, 1.00), vec3(0.42, 0.86, 1.00), night);

    float accumAlpha = 0.0;
    vec3 accumColor = vec3(0.0);

    const int STRANDS = 15;
    for (int i = 0; i < STRANDS; i++) {
      float fi = float(i);
      float norm = fi / float(STRANDS - 1); // 0..1
      float centered = norm - 0.5;          // -0.5..0.5

      // Strands start tight at upper-left, pinch slightly near the waist, and fan out to the right
      float fan = mix(0.045, 0.24, smoothstep(0.18, 0.96, x));
      float pinch = 1.0 - 0.35 * exp(-pow((x - 0.22) * 5.0, 2.0));
      float spread = centered * fan * pinch;

      // Per-strand organic undulation
      float phase = fi * 1.37 + sin(fi * 2.13) * 0.6;
      float freq = 3.2 + 0.9 * sin(fi * 1.7);
      float wave = (0.011 + 0.014 * smoothstep(0.25, 0.95, x))
        * sin(x * freq + t * (0.75 + 0.25 * cos(fi)) + phase);
      float subWave = 0.004 * cos(x * 7.5 - t * 0.6 + fi * 2.4);

      float strandY = sweep + spread + wave + subWave;
      float dist = abs(y - strandY);

      // Crisp ~1.1px - 1.6px anti-aliased filament
      float thickness = px * (1.25 + 0.45 * sin(fi * 1.9));
      float line = smoothstep(thickness * 1.6, 0.0, dist);
      float halo = 0.09 * exp(-dist / (px * 5.5));

      // Subtle variation per strand and gentle fade at far edges
      float weight = 0.24 + 0.34 * (0.5 + 0.5 * sin(fi * 2.7 + 0.4));
      float edgeFade = smoothstep(0.0, 0.02, x) * (1.0 - 0.55 * smoothstep(0.78, 1.0, x));
      float a = (line + halo) * weight * edgeFade;

      vec3 strandCol = mix(colA, colB, fract(fi * 0.37));
      accumColor += strandCol * a;
      accumAlpha += a * (1.0 - accumAlpha * 0.55);
    }

    float alpha = clamp(accumAlpha, 0.0, 0.92);
    vec3 finalCol = accumAlpha > 0.001 ? accumColor / max(accumAlpha, 0.001) : colA;
    gl_FragColor = vec4(finalCol * alpha, alpha);
  }
`;

export function SignalWave({ className }: { className?: string } = {}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  const reduced = useReducedMotion();
  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl", { antialias: false, depth: false, powerPreference: "low-power" });
    if (!canvas || !gl) return;
    const program = gl.createProgram();
    if (!program) return;
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind);
      if (!shader) {
        gl.deleteProgram(program);
        return;
      }
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(gl.getUniformLocation(program, "night"), theme === "dark" ? 1 : 0);
    const time = gl.getUniformLocation(program, "time");
    const compact = gl.getUniformLocation(program, "compact");
    const resolution = gl.getUniformLocation(program, "resolution");
    let frame = 0,
      last = 0,
      elapsed = 0;
    let visible = false;

    const draw = () => {
      gl.uniform1f(time, elapsed / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const animate = (now: number) => {
      if (now - last >= 1000 / 30) {
        elapsed += Math.min(80, now - last);
        last = now;
        draw();
      }
      frame = requestAnimationFrame(animate);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      if (visible && !reduced && !document.hidden) frame = requestAnimationFrame(animate);
    };
    const resize = new ResizeObserver(() => {
      const scale = Math.min(devicePixelRatio, 2, 1920 / Math.max(canvas.clientWidth, 1));
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(resolution, canvas.width, canvas.height);
      gl.uniform1f(compact, canvas.clientWidth <= 890 ? 1 : 0);
      draw();
    });
    const view = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      sync();
    });
    resize.observe(canvas);
    view.observe(canvas);
    document.addEventListener("visibilitychange", sync);
    return () => {
      resize.disconnect();
      view.disconnect();
      document.removeEventListener("visibilitychange", sync);
      cancelAnimationFrame(frame);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, [theme, reduced]);
  return <canvas className={className ? `signal-wave ${className}` : "signal-wave"} ref={ref} aria-hidden="true" />;
}
