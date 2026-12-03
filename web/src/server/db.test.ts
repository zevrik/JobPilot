import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getPool } from "@/server/db";

describe("pg pool resilience", () => {
  process.env.DATABASE_URL = "postgresql://user:pass@127.0.0.1:1/never-connected";
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "localhost:9099";
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "demo-jobpilot";
  process.env.LLM_MODE = "mock";

  afterAll(async () => {
    await getPool().end();
  });

  it("survives an idle-client socket reset instead of crashing the process", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const pool = getPool();
    expect(pool.listenerCount("error")).toBeGreaterThan(0);
    // Without a listener, EventEmitter throws on 'error' (Node's uncaughtException path).
    expect(() => pool.emit("error", new Error("read ECONNRESET"))).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("ECONNRESET"));
    warn.mockRestore();
  });

  it("returns one shared pool", () => {
    expect(getPool()).toBe(getPool());
  });
});
