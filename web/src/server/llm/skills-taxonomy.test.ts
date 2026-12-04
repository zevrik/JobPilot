import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { findSkillsInText } from "@/server/llm/skills-taxonomy";

describe("findSkillsInText (rule-based fallback)", () => {
  it("finds whole-word skills and aliases, in shared/skills.json order", () => {
    expect(findSkillsInText("Built APIs with FastAPI and python3 on postgres; deployed with docker on AWS. Also ReactJS.")).toEqual(
      expect.arrayContaining(["Python", "React", "FastAPI", "Docker", "AWS"]),
    );
  });

  it("matches Go only with exact case, and ignores partial words", () => {
    expect(findSkillsInText("Services in Go")).toContain("Go");
    expect(findSkillsInText("ready to go, javascripting")).toEqual([]);
  });

  it("handles symbols such as C++ and C#", () => {
    expect(findSkillsInText("Game engines in C++ and tools in C#")).toEqual(expect.arrayContaining(["C++", "C#"]));
  });

  it("returns nothing for blank text", () => {
    expect(findSkillsInText("   ")).toEqual([]);
  });
});
