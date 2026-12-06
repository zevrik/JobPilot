"use client";

import { LazyMotion, MotionConfig } from "motion/react";
import type { ReactNode } from "react";

const loadFeatures = () => import("./features").then((mod) => mod.default);

/**
 * App-wide motion setup. `LazyMotion` keeps the animation code out of the first bundle (it loads after
 * hydration); `strict` makes a stray full `motion.*` component an error so only the light `m.*` ones are used.
 * `reducedMotion="user"`: with the system "reduce motion" setting, movement and layout animations are
 * skipped and only short fades remain.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={loadFeatures} strict>
        {children}
      </LazyMotion>
    </MotionConfig>
  );
}
