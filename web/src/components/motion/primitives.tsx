"use client";

import { m, useInView, useReducedMotion, type HTMLMotionProps, type Transition } from "motion/react";
import { useEffect, useRef, type SVGProps } from "react";

import { cn } from "@/lib/utils";

/*
  Small, shared motion pieces. Rules for the whole app:
  - entrances are short (≤ 0.45 s) fades with at most a 16px rise; nothing loops or bounces;
  - list entrances stagger 40 ms apart and stop adding delay after 8 items, so long lists never wait;
  - with the system "reduce motion" setting, MotionProvider skips movement and layout animation, and the
    count-ups and ring/bar fills below show their final value at once.
*/

export const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;
export const ENTER: Transition = { duration: 0.28, ease: EASE_OUT };

/** Delay for the i-th item of a list entrance: 40 ms apart, capped so a long list never waits. */
export function staggerDelay(i: number, step = 0.04, max = 8): number {
  return Math.min(Math.max(i, 0), max) * step;
}

/**
 * Props for a list item inside `<AnimatePresence mode="popLayout">`: fades up on mount (staggered by index),
 * slides when a neighbour is removed, and fades out when it is removed itself.
 */
export function listItemMotion(i = 0) {
  return {
    layout: "position" as const,
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0, transition: { ...ENTER, delay: staggerDelay(i) } },
    exit: { opacity: 0, scale: 0.98, transition: { duration: 0.16, ease: "easeIn" as const } },
    transition: { layout: { duration: 0.25, ease: EASE_OUT } },
  };
}

type DivProps = HTMLMotionProps<"div">;

/** Fades in and rises slightly when it mounts (for content that arrives after a fetch or an action). */
export function FadeIn({ delay = 0, y = 8, ...rest }: DivProps & { delay?: number; y?: number }) {
  return <m.div initial={{ opacity: 0, y }} animate={{ opacity: 1, y: 0 }} transition={{ ...ENTER, delay }} {...rest} />;
}

const REVEAL_TAGS = { div: m.div, li: m.li, section: m.section } as const;

/**
 * Fades in and rises when scrolled into view, once. Marked `data-reveal` so the landing page's <noscript>
 * style can show it without JavaScript.
 */
export function Reveal({
  as = "div",
  delay = 0,
  y = 16,
  ...rest
}: DivProps & { as?: keyof typeof REVEAL_TAGS; delay?: number; y?: number }) {
  const Tag = REVEAL_TAGS[as] as typeof m.div;
  return (
    <Tag
      data-reveal=""
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.45, ease: EASE_OUT, delay }}
      {...rest}
    />
  );
}

const defaultFormat = (n: number) => Math.round(n).toLocaleString();
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/**
 * Tween from `from` to `to` over `seconds` on animation frames; returns a stop function. A few lines here instead of
 * motion's `animate()`, which would add about 28 KB (gzip) to the first load because it cannot be lazy-loaded.
 */
function tween(from: number, to: number, seconds: number, onUpdate: (v: number) => void): () => void {
  const start = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    const t = Math.min(1, (now - start) / (seconds * 1000));
    onUpdate(from + (to - from) * easeOutCubic(t));
    if (t < 1) frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

/**
 * A number that counts up from 0 (or from its previous value) the first time it is on screen. Screen readers
 * get only the final value; the moving digits are hidden from them.
 */
export function CountUp({
  value,
  format = defaultFormat,
  duration = 0.8,
  className,
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  const reduce = useReducedMotion();
  const inView = useInView(ref, { once: true });
  // The format function is often an inline arrow; keep the latest one without restarting the animation.
  const formatRef = useRef(format);
  useEffect(() => {
    formatRef.current = format;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) {
      el.textContent = formatRef.current(value);
      from.current = value;
      return;
    }
    if (!inView) return;
    const stop = tween(from.current, value, duration, (v) => {
      el.textContent = formatRef.current(v);
    });
    from.current = value;
    return stop;
  }, [value, inView, reduce, duration]);

  return (
    <span className={className}>
      <span ref={ref} aria-hidden="true">
        {format(reduce ? value : 0)}
      </span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

/** A bar fill (set its width in percent) that grows from the left when it mounts. */
export function GrowBar({ pct, className, delay = 0 }: { pct: number; className?: string; delay?: number }) {
  return (
    <m.div
      className={cn("origin-left", className)}
      style={{ width: `${pct}%` }}
      initial={{ scaleX: 0 }}
      animate={{ scaleX: 1 }}
      transition={{ duration: 0.6, ease: EASE_OUT, delay }}
    />
  );
}

/**
 * The value arc of a ring meter: draws from the start to `length` (of `circumference`) on mount. Without
 * motion (reduce setting) it is drawn at once.
 */
export function RingArc({
  length,
  circumference,
  ...circle
}: { length: number; circumference: number } & Pick<
  SVGProps<SVGCircleElement>,
  "cx" | "cy" | "r" | "strokeWidth" | "className"
>) {
  const reduce = useReducedMotion();
  return (
    <m.circle
      {...circle}
      fill="none"
      strokeLinecap="round"
      strokeDasharray={`${length} ${circumference}`}
      initial={reduce ? false : { strokeDashoffset: length }}
      animate={{ strokeDashoffset: 0 }}
      transition={{ duration: 0.7, ease: EASE_OUT }}
    />
  );
}
