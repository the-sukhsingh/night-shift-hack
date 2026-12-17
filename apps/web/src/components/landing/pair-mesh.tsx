import { useEffect, useRef } from "react";
import { useTheme } from "@/lib/theme";
import { useReducedMotion } from "./stageshow/kit/reduced-motion";

const vertex = `
  attribute vec2 position;
  varying vec2 uv;
  void main() {
    uv = position * vec2(0.5, -0.5) + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const fragment = `
  precision highp float;
  varying vec2 uv;
  uniform float time;
  uniform float night;
  uniform float compact;
  uniform vec2 resolution;

  const float PI = 3.14159265;

  float spineAt(float x, float t) {
    float base = 0.09 + 0.59 * (1.0 - exp(-3.55 * x)) - 0.05 * compact;
    return base + 0.018 * sin(x * 3.8 - t * 0.75);
  }

  // Evaluates an aspect-correct triangulated geodesic wire mesh at (uMetric, theta)
  // Returns vec3(wireCore, wireGlow, nodeIntensity)
  vec3 evalMesh(float uMetric, float theta, float R, float cosTheta, float wireW, float t) {
    // Keep triangle proportions consistent across desktop & mobile aspect ratios
    float rings = 12.5;
    float ribs = 14.0;
    float spin = t * 0.20;
    float flow = t * 0.16;

    float ang = (theta + spin) / (2.0 * PI);
    float uCoord = uMetric * rings - flow;
    float vCoord = ang * ribs;

    // 1) Cross-sectional rings, 2) +helical spiral, 3) -helical spiral
    float dRing = abs(fract(uCoord + 0.5) - 0.5) / rings;
    float dDiagA = abs(fract((uCoord + vCoord) + 0.5) - 0.5) / (rings * 1.414);
    float dDiagB = abs(fract((uCoord - vCoord) + 0.5) - 0.5) / (rings * 1.414);

    float fore = 0.42 + 0.58 * cosTheta;
    float wRing = smoothstep(wireW * 1.15, 0.0, dRing);
    float wDiagA = smoothstep(wireW * 1.10, 0.0, dDiagA * fore);
    float wDiagB = smoothstep(wireW * 1.10, 0.0, dDiagB * fore);
    float wire = max(wRing, max(wDiagA, wDiagB));

    float gRing = smoothstep(wireW * 4.2, 0.0, dRing);
    float gDiagA = smoothstep(wireW * 3.8, 0.0, dDiagA * fore);
    float gDiagB = smoothstep(wireW * 3.8, 0.0, dDiagB * fore);
    float glow = max(gRing, max(gDiagA, gDiagB));

    // Crisp vertex nodes at ring/helix intersections
    float dNode = length(vec2(
      abs(fract(uCoord + 0.5) - 0.5) / rings,
      abs(fract(vCoord + 0.5) - 0.5) * (2.0 * PI * R / ribs) * cosTheta
    ));
    float node = smoothstep(wireW * 2.1, 0.0, dNode);

    return vec3(wire, glow, node);
  }

  void main() {
    float x = uv.x;
    float y = uv.y;
    float px = 1.0 / max(resolution.y, 1.0);
    float t = time * 0.36;

    float eps = 0.002;
    float sy = spineAt(x, t);
    float dy = (spineAt(x + eps, t) - spineAt(x - eps, t)) / (2.0 * eps);
    float aspect = resolution.x / max(resolution.y, 1.0);
    float slopeNorm = dy / max(aspect, 0.5);
    float perpScale = inversesqrt(1.0 + slopeNorm * slopeNorm);

    float d = (y - sy) * perpScale;
    float R = mix(0.095, 0.235, smoothstep(0.0, 1.0, x)) * (1.0 + 0.05 * sin(x * 4.0 - t));

    float wireW = max(0.95 * px, 0.00115);
    float endFade = smoothstep(0.0, 0.05, x) * smoothstep(1.0, 0.84, x);

    // Traveling E2EE signal pulse gliding along the tunnel
    float pulseWave = fract(x * 0.65 - t * 0.32);
    float pulse = exp(-pow((pulseWave - 0.5) * 5.2, 2.0));

    vec3 colDeep = mix(vec3(0.11, 0.35, 0.94), vec3(0.18, 0.48, 0.98), night);
    vec3 colBright = mix(vec3(0.24, 0.72, 1.00), vec3(0.38, 0.86, 1.00), night);
    vec3 colPulse = mix(vec3(0.45, 0.84, 1.00), vec3(0.68, 0.94, 1.00), night);

    // Soft ambient aura around the tube
    float aura = exp(-pow(d / (R * 1.45), 2.0)) * mix(0.05, 0.09, night) * endFade;
    float accumAlpha = aura;
    vec3 accumColor = colBright * aura;

    if (abs(d) <= R + wireW * 5.0) {
      float s = clamp(d / R, -1.0, 1.0);
      float cosTheta = sqrt(max(0.0001, 1.0 - s * s));
      float theta = asin(s);

      float tilt = 0.036 * mix(0.6, 1.15, x);
      float uFront = (x - tilt * cosTheta) * aspect;
      float uBack = (x + tilt * cosTheta) * aspect;

      vec3 front = evalMesh(uFront, theta, R, cosTheta, wireW, t);
      vec3 back = evalMesh(uBack, PI - theta, R, cosTheta, wireW, t);

      float edgeMask = smoothstep(0.0, 0.14, cosTheta);
      float frontWire = front.x * edgeMask;
      float frontGlow = front.y * edgeMask * (0.14 + 0.24 * pulse);
      float backWire = back.x * edgeMask * 0.19;
      float frontNode = front.z * edgeMask * (0.55 + 0.65 * pulse);

      // Fresnel glass-tube volume sheen + crisp outer silhouette rim
      float fresnel = pow(1.0 - cosTheta, 2.5) * smoothstep(1.0, 0.90, abs(s));
      float sheen = fresnel * mix(0.09, 0.15, night);
      float rim = smoothstep(wireW * 1.5, 0.0, abs(abs(d) - R)) * (0.38 + 0.22 * pulse);

      float wireIntensity = max(max(frontWire, backWire), rim);

      float grad = clamp(0.45 + 0.35 * s + 0.20 * sin(x * 3.0 - t), 0.0, 1.0);
      vec3 wireCol = mix(colDeep, colBright, grad);
      wireCol = mix(wireCol, colPulse, clamp(pulse * 0.55 + frontNode * 0.6, 0.0, 1.0));

      float tubeAlpha = clamp(wireIntensity * 0.86 + frontGlow + frontNode * 0.42 + sheen, 0.0, 1.0)
        * endFade
        * mix(0.72, 0.88, night);

      accumAlpha = clamp(accumAlpha + tubeAlpha, 0.0, 0.94);
      accumColor += wireCol * tubeAlpha;
    }

    gl_FragColor = vec4(accumColor, accumAlpha);
  }
