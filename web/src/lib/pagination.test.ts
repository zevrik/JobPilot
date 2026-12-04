import { describe, expect, it } from "vitest";

import { clampPage, pageCount, pageSlots, parsePage } from "@/lib/pagination";

describe("parsePage", () => {
  it.each([
    [null, 1],
    [undefined, 1],
    ["", 1],
    ["1", 1],
    ["7", 7],
    ["0", 1],
    ["-2", 1],
    ["2.5", 1],
    ["abc", 1],
    ["3abc", 1],
    ["99999999999999999999", 1],
  ])("%j -> %i", (raw, expected) => {
    expect(parsePage(raw)).toBe(expected);
  });
});

describe("pageCount and clampPage", () => {
  it("rounds up and never returns 0 pages", () => {
    expect(pageCount(0, 10)).toBe(1);
    expect(pageCount(10, 10)).toBe(1);
    expect(pageCount(11, 10)).toBe(2);
    expect(pageCount(250, 10)).toBe(25);
  });

  it("keeps the page inside the available range", () => {
    expect(clampPage(5, 3)).toBe(3);
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(2, 3)).toBe(2);
    expect(clampPage(4, 0)).toBe(1);
  });
});

describe("pageSlots", () => {
  it("lists every page when there are 7 or fewer", () => {
    expect(pageSlots(1, 1)).toEqual([1]);
    expect(pageSlots(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it.each([
    [1, [1, 2, 3, 4, "gap", 25]],
    [3, [1, 2, 3, 4, "gap", 25]],
    [4, [1, 2, 3, 4, 5, "gap", 25]],
    [13, [1, "gap", 12, 13, 14, "gap", 25]],
    [22, [1, "gap", 21, 22, 23, 24, 25]],
    [25, [1, "gap", 22, 23, 24, 25]],
  ])("page %i of 25", (current, expected) => {
    expect(pageSlots(current, 25)).toEqual(expected);
  });

  it("never shows more than 7 slots and always includes first, current and last", () => {
    for (let total = 1; total <= 40; total++) {
      for (let current = 1; current <= total; current++) {
        const slots = pageSlots(current, total);
        expect(slots.length).toBeLessThanOrEqual(7);
        expect(slots).toContain(1);
        expect(slots).toContain(current);
        expect(slots).toContain(total);
      }
    }
  });
});
