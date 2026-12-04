import { describe, expect, it } from "vitest";

import { composeDigest, DIGEST_MAX_JOBS, digestSubject, escapeHtml, safeHttpUrl, type DigestJob } from "./compose";

const job = (over: Partial<DigestJob> = {}): DigestJob => ({
  title: "Backend Engineer",
  company: "Acme",
  location: "Berlin",
  isRemote: false,
  score: 81.4,
  salaryMin: 90000,
  salaryMax: 120000,
  currency: "EUR",
  applyUrl: "https://boards.example.com/acme/1",
  ...over,
});

const base = { appUrl: "https://jobpilot.test", unsubscribeUrl: "https://jobpilot.test/digest/unsubscribe?token=t1" };

describe("escapeHtml / safeHttpUrl", () => {
  it("escapes the five HTML special characters", () => {
    expect(escapeHtml(`<a href="x">Tom & Jerry's</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;");
  });

  it("accepts only http(s) links", () => {
    expect(safeHttpUrl("https://a.example/x?y=1")).toBe("https://a.example/x?y=1");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,hi")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
  });
});

describe("composeDigest", () => {
  it("lists each job with company, place, salary, fit and link, in HTML and text", () => {
    const email = composeDigest({ ...base, jobs: [job(), job({ title: "Data Engineer", isRemote: true, location: null, salaryMin: null, salaryMax: null })], name: "Ada Lovelace" });
    expect(email.subject).toBe("2 new jobs that fit you this week");
    expect(email.text).toContain("Hi Ada,");
    expect(email.text).toContain("1. Backend Engineer at Acme (fit 81/100)");
    expect(email.text).toContain("Berlin · €90k–€120k");
    expect(email.text).toContain("2. Data Engineer at Acme (fit 81/100)\n   Remote\n");
    expect(email.text).toContain("https://boards.example.com/acme/1");
    expect(email.html).toContain('href="https://boards.example.com/acme/1"');
    expect(email.html).toContain("Fit <strong");
    expect(email.html).toContain('href="https://jobpilot.test/app/matches"');
  });

  it("always includes the unsubscribe and settings links", () => {
    const email = composeDigest({ ...base, jobs: [job()] });
    expect(email.subject).toBe("1 new job that fits you this week");
    expect(email.text).toContain("Hi,\n");
    expect(email.text).toContain(`Stop these emails: ${base.unsubscribeUrl}`);
    expect(email.html).toContain(`href="${base.unsubscribeUrl}"`);
    expect(email.html).toContain('href="https://jobpilot.test/app/settings"');
  });

  it("escapes posting text and drops unsafe links", () => {
    const email = composeDigest({
      ...base,
      jobs: [job({ title: `<img src=x onerror=alert(1)>`, company: `"Evil" & Co`, applyUrl: "javascript:alert(1)" })],
    });
    expect(email.html).not.toContain("<img");
    expect(email.html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(email.html).toContain("&quot;Evil&quot; &amp; Co");
    expect(email.html).not.toContain("javascript:");
    expect(email.text).not.toContain("javascript:");
  });

  it(`shows at most ${DIGEST_MAX_JOBS} jobs`, () => {
    const email = composeDigest({ ...base, jobs: Array.from({ length: 8 }, (_, i) => job({ title: `Role ${i}` })) });
    expect(email.subject).toBe(digestSubject(DIGEST_MAX_JOBS));
    expect(email.text).toContain("Role 4");
    expect(email.text).not.toContain("Role 5");
  });
});
