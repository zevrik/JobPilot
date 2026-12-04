import { describe, expect, it } from "vitest";

import { highlightSegments } from "./highlight";

describe("highlightSegments", () => {
  it("returns the text as one plain part when nothing matches", () => {
    expect(highlightSegments("Built a CLI.", [])).toEqual([{ text: "Built a CLI.", mark: null }]);
    expect(highlightSegments("", [{ phrase: "x", mark: "keyword" }])).toEqual([]);
  });

  it("marks every occurrence, case-insensitively, on word boundaries only", () => {
    expect(highlightSegments("Go services on Google Cloud in go", [{ phrase: "Go", mark: "keyword" }])).toEqual([
      { text: "Go", mark: "keyword" },
      { text: " services on Google Cloud in ", mark: null },
      { text: "go", mark: "keyword" },
    ]);
  });

  it("lets a fact-check flag win over an overlapping job keyword, and skips empty phrases", () => {
    const segments = highlightSegments("Used Kafka Streams on PostgreSQL.", [
      { phrase: "Kafka Streams", mark: "keyword" },
      { phrase: "Kafka", mark: "nowhere" },
      { phrase: "PostgreSQL", mark: "elsewhere" },
      { phrase: "  ", mark: "nowhere" },
    ]);
    expect(segments).toEqual([
      { text: "Used ", mark: null },
      { text: "Kafka", mark: "nowhere" },
      { text: " Streams", mark: "keyword" },
      { text: " on ", mark: null },
      { text: "PostgreSQL", mark: "elsewhere" },
      { text: ".", mark: null },
    ]);
  });

  it("matches phrases that start or end with symbols, such as C++ or 38%", () => {
    expect(highlightSegments("C++ cut latency 38%.", [{ phrase: "C++", mark: "keyword" }, { phrase: "38%", mark: "nowhere" }])).toEqual([
      { text: "C++", mark: "keyword" },
      { text: " cut latency ", mark: null },
      { text: "38%", mark: "nowhere" },
      { text: ".", mark: null },
    ]);
  });
});
