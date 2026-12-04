import { describe, expect, it } from "vitest";

import {
  DEFAULT_FILTERS,
  filtersToQuery,
  hasActiveFilters,
  parseFilters,
  searchPatterns,
  searchTerms,
} from "./match-filters";

const params = (qs: string) => new URLSearchParams(qs);

describe("parseFilters", () => {
  it("returns the defaults for an empty query", () => {
    expect(parseFilters(params(""))).toEqual(DEFAULT_FILTERS);
  });

  it("reads every filter", () => {
    expect(parseFilters(params("q=react%20remote&remote=1&salary=1&min=70&sort=newest"))).toEqual({
      q: "react remote",
      remote: true,
      salary: true,
      minScore: 70,
      sort: "newest",
    });
  });

  it("ignores invalid values", () => {
    expect(parseFilters(params("remote=yes&salary=true&min=65&sort=random"))).toEqual(DEFAULT_FILTERS);
    expect(parseFilters(params(`q=${"a".repeat(300)}`)).q).toHaveLength(100);
  });
});

describe("filtersToQuery", () => {
  it("is empty for the default view and page 1", () => {
    expect(filtersToQuery(DEFAULT_FILTERS)).toBe("");
    expect(hasActiveFilters(DEFAULT_FILTERS)).toBe(false);
  });

  it("round-trips through parseFilters and keeps the page", () => {
    const f = { q: "go  ", remote: true, salary: false, minScore: 60, sort: "newest" as const };
    const qs = filtersToQuery(f, 3);
    expect(qs).toBe("q=go&remote=1&min=60&sort=newest&page=3");
    expect(parseFilters(params(qs))).toEqual({ ...f, q: "go" });
    expect(hasActiveFilters(f)).toBe(true);
  });

  it("treats whitespace-only search as no search", () => {
    expect(hasActiveFilters({ ...DEFAULT_FILTERS, q: "   " })).toBe(false);
  });
});

describe("searchTerms / searchPatterns", () => {
  it("splits, lower-cases, trims punctuation and de-duplicates", () => {
    expect(searchTerms("  React, react  Node.js (remote) ")).toEqual(["react", "node.js", "remote"]);
  });

  it("keeps C++, C# and .NET intact", () => {
    expect(searchTerms("C++ C# .NET")).toEqual(["c++", "c#", ".net"]);
  });

  it("caps the number of words", () => {
    expect(searchTerms("a b c d e f g h")).toHaveLength(6);
  });

  it("escapes LIKE wildcards so they match literally", () => {
    expect(searchPatterns("50%off node_js a\\b")).toEqual(["%50\\%off%", "%node\\_js%", "%a\\\\b%"]);
  });

  it("returns no patterns for empty or punctuation-only input", () => {
    expect(searchPatterns("")).toEqual([]);
    expect(searchPatterns(" , ; ")).toEqual([]);
  });
});
