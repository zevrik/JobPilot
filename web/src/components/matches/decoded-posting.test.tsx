import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { JobDecoding, MatchJob } from "@/lib/api-types";

import { DecodedPosting, SalaryBadge, SignalChips } from "./decoded-posting";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const job: MatchJob = {
  title: "Engineer",
  company: "Example",
  location: null,
  isRemote: false,
  employmentType: null,
  seniority: null,
  salaryMin: null,
  salaryMax: null,
  currency: null,
  skills: [],
  applyUrl: "https://example.com",
  postedAt: null,
  qualityScore: 100,
  flags: [],
};

describe("SalaryBadge", () => {
  it("prefers the board's salary, then the stated one, then a labelled estimate", () => {
    const decoded = {
      signals: [],
      statedSalary: { min: 45, max: 60, currency: "USD", period: "hour" as const },
      estimate: null,
    };
    expect(text(renderToStaticMarkup(<SalaryBadge job={{ ...job, salaryMin: 100000, currency: "USD", decoded }} />))).toBe("$100k+");
    expect(text(renderToStaticMarkup(<SalaryBadge job={{ ...job, decoded }} />))).toBe("$45–$60/hr");
    const estimate = { low: 110000, high: 140000, currency: "USD", n: 7 };
    expect(text(renderToStaticMarkup(<SalaryBadge job={{ ...job, decoded: { signals: [], statedSalary: null, estimate } }} />))).toBe(
      "Est. $110k–$140k , estimated from 7 similar postings that state a salary",
    );
    expect(renderToStaticMarkup(<SalaryBadge job={{ ...job, decoded: null }} />)).toBe("");
  });
});

describe("SignalChips", () => {
  it("shows the first three signals and how many more", () => {
    const signals = ["On-call", "Travel required", "Fast-paced", "Set office days"].map((label, i) => ({
      kind: `k${i}`,
      label,
      tone: "caution" as const,
    }));
    const html = renderToStaticMarkup(<SignalChips decoded={{ signals, statedSalary: null, estimate: null }} />);
    expect(text(html)).toBe("On-call Travel required Fast-paced +1 more");
    expect(html).toContain('aria-label="Signals in the posting"');
    expect(renderToStaticMarkup(<SignalChips decoded={null} />)).toBe("");
  });
});

const decoding: JobDecoding = {
  mustHave: [{ item: "5+ years of Python", quote: "5+ years of Python" }],
  niceToHave: [],
  signals: [{ kind: "on_call", label: "On-call", tone: "caution", quote: "on-call rotation" }],
  statedSalary: null,
  estimate: { low: 110000, high: 140000, currency: "USD", n: 7, basis: "same role type, level and country" },
  dropped: 2,
  model: "test",
  decodedAt: "2026-12-06T00:00:00.000Z",
};

describe("DecodedPosting", () => {
  it("shows each line with its quote, the removed count and the estimate as an estimate", () => {
    const out = text(renderToStaticMarkup(<DecodedPosting decoding={decoding} />));
    expect(out).toContain("(2 removed here)");
    expect(out).toContain("Must-haves 5+ years of Python 5+ years of Python");
    expect(out).not.toContain("Nice to have");
    expect(out).toContain("On-call on-call rotation");
    expect(out).toContain("(same role type, level and country, 7 postings) list a median of $110k–$140k a year. This is an estimate");
  });

  it("explains a missing decoding and a missing salary", () => {
    expect(text(renderToStaticMarkup(<DecodedPosting decoding={null} />))).toContain("Not decoded yet.");
    const none = text(renderToStaticMarkup(<DecodedPosting decoding={{ ...decoding, estimate: null }} />));
    expect(none).toContain("too few similar postings state one");
    const stated = text(
      renderToStaticMarkup(
        <DecodedPosting decoding={{ ...decoding, estimate: null, statedSalary: { min: 90000, max: null, currency: "CAD", period: "year", quote: "CA$90,000" } }} />,
      ),
    );
    expect(stated).toContain("C$90k stated in the posting CA$90,000");
  });
});
