import { describe, expect, it } from "vitest";

import { createLineSplitter } from "./ndjson";

describe("createLineSplitter", () => {
  it("returns complete lines and keeps a partial line for the next chunk", () => {
    const lines = createLineSplitter();
    expect(lines.push('{"a":1}\n{"b"')).toEqual(['{"a":1}']);
    expect(lines.push(':2}\n\n{"c":3}\r\n')).toEqual(['{"b":2}', '{"c":3}']);
    expect(lines.flush()).toEqual([]);
  });

  it("flushes a last line that has no newline", () => {
    const lines = createLineSplitter();
    expect(lines.push('{"done":tr')).toEqual([]);
    expect(lines.push("ue}")).toEqual([]);
    expect(lines.flush()).toEqual(['{"done":true}']);
    expect(lines.flush()).toEqual([]);
  });
});