`;

/**
 * Sweeping 3D triangulated wireframe-mesh WebGL background for the `/pair` page,
 * following the original upper-left to right SignalWave trajectory.
 */
export function PairMeshWave({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  const reduced = useReducedMotion();

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl", {
      antialias: false,
      depth: false,
      powerPreference: "low-power",
    });
    if (!canvas || !gl) return;

    const program = gl.createProgram();
    if (!program) return;

    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind);
      if (!shader) continue;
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
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );

    const position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(gl.getUniformLocation(program, "night"), theme === "dark" ? 1 : 0);

    const timeLoc = gl.getUniformLocation(program, "time");
    const compactLoc = gl.getUniformLocation(program, "compact");
    const resLoc = gl.getUniformLocation(program, "resolution");

    let frame = 0;
    let last = 0;
    let elapsed = 0;
    let visible = false;

    const draw = () => {
      gl.uniform1f(timeLoc, elapsed / 1000);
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
      if (visible && !reduced && !document.hidden) {
        frame = requestAnimationFrame(animate);
      }
    };

    const resize = new ResizeObserver(() => {
      const scale = Math.min(devicePixelRatio, 2, 1920 / Math.max(canvas.clientWidth, 1));
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(resLoc, canvas.width, canvas.height);
      gl.uniform1f(compactLoc, canvas.clientWidth <= 890 ? 1 : 0);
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

  return <canvas className={className} ref={ref} aria-hidden="true" />;
}
