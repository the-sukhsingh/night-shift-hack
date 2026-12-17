"use client";

import {
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent as ReactKeyboardEvent,
    type PointerEvent as ReactPointerEvent,
} from "react";
import {
    animate,
    motion,
    useAnimationFrame,
    useMotionValue,
    useMotionValueEvent,
    useReducedMotion,
    useTransform,
    type AnimationPlaybackControls,
} from "motion/react";
import s from "./ReasoningEffort.module.css";

/** Default effort level identifiers. */
export type ReasoningEffortLevel = "low" | "medium" | "high" | "xhigh";

/** Configuration for an individual effort stop. */
export interface ReasoningEffortItem<TId extends string = string> {
    id: TId;
    label: string;
    /** Optional custom tick height in px. */
    tickHeight?: number;
    /** Optional explicit thread speed (px/s) for this stop. */
    threadSpeed?: number;
}

/** A stop entry passed to `levels`, either an id/label string or an item object. */
export type ReasoningEffortInput<TId extends string = string> = TId | ReasoningEffortItem<TId>;

/** Customization options for the flowing threads animation inside the fill. */
export interface ReasoningThreadsConfig {
    /** Enable or disable the animated threads inside the fill. Defaults to true. */
    enabled?: boolean;
    /** Number of thread strands rendered across the fill height. Defaults to 28. */
    count?: number;
    /** Thread drift speed in px/s at the lowest effort level. Defaults to 16. */
    minSpeed?: number;
    /** Thread drift speed in px/s at the highest effort level. Defaults to 170. */
    maxSpeed?: number;
    /** Global multiplier applied to thread speed. Defaults to 1. */
    speedMultiplier?: number;
    /** Optional per-level speeds (px/s), matching the order of `levels`. */
    speeds?: readonly number[];
    /** Primary highlight thread color. */
    color?: string;
    /** Secondary luminous accent thread color. */
    secondaryColor?: string;
    /** Shadow/depth thread color for woven contrast. */
    shadowColor?: string;
    /** Master opacity multiplier for the threads layer (0 to 1). Defaults to 1. */
    opacity?: number;
    /** Minimum thread stroke width in px. Defaults to 0.55. */
    minWidth?: number;
    /** Maximum thread stroke width in px. Defaults to 1.55. */
    maxWidth?: number;
    /** Enable subtle glow on bright hero strands. Defaults to true. */
    glow?: boolean;
    /** Flow direction along the track. Defaults to "ltr". */
    direction?: "ltr" | "rtl";
}

export interface ReasoningEffortProps<TId extends string = ReasoningEffortLevel> {
    /** Custom list of effort stops (strings or `{ id, label }` objects). */
    levels?: readonly ReasoningEffortInput<TId>[];
    /** Controlled level, as an id/label or a stop index. */
    value?: number | TId;
    /** Starting level when uncontrolled. Defaults to the second stop (Medium). */
    defaultValue?: number | TId;
    /** Called once the slider settles on a different level. */
    onChange?: (level: TId, index: number) => void;
    /** Model prefix shown in the bump (e.g. "4.7"). Pass null or "" to hide. */
    modelName?: string | null;
    /** Flowing threads texture config, or `false` to disable. */
    threads?: boolean | ReasoningThreadsConfig;
    /** Slider track width in px. Defaults to 224. */
    width?: number;
    /** Optional two-stop gradient colors for the active fill. */
    fillGradient?: readonly [string, string];
    /** Optional class name appended to the root element. */
    className?: string;
    /** Disables pointer and keyboard interaction. */
    disabled?: boolean;
}

const DEFAULT_LEVELS: readonly ReasoningEffortItem<ReasoningEffortLevel>[] = [
    { id: "low", label: "Low" },
    { id: "medium", label: "Medium" },
    { id: "high", label: "High" },
    { id: "xhigh", label: "Extra High" },
];

const DEFAULT_FILL: readonly [string, string] = ["#006aff", "#0059d4"];

const DEFAULT_THREADS: Required<Omit<ReasoningThreadsConfig, "speeds">> = {
    enabled: true,
    count: 48,
    minSpeed: 16,
    maxSpeed: 170,
    speedMultiplier: 1,
    color: "rgba(255, 255, 255, 0.8)",
    secondaryColor: "rgba(180, 224, 255, 0.24)",
    shadowColor: "rgba(0, 32, 102, 0.12)",
    opacity: 1,
    minWidth: 0.45,
    maxWidth: 0.85,
    glow: true,
    direction: "ltr",
};

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const DEFAULT_TRACK = 224;
const HEIGHT = 32;
const RADIUS = HEIGHT / 2;
const BUMP_H = 20;
const REST_W = 27.2;
const DRAG_W = 33.6;
const REST_H = 27.2;
const EDGE_PAD = (HEIGHT - REST_H) / 2;

