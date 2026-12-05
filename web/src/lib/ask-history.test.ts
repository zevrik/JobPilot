import { describe, expect, it } from "vitest";

import { ASK_STORE_PREFIX, clearAskHistory } from "./ask-history";

/** A minimal in-memory Storage. */
function memoryStorage(entries: Record<string, string>): Storage {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

describe("clearAskHistory", () => {
  it("removes every user's Ask JobPilot conversation and nothing else", () => {
    const storage = memoryStorage({
      [`${ASK_STORE_PREFIX}user-a`]: "[]",
      [`${ASK_STORE_PREFIX}user-b`]: "[]",
      "jobpilot.ask.v0:old": "[]",
      "jobpilot.theme": "dark",
      other: "x",
    });
    clearAskHistory(storage);
    expect([...Array(storage.length).keys()].map((i) => storage.key(i))).toEqual(["jobpilot.theme", "other"]);
  });

  it("uses this tab's sessionStorage by default, and does nothing when it is missing or blocked", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    const restore = () =>
      original ? Object.defineProperty(globalThis, "sessionStorage", original) : Reflect.deleteProperty(globalThis, "sessionStorage");
    try {
      const tab = memoryStorage({ [`${ASK_STORE_PREFIX}u`]: "[]", keep: "1" });
      Object.defineProperty(globalThis, "sessionStorage", { value: tab, configurable: true });
      clearAskHistory();
      expect(tab).toHaveLength(1);

      Object.defineProperty(globalThis, "sessionStorage", { value: undefined, configurable: true });
      expect(() => clearAskHistory()).not.toThrow();

      Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true,
        get() {
          throw new Error("SecurityError: storage is blocked");
        },
      });
      expect(() => clearAskHistory()).not.toThrow();
    } finally {
      restore();
    }
  });
});
