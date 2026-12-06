import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ScoreRing } from "@/components/matches/score-visuals";

import { CountUp, listItemMotion, staggerDelay } from "./primitives";

describe("staggerDelay", () => {
  it("spaces items 40 ms apart and stops adding delay after 8 items", () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(3)).toBeCloseTo(0.12);
    expect(staggerDelay(8)).toBeCloseTo(0.32);
    expect(staggerDelay(50)).toBeCloseTo(0.32);
    expect(staggerDelay(-2)).toBe(0);
  });

  it("takes a custom step", () => {
    expect(staggerDelay(2, 0.06)).toBeCloseTo(0.12);
  });
});

describe("listItemMotion", () => {
  it("fades up with the item's stagger and fades out on exit", () => {
    const props = listItemMotion(2);
    expect(props.layout).toBe("position");
    expect(props.initial).toEqual({ opacity: 0, y: 8 });
    expect(props.animate.transition.delay).toBeCloseTo(0.08);
    expect(props.exit.opacity).toBe(0);
  });
});

describe("CountUp", () => {
  it("gives screen readers the final value and hides the moving digits", () => {
    const html = renderToStaticMarkup(<CountUp value={6566} />);
    expect(html).toContain('<span aria-hidden="true">0</span>');
    expect(html).toContain('<span class="sr-only">6,566</span>');
  });

  it("uses a custom format", () => {
    const html = renderToStaticMarkup(<CountUp value={42} format={(n) => `${Math.round(n)}%`} />);
    expect(html).toContain('<span class="sr-only">42%</span>');
  });
});

describe("ScoreRing", () => {
  it("keeps the value in the accessible label and draws the arc for the score", () => {
    const html = renderToStaticMarkup(<ScoreRing score={75} size={56} />);
    expect(html).toContain('aria-label="Fit score 75 out of 100"');
    const c = 2 * Math.PI * 25;
    expect(html).toContain(`stroke-dasharray="${0.75 * c} ${c}"`);
  });

  it("clamps scores outside 0-100", () => {
    expect(renderToStaticMarkup(<ScoreRing score={140} />)).toContain('aria-label="Fit score 100 out of 100"');
  });
});