const BUMP_SPRING = { type: "spring", stiffness: 420, damping: 32, mass: 0.75 } as const;
const SETTLE_SPRING = { type: "spring", stiffness: 460, damping: 34, mass: 0.8 } as const;
const PLATEAU_SPRING = { type: "spring", stiffness: 520, damping: 38 } as const;

function clamp(n: number, min: number, max: number) {
    return Math.min(max, Math.max(min, n));
}

function normalizeLevels<TId extends string>(
    levels?: readonly ReasoningEffortInput<TId>[],
): ReasoningEffortItem<TId>[] {
    if (!levels || levels.length === 0) {
        return DEFAULT_LEVELS as unknown as ReasoningEffortItem<TId>[];
    }
    return levels.map((item) =>
        typeof item === "string"
            ? { id: item, label: item }
            : item,
    );
}

/** Accepts a level id, label, or stop index and returns the clamped index. */
function toIndex<TId extends string>(
    v: number | TId | undefined,
    items: readonly ReasoningEffortItem<TId>[],
    fallback: number,
) {
    const max = Math.max(0, items.length - 1);
    const safeFallback = clamp(fallback, 0, max);
    if (v === undefined) return safeFallback;
    if (typeof v === "number") return clamp(Math.round(v), 0, max);
    const byId = items.findIndex((item) => item.id === v);
    if (byId !== -1) return byId;
    const lower = v.toLowerCase();
    const byLabel = items.findIndex((item) => item.label.toLowerCase() === lower);
    return byLabel === -1 ? safeFallback : byLabel;
}

function centerFor(value: number, count: number, trackWidth: number) {
    if (count <= 1) return trackWidth / 2;
    const span = trackWidth - RADIUS * 2;
    return RADIUS + (clamp(value, 0, count - 1) / (count - 1)) * span;
}

function tickHeightFor(item: ReasoningEffortItem<string>, index: number, count: number) {
    if (item.tickHeight !== undefined) return item.tickHeight;
    if (count <= 1) return 7.2;
    return 4.8 + (index / (count - 1)) * 4.8;
}

const LEFT_SHOULDER = 23.572;
/** Space from each glyph edge to the foot of the label shoulder. */
const TEXT_SIDE = 20;
/** How far the outer foot walks down the cap once it passes the crown. */
const PHI_MAX = 0.6;
const PHI_REACH = 36;

function plateauFor(textW: number) {
    return Math.max(8, textW + TEXT_SIDE * 2 - LEFT_SHOULDER * 2);
}

function smoothstep(t: number) {
    const x = clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
}

function capFoot(side: -1 | 1, phi: number, trackWidth: number) {
    const crown = side === -1 ? RADIUS : trackWidth - RADIUS;
    return {
        x: crown + side * RADIUS * Math.sin(phi),
        y: BUMP_H + RADIUS * (1 - Math.cos(phi)),
    };
}

function shellGeom(cx: number, plateauW: number, trackWidth: number) {
    const crownL = RADIUS;
    const crownR = trackWidth - RADIUS;
    let topL = cx - plateauW / 2;
    let topR = topL + plateauW;
    let phiL = 0;
    let phiR = 0;

    const overflowL = crownL - (topL - LEFT_SHOULDER);
    if (overflowL > 0) {
        phiL = PHI_MAX * smoothstep(overflowL / PHI_REACH);
        const foot = capFoot(-1, phiL, trackWidth);
        const minTopL = foot.x + LEFT_SHOULDER * Math.cos(phiL);
        if (topL < minTopL) {
            topR += minTopL - topL;
            topL = minTopL;
        }
    }

    const overflowR = topR + LEFT_SHOULDER - crownR;
    if (overflowR > 0) {
        phiR = PHI_MAX * smoothstep(overflowR / PHI_REACH);
        const foot = capFoot(1, phiR, trackWidth);
        const maxTopR = foot.x - LEFT_SHOULDER * Math.cos(phiR);
        if (topR > maxTopR) {
            topL -= topR - maxTopR;
            topR = maxTopR;
        }
    }

    // The tilted shoulder is shorter in x, which would pull the text onto the
    // outer edge. Grow the plateau inward by that loss and keep the label with it.
    const insetL = phiL > 0 ? LEFT_SHOULDER * (1 - Math.cos(phiL)) : 0;
    const insetR = phiR > 0 ? LEFT_SHOULDER * (1 - Math.cos(phiR)) : 0;
    topR += insetL;
    topL -= insetR;

    return { topL, topR, phiL, phiR, insetL, insetR };
}

