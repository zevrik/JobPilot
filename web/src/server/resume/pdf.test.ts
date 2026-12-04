import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { cleanExtractedText, extractResumePdf, MAX_PDF_BYTES, MAX_RESUME_CHARS } from "@/server/resume/pdf";

const fixture = (name: string) => new Uint8Array(readFileSync(path.join(__dirname, "__fixtures__", name)));

describe("extractResumePdf", () => {
  it("extracts the text of a real PDF, keeping one line per resume line", async () => {
    const { text, pages } = await extractResumePdf(fixture("sample-resume.pdf"));
    expect(pages).toBe(1);
    expect(text.split("\n")).toContain("EXPERIENCE");
    expect(text).toContain("Built a FastAPI service on PostgreSQL that handles 1,200 requests per second.");
    expect(text).toContain("Python, FastAPI, PostgreSQL, SQL, Redis, Docker, Kubernetes, AWS, TypeScript, React, Git");
  });

  it("rejects a PDF without text (scanned image)", async () => {
    await expect(extractResumePdf(fixture("no-text.pdf"))).rejects.toThrow(/No readable text/);
  });

  it.each([
    ["empty file", new Uint8Array(), /empty/],
    ["not a PDF", new TextEncoder().encode("hello, I am a text file"), /not a PDF/],
    ["too large", new Uint8Array(MAX_PDF_BYTES + 1), /larger than 4 MB/],
    ["damaged PDF", new TextEncoder().encode("%PDF-1.7\nthis is not really a pdf"), /could not be read/],
  ])("rejects %s", async (_name, bytes, message) => {
    await expect(extractResumePdf(bytes)).rejects.toMatchObject({ status: 422, code: "RESUME_FILE", message: expect.stringMatching(message) });
  });
});

describe("cleanExtractedText", () => {
  it("trims lines, collapses spaces and blank runs, and caps the length", () => {
    expect(cleanExtractedText("  a \t b  \n\n\n\n c \u0000")).toBe("a b\n\nc");
    expect(cleanExtractedText("x".repeat(MAX_RESUME_CHARS + 50))).toHaveLength(MAX_RESUME_CHARS);
  });
});