/** Reference shoulder. phi tilts the foot onto the cap tangent; 0 is the flat scoop. */
function shoulderCmds(
    footX: number,
    footY: number,
    platX: number,
    platY: number,
    phi: number,
    dir: 1 | -1,
) {
    const xScale = Math.abs(platX - footX) / LEFT_SHOULDER;
    const yScale = Math.max(0.001, (footY - platY) / 20);
    const tangent = { x: dir * Math.cos(phi), y: -Math.sin(phi) };
    const map = (lx: number, ly: number) => ({
        x: footX + dir * lx * xScale,
        y: footY + (ly - 20) * yScale,
    });
    const h1 = 5.398 * xScale;
    const p0 = { x: footX, y: footY };
    const c1 = { x: footX + tangent.x * h1, y: footY + tangent.y * h1 };
    const c2 = map(10.012, 16.114);
    const p1 = map(10.93, 10.794);
    const c3 = map(11.916, 4.577);
    const c4 = map(17.277, 0);
    const p3 = { x: platX, y: platY };
    const fmt = (p: { x: number; y: number }) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
    if (dir === 1) return `C${fmt(c1)} ${fmt(c2)} ${fmt(p1)}C${fmt(c3)} ${fmt(c4)} ${fmt(p3)}`;
    return `C${fmt(c4)} ${fmt(c3)} ${fmt(p1)}C${fmt(c2)} ${fmt(c1)} ${fmt(p0)}`;
}

/** One outline: the pill, with the label shoulder grown out of its top edge. */
function shellPath(cx: number, open: number, plateauW: number, trackWidth: number) {
    const trackTop = BUMP_H;
    const trackBot = BUMP_H + HEIGHT;
    const crownL = RADIUS;
    const crownR = trackWidth - RADIUS;
    if (open < 0.012) {
        return `M${crownL} ${trackTop}H${crownR}A${RADIUS} ${RADIUS} 0 0 1 ${crownR} ${trackBot}H${crownL}A${RADIUS} ${RADIUS} 0 0 1 ${crownL} ${trackTop}Z`;
    }

    const bumpTop = BUMP_H * (1 - open);
    const { topL, topR, phiL, phiR } = shellGeom(cx, plateauW, trackWidth);
    const cmds = [`M${crownL} ${trackBot}`];

    if (phiL > 0.001) {
        const foot = capFoot(-1, phiL, trackWidth);
        cmds.push(`A${RADIUS} ${RADIUS} 0 0 1 ${foot.x.toFixed(2)} ${foot.y.toFixed(2)}`);
        cmds.push(shoulderCmds(foot.x, foot.y, topL, bumpTop, phiL, 1));
    } else {
        cmds.push(`A${RADIUS} ${RADIUS} 0 0 1 ${crownL} ${trackTop}`);
        const footL = topL - LEFT_SHOULDER;
        if (footL > crownL + 0.4) cmds.push(`H${footL.toFixed(2)}`);
        cmds.push(shoulderCmds(footL, trackTop, topL, bumpTop, 0, 1));
    }

    if (topR > topL + 0.4) cmds.push(`H${topR.toFixed(2)}`);

    if (phiR > 0.001) {
        const foot = capFoot(1, phiR, trackWidth);
        cmds.push(shoulderCmds(foot.x, foot.y, topR, bumpTop, phiR, -1));
        cmds.push(`A${RADIUS} ${RADIUS} 0 0 1 ${crownR} ${trackBot}`);
    } else {
        const footR = topR + LEFT_SHOULDER;
        cmds.push(shoulderCmds(footR, trackTop, topR, bumpTop, 0, -1));
        if (footR < crownR - 0.4) cmds.push(`H${crownR}`);
        cmds.push(`A${RADIUS} ${RADIUS} 0 0 1 ${crownR} ${trackBot}`);
    }

    cmds.push(`H${crownL}Z`);
    return cmds.join("");
}

function computeThumbGeom(displayVal: number, openVal: number, count: number, trackWidth: number) {
    const o = clamp(openVal, 0, 1.15);
    const center = centerFor(displayVal, count, trackWidth);
    const thumbW = REST_W + (DRAG_W - REST_W) * o;
    let thumbLeft = center - thumbW / 2;
    let thumbRight = thumbLeft + thumbW;
    if (thumbLeft < EDGE_PAD) {
        thumbLeft = EDGE_PAD;
        thumbRight = thumbLeft + thumbW;
    }
    if (thumbRight > trackWidth - EDGE_PAD) {
        thumbRight = trackWidth - EDGE_PAD;
        thumbLeft = thumbRight - thumbW;
    }
    const fillW = Math.min(trackWidth, thumbRight + EDGE_PAD);
    return { center, thumbW, thumbLeft, thumbRight, fillW };
}

function parseSurfaceLightness(bg: string): number | null {
    const t = bg.trim().toLowerCase();
    if (!t || t === "transparent" || t === "none") return null;

    const alphaMatch = t.match(/\/\s*([\d.]+%?)\s*\)$/);
    if (alphaMatch) {
        const raw = alphaMatch[1] ?? "";
        const a = raw.endsWith("%") ? parseFloat(raw) / 100 : parseFloat(raw);
        if (a <= 0.1) return null;
    }

    const rgb = t.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s]+([\d.]+%?))?/);
    if (rgb) {
        if (rgb[4] !== undefined) {
            const a = rgb[4].endsWith("%") ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
            if (a <= 0.1) return null;
        }
        return (0.2126 * Number(rgb[1]) + 0.7152 * Number(rgb[2]) + 0.0722 * Number(rgb[3])) / 255;
    }

    const lab = t.match(/^(?:lab|lch)\(\s*([\d.]+%?)/);
    if (lab) {
        const v = parseFloat(lab[1] ?? "");
        return v / 100;
    }

    const ok = t.match(/^(?:oklab|oklch)\(\s*([\d.]+%?)/);
    if (ok) {
        const raw1 = ok[1] ?? "";
        const v = parseFloat(raw1);
        return raw1.endsWith("%") ? v / 100 : v;
    }

    const srgb = t.match(/^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
    if (srgb) {
        return 0.2126 * Number(srgb[1]) + 0.7152 * Number(srgb[2]) + 0.0722 * Number(srgb[3]);
    }

    return null;
}

function detectSurfaceTheme(el: HTMLElement): "light" | "dark" {
    const marked = el.parentElement?.closest("[data-theme]");
    if (marked) {
        return marked.getAttribute("data-theme") === "dark" ? "dark" : "light";
    }
    let cur: HTMLElement | null = el.parentElement;
    while (cur) {
        const l = parseSurfaceLightness(getComputedStyle(cur).backgroundColor);
        if (l !== null) {
            return l < 0.5 ? "dark" : "light";
        }
        cur = cur.parentElement;
    }
    const themed = el.closest(".dark, .light");
    if (themed) {
        return themed.classList.contains("dark") ? "dark" : "light";
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function buildTickMask(d: number, o: number, count: number, trackWidth: number) {
    const { thumbLeft, thumbRight } = computeThumbGeom(d, o, count, trackWidth);
    const active = clamp(Math.round(d), 0, Math.max(0, count - 1));
    const states: string[] = [];
    for (let i = 0; i < count; i++) {
        const x = centerFor(i, count, trackWidth);
        const onThumb = x >= thumbLeft + 0.5 && x <= thumbRight - 0.5;
        const isActive = i === active && !onThumb;
        states.push(`${onThumb ? "1" : "0"}${isActive ? "1" : "0"}`);
    }
    return `${active}|${states.join(",")}`;
}

interface ThreadStrand {
    y: number;
    length: number;
    thickness: number;
    phase: number;
    speedFactor: number;
    kind: "primary" | "secondary" | "shadow";
    baseAlpha: number;
    shimmerFreq: number;
    shimmerPhase: number;
    hero: boolean;
}

function mulberry32(seed: number) {
    let t = seed >>> 0;
    return () => {
        t += 0x6d2b79f5;
        let r = Math.imul(t ^ (t >>> 15), 1 | t);
        r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
        return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
}

function resolveThreadsConfig(threads?: boolean | ReasoningThreadsConfig) {
    if (threads === false) {
        return { ...DEFAULT_THREADS, enabled: false, speeds: undefined as readonly number[] | undefined };
    }
    if (threads === true || threads === undefined) {
        return { ...DEFAULT_THREADS, speeds: undefined as readonly number[] | undefined };
    }
    return {
        ...DEFAULT_THREADS,
        ...threads,
        enabled: threads.enabled ?? true,
        count: clamp(Math.round(threads.count ?? DEFAULT_THREADS.count), 1, 80),
        minWidth: Math.max(0.25, threads.minWidth ?? DEFAULT_THREADS.minWidth),
        maxWidth: Math.max(threads.minWidth ?? DEFAULT_THREADS.minWidth, threads.maxWidth ?? DEFAULT_THREADS.maxWidth),
        opacity: clamp(threads.opacity ?? DEFAULT_THREADS.opacity, 0, 1),
    };
}

function generateStrands(
    count: number,
    minWidth: number,
    maxWidth: number,
    trackWidth: number,
): ThreadStrand[] {
    const rand = mulberry32(0x47a9c31b + count * 131);
    const strands: ThreadStrand[] = [];
    const padY = 3.5;
    const usableH = HEIGHT - padY * 2;
    const minLen = Math.max(28, trackWidth * 0.2);
    const maxLen = Math.max(minLen + 24, trackWidth * 0.68);

    for (let i = 0; i < count; i++) {
        const lane = count === 1 ? 0.5 : i / (count - 1);
        const jitter = (rand() - 0.5) * 0.35;
        const y = Math.round((padY + lane * usableH + jitter) * 2) / 2;
        const edgeFade = Math.sin(clamp((y - 1) / (HEIGHT - 2), 0, 1) * Math.PI);
        const roll = rand();
        const kind: ThreadStrand["kind"] =
            roll < 0.52 ? "primary" : roll < 0.84 ? "secondary" : "shadow";
        const length = minLen + rand() * (maxLen - minLen);
        const thickness = minWidth + rand() * (maxWidth - minWidth);
        const baseAlpha = (0.38 + rand() * 0.52) * (0.45 + 0.55 * edgeFade);
        strands.push({
            y,
            length,
            thickness,
            phase: rand(),
            speedFactor: 0.7 + rand() * 0.65,
            kind,
            baseAlpha,
            shimmerFreq: 0.6 + rand() * 1.4,
            shimmerPhase: rand() * Math.PI * 2,
            hero: kind === "primary" && rand() > 0.75,
        });
    }
    return strands;
}

function speedAtDisplay(
    displayVal: number,
    items: readonly ReasoningEffortItem<string>[],
    minSpeed: number,
    maxSpeed: number,
    speeds: readonly number[] | undefined,
    speedMultiplier: number,
) {
    const count = items.length;
    if (count <= 1) {
        const explicit = speeds?.[0] ?? items[0]?.threadSpeed;
        return (explicit ?? minSpeed) * speedMultiplier;
    }

    const clamped = clamp(displayVal, 0, count - 1);
    const lo = Math.floor(clamped);
    const hi = Math.min(count - 1, lo + 1);
    const frac = clamped - lo;

    const explicitFor = (idx: number) => speeds?.[idx] ?? items[idx]?.threadSpeed;
    const sLo = explicitFor(lo);
    const sHi = explicitFor(hi);

    if (sLo !== undefined || sHi !== undefined) {
        const fallbackFor = (idx: number) => {
            const t = idx / (count - 1);
            return minSpeed + (maxSpeed - minSpeed) * Math.pow(t, 1.45);
        };
        const a = sLo ?? fallbackFor(lo);
        const b = sHi ?? fallbackFor(hi);
        return (a + (b - a) * frac) * speedMultiplier;
    }

    const t = clamped / (count - 1);
    return (minSpeed + (maxSpeed - minSpeed) * Math.pow(t, 1.45)) * speedMultiplier;
}

export function ReasoningEffort<TId extends string = ReasoningEffortLevel>({
    levels,
    value,
    defaultValue,
    onChange,
    modelName = "4.7",
    threads,
    width = DEFAULT_TRACK,
    fillGradient = DEFAULT_FILL,
    className,
    disabled = false,
}: ReasoningEffortProps<TId> = {}) {
    const items = useMemo(() => normalizeLevels(levels), [levels]);
    const count = items.length;
    const trackWidth = Math.max(96, width);
    const threadCfg = useMemo(() => resolveThreadsConfig(threads), [threads]);
    const strands = useMemo(
        () =>
            threadCfg.enabled
                ? generateStrands(threadCfg.count, threadCfg.minWidth, threadCfg.maxWidth, trackWidth)
                : [],
        [threadCfg.enabled, threadCfg.count, threadCfg.minWidth, threadCfg.maxWidth, trackWidth],
    );

    const initial = toIndex(value ?? defaultValue, items, count > 1 ? 1 : 0);
    const shouldReduceMotion = useReducedMotion();
    const gradId = useId().replace(/:/g, "");

    const rootRef = useRef<HTMLDivElement>(null);
    const trackRef = useRef<HTMLDivElement>(null);
    const labelRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const valueRef = useRef(initial);
    const draggingRef = useRef(false);
    const settledRef = useRef(initial);
    const dragStartRef = useRef({ time: 0, x: 0 });
    const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const threadTravelRef = useRef(0);
    const onChangeRef = useRef(onChange);

    const openAnimRef = useRef<AnimationPlaybackControls | null>(null);
    const revealAnimRef = useRef<AnimationPlaybackControls | null>(null);
    const displayAnimRef = useRef<AnimationPlaybackControls | null>(null);
    const plateauAnimRef = useRef<AnimationPlaybackControls | null>(null);

    const [tickMask, setTickMask] = useState(() => buildTickMask(initial, 0, count, trackWidth));
    const [dragging, setDragging] = useState(false);
    const [bumpOpen, setBumpOpen] = useState(false);
    const [theme, setTheme] = useState<"light" | "dark">("light");

    const activeIndex = clamp(Number(tickMask.split("|", 1)[0]), 0, Math.max(0, count - 1));

    const displayMV = useMotionValue(initial);
    const openMV = useMotionValue(0);
    const revealMV = useMotionValue(0);
    const plateauWMV = useMotionValue(plateauFor(64));

    const pathD = useTransform(
        [displayMV, openMV, plateauWMV],
        ([d = 0, o = 0, p = 0]: number[]) => shellPath(centerFor(d, count, trackWidth), clamp(o, 0, 1.15), p, trackWidth),
    );
    const thumbLeftMV = useTransform(
        [displayMV, openMV],
        ([d = 0, o = 0]: number[]) => computeThumbGeom(d, o, count, trackWidth).thumbLeft,
    );
    const thumbWMV = useTransform(
        [displayMV, openMV],
        ([d = 0, o = 0]: number[]) => computeThumbGeom(d, o, count, trackWidth).thumbW,
    );
    const fillWMV = useTransform(
        [displayMV, openMV],
        ([d = 0, o = 0]: number[]) => computeThumbGeom(d, o, count, trackWidth).fillW,
    );
    const labelXMV = useTransform([displayMV, plateauWMV], ([d = 0, p = 0]: number[]) => {
        const plateau = shellGeom(centerFor(d, count, trackWidth), p, trackWidth);
        return (plateau.topL + plateau.topR) / 2 + (plateau.insetL - plateau.insetR) / 2;
    });
    const labelYMV = useTransform(openMV, (o) => 3 * (1 - clamp(o, 0, 1)));
    const labelFilterMV = useTransform(revealMV, (r) =>
        r > 0.98 ? "none" : `blur(${((1 - clamp(r, 0, 1)) * 3).toFixed(2)}px)`,
    );

    useEffect(() => {
        onChangeRef.current = onChange;
    }, [onChange]);

    useEffect(() => {
        return () => {
            if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
            openAnimRef.current?.stop();
            revealAnimRef.current?.stop();
            displayAnimRef.current?.stop();
            plateauAnimRef.current?.stop();
        };
    }, []);

    useIsoLayoutEffect(() => {
        const el = rootRef.current;
        if (!el) return;
        const read = () => {
            setTheme(detectSurfaceTheme(el));
        };
        read();
        const marked = el.parentElement?.closest("[data-theme]");
        const obs = new MutationObserver(read);
        if (marked) obs.observe(marked, { attributes: true, attributeFilter: ["data-theme"] });
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
        if (document.body) {
            obs.observe(document.body, { attributes: true, attributeFilter: ["class"] });
        }
        const media = window.matchMedia("(prefers-color-scheme: dark)");
        media.addEventListener("change", read);
        return () => {
            obs.disconnect();
            media.removeEventListener("change", read);
        };
    }, []);

    const lastMaskRef = useRef(buildTickMask(initial, 0, count, trackWidth));
    const syncTicks = useCallback(
        (d: number, o: number) => {
            const nextMask = buildTickMask(d, o, count, trackWidth);
            if (nextMask !== lastMaskRef.current) {
                lastMaskRef.current = nextMask;
                setTickMask(nextMask);
            }
        },
        [count, trackWidth],
    );

    useEffect(() => {
        const clamped = clamp(valueRef.current, 0, Math.max(0, count - 1));
        if (clamped !== valueRef.current) {
            valueRef.current = clamped;
            displayMV.set(clamped);
        }
        settledRef.current = clamp(settledRef.current, 0, Math.max(0, count - 1));
        syncTicks(displayMV.get(), openMV.get());
    }, [count, trackWidth, displayMV, openMV, syncTicks]);

    useMotionValueEvent(displayMV, "change", (d) => {
        syncTicks(d, openMV.get());
    });

    useMotionValueEvent(openMV, "change", (o) => {
        syncTicks(displayMV.get(), o);
    });

    const drawThreadsFrame = useCallback(
        (travel: number, timeSec: number) => {
            const canvas = canvasRef.current;
            if (!canvas || !threadCfg.enabled) return;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;

            const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
            const targetW = Math.round(trackWidth * dpr);
            const targetH = Math.round(HEIGHT * dpr);
            if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
            }

            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, trackWidth, HEIGHT);
            ctx.lineCap = "round";

            for (let i = 0; i < strands.length; i++) {
                const st = strands[i];
                if (!st) continue;
                const wrapSpan = trackWidth + st.length;
                const rawPos = (st.phase * wrapSpan + travel * st.speedFactor) % wrapSpan;
                const xStart = (rawPos < 0 ? rawPos + wrapSpan : rawPos) - st.length;
                const xEnd = xStart + st.length;

                const shimmer = 0.8 + 0.2 * Math.sin(timeSec * st.shimmerFreq + st.shimmerPhase);
                const alpha = clamp(st.baseAlpha * shimmer * threadCfg.opacity, 0, 1);

                const strokeColor =
                    st.kind === "shadow"
                        ? threadCfg.shadowColor
                        : st.kind === "secondary"
                          ? threadCfg.secondaryColor
                          : threadCfg.color;

                const grad = ctx.createLinearGradient(xStart, st.y, xEnd, st.y);
                grad.addColorStop(0, "transparent");
                if (threadCfg.direction === "rtl") {
                    grad.addColorStop(0.22, strokeColor);
                    grad.addColorStop(0.7, strokeColor);
                } else {
                    grad.addColorStop(0.3, strokeColor);
                    grad.addColorStop(0.78, strokeColor);
                }
                grad.addColorStop(1, "transparent");

                ctx.globalAlpha = alpha;
                ctx.strokeStyle = grad;
                ctx.lineWidth = st.thickness;
                if (threadCfg.glow && st.hero) {
                    ctx.shadowColor = threadCfg.color;
                    ctx.shadowBlur = 1.25;
                } else {
                    ctx.shadowBlur = 0;
                }
                ctx.beginPath();
                ctx.moveTo(xStart, st.y);
                ctx.lineTo(xEnd, st.y);
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
            ctx.shadowBlur = 0;
        },
        [strands, threadCfg, trackWidth],
    );

    useEffect(() => {
        if (!threadCfg.enabled) return;
        drawThreadsFrame(threadTravelRef.current, 0);
    }, [threadCfg.enabled, drawThreadsFrame]);

    useAnimationFrame((timeMs, deltaMs) => {
        if (!threadCfg.enabled || shouldReduceMotion) return;
        const dt = Math.min(deltaMs, 64) / 1000;
        const speed = speedAtDisplay(
            displayMV.get(),
            items,
            threadCfg.minSpeed,
            threadCfg.maxSpeed,
            threadCfg.speeds,
            threadCfg.speedMultiplier,
        );
        const dir = threadCfg.direction === "rtl" ? -1 : 1;
        threadTravelRef.current += speed * dir * dt;
        drawThreadsFrame(threadTravelRef.current, timeMs / 1000);
    });

    useEffect(() => {
        openAnimRef.current?.stop();
        revealAnimRef.current?.stop();
        const target = bumpOpen ? 1 : 0;

        if (shouldReduceMotion) {
            openMV.set(target);
            revealMV.set(target);
            return;
        }

        openAnimRef.current = animate(openMV, target, BUMP_SPRING);
        revealAnimRef.current = animate(
            revealMV,
            target,
            bumpOpen
                ? { duration: 0.16, delay: 0.05, ease: [0.22, 1, 0.36, 1] }
                : { duration: 0.1, ease: [0.4, 0, 1, 1] },
        );
    }, [bumpOpen, openMV, revealMV, shouldReduceMotion]);

    const clearPeekTimer = useCallback(() => {
        if (peekTimerRef.current) {
            clearTimeout(peekTimerRef.current);
            peekTimerRef.current = null;
        }
    }, []);

    const pulseBump = useCallback(
        (durationMs = 520) => {
            clearPeekTimer();
            setBumpOpen(true);
            peekTimerRef.current = setTimeout(() => {
                peekTimerRef.current = null;
                if (!draggingRef.current) setBumpOpen(false);
            }, durationMs);
        },
        [clearPeekTimer],
    );

    const animateDisplayTo = useCallback(
        (target: number) => {
            valueRef.current = target;
            displayAnimRef.current?.stop();
            if (shouldReduceMotion) {
                displayMV.set(target);
                return;
            }
            displayAnimRef.current = animate(displayMV, target, SETTLE_SPRING);
        },
        [displayMV, shouldReduceMotion],
    );

    const setDisplayImmediate = useCallback(
        (next: number) => {
            valueRef.current = next;
            displayAnimRef.current?.stop();
            displayMV.set(next);
        },
        [displayMV],
    );

    /* A new controlled value glides to its stop and briefly raises the bump. */
    const controlled = value === undefined ? null : toIndex(value, items, count > 1 ? 1 : 0);
    useEffect(() => {
        if (controlled === null || draggingRef.current) return;
        if (controlled === settledRef.current && valueRef.current === controlled) return;
        const changedExternally = controlled !== settledRef.current;
        settledRef.current = controlled;
        animateDisplayTo(controlled);
        if (changedExternally) {
            pulseBump(520);
        }
    }, [controlled, animateDisplayTo, pulseBump]);

    const activeItem = (items[activeIndex] ?? items[0])!;

    useIsoLayoutEffect(() => {
        const w = labelRef.current?.getBoundingClientRect().width ?? 0;
        if (w <= 0) return;
        const target = plateauFor(w);
        if (shouldReduceMotion || openMV.get() < 0.02 || Math.abs(target - plateauWMV.get()) < 0.3) {
            plateauAnimRef.current?.stop();
            plateauWMV.set(target);
            return;
        }
        plateauAnimRef.current?.stop();
        plateauAnimRef.current = animate(plateauWMV, target, PLATEAU_SPRING);
    }, [activeItem.label, modelName, theme, openMV, plateauWMV, shouldReduceMotion]);

    /** Reports a settled level once, only when it actually changed. */
    function report(next: number) {
        if (next === settledRef.current) return;
        settledRef.current = next;
        const item = items[next];
        if (item) onChangeRef.current?.(item.id, next);
    }

    function valueFrom(clientX: number) {
        const rect = trackRef.current?.getBoundingClientRect();
        if (!rect || count <= 1) return valueRef.current;
        const t = (clientX - rect.left - RADIUS) / (rect.width - RADIUS * 2);
        return clamp(t * (count - 1), 0, count - 1);
    }

    function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
        if (disabled || event.button !== 0) return;
        clearPeekTimer();
        draggingRef.current = true;
        dragStartRef.current = { time: performance.now(), x: event.clientX };
        try {
            event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
            /* Pointer capture needs a trusted event. */
        }
        setDragging(true);
        setBumpOpen(true);
        setDisplayImmediate(valueFrom(event.clientX));
    }

    function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
        if (!draggingRef.current) return;
        setDisplayImmediate(valueFrom(event.clientX));
    }

    function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        try {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
            }
        } catch {
            /* Ignore when the event was not trusted. */
        }
        setDragging(false);
        const snapped = clamp(Math.round(valueRef.current), 0, Math.max(0, count - 1));
        animateDisplayTo(snapped);
        report(snapped);

        const elapsed = performance.now() - dragStartRef.current.time;
        const moved = Math.abs(event.clientX - dragStartRef.current.x);
        if (elapsed < 180 && moved <= 6) {
            pulseBump(420);
        } else {
            clearPeekTimer();
            setBumpOpen(false);
        }
    }

    function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
        if (disabled || count <= 1) return;
        const max = count - 1;
        const current = Math.round(valueRef.current);
        let next = current;
        if (event.key === "ArrowRight" || event.key === "ArrowUp") next = Math.min(max, current + 1);
        else if (event.key === "ArrowLeft" || event.key === "ArrowDown") next = Math.max(0, current - 1);
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = max;
        else return;
        event.preventDefault();
        animateDisplayTo(next);
        pulseBump(560);
        report(next);
    }

    const tickFlags = tickMask.split("|")[1]?.split(",") ?? [];
    const hasModel = Boolean(modelName);
    const valueText = hasModel ? `${modelName} ${activeItem.label}` : activeItem.label;

    return (
        <div
            ref={rootRef}
            className={className ? `${s.root} ${className}` : s.root}
            style={{ width: trackWidth, opacity: disabled ? 0.55 : undefined }}
            data-theme={theme}
            data-dragging={dragging ? "true" : "false"}
            data-disabled={disabled ? "true" : "false"}
        >
            <svg
                className={s.shell}
                viewBox={`0 0 ${trackWidth} ${BUMP_H + HEIGHT}`}
                aria-hidden
            >
                <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="var(--ss-shell)" />
                        <stop offset="1" stopColor="var(--ss-shell-2)" />
                    </linearGradient>
                </defs>
                <motion.path
                    d={pathD}
                    fill={`url(#${gradId})`}
                    stroke="var(--ss-line)"
                    strokeWidth="0.5"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                />
            </svg>
            <motion.div
                ref={labelRef}
                className={s.label}
                style={{
                    left: labelXMV,
                    x: "-50%",
                    y: labelYMV,
                    opacity: revealMV,
                    filter: labelFilterMV,
                }}
            >
                <span className={s.swap}>
                    {hasModel ? <span className={s.current}>{modelName}</span> : null}
                    <motion.span
                        key={activeItem.id}
                        className={hasModel ? s.next : s.current}
                        initial={shouldReduceMotion ? false : { opacity: 0.35, filter: "blur(2.5px)" }}
                        animate={{ opacity: 1, filter: "blur(0px)" }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    >
                        {activeItem.label}
                    </motion.span>
                </span>
            </motion.div>
            <div
                ref={trackRef}
                className={s.track}
                role="slider"
                tabIndex={disabled ? -1 : 0}
                aria-label="Reasoning effort"
                aria-disabled={disabled || undefined}
                aria-valuemin={0}
                aria-valuemax={Math.max(0, count - 1)}
                aria-valuenow={activeIndex}
                aria-valuetext={valueText}
                style={{ cursor: disabled ? "not-allowed" : undefined }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onLostPointerCapture={onPointerUp}
                onKeyDown={onKeyDown}
            >
                <motion.div
                    className={s.fill}
                    style={{
                        width: fillWMV,
                        background: `linear-gradient(90deg, ${fillGradient[0]}, ${fillGradient[1]})`,
                    }}
                >
                    {threadCfg.enabled ? (
                        <canvas
                            ref={canvasRef}
                            className={s.threads}
                            style={{ width: trackWidth, height: HEIGHT }}
                            aria-hidden
                        />
                    ) : null}
                </motion.div>
                <motion.div
                    className={s.thumb}
                    style={{
                        left: thumbLeftMV,
                        width: thumbWMV,
                        height: REST_H,
                        marginTop: -REST_H / 2,
                    }}
                />
                {items.map((stopItem, index) => {
                    const x = centerFor(index, count, trackWidth);
                    const flags = tickFlags[index] ?? "00";
                    return (
                        <span
                            key={stopItem.id}
                            className={s.tick}
                            data-on-thumb={flags[0] === "1" ? "true" : "false"}
                            data-active={flags[1] === "1" ? "true" : "false"}
                            style={{ left: x, height: tickHeightFor(stopItem, index, count) }}
                        />
                    );
                })}
            </div>
        </div>
    );
}
