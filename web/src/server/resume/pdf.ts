import "server-only";

import { extractText, getDocumentProxy } from "unpdf";

/** Vercel rejects request bodies over 4.5 MB; stay under it. */
export const MAX_PDF_BYTES = 4 * 1024 * 1024;
export const MAX_PDF_PAGES = 10;
/** Same cap as pasted resume text (user_profiles.resume_text via PUT /api/profile). */
export const MAX_RESUME_CHARS = 20_000;
/** Fewer characters than this almost always means a scanned (image-only) PDF. */
export const MIN_RESUME_CHARS = 200;

export class ResumeFileError extends Error {
  readonly status = 422;
  readonly code = "RESUME_FILE";
}

/** Tidies extracted text: trims each line, drops runs of blank lines, caps the length. */
export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_RESUME_CHARS);
}

/**
 * Validates an uploaded resume PDF and returns its text. The file itself is never stored:
 * only the extracted text is saved, exactly like pasted resume text.
 */
export async function extractResumePdf(bytes: Uint8Array): Promise<{ text: string; pages: number }> {
  if (bytes.byteLength === 0) throw new ResumeFileError("The file is empty.");
  if (bytes.byteLength > MAX_PDF_BYTES) throw new ResumeFileError("The PDF is larger than 4 MB.");
  const header = new TextDecoder().decode(bytes.subarray(0, 1024));
  if (!header.includes("%PDF-")) throw new ResumeFileError("This file is not a PDF.");

  let pdf;
  try {
    pdf = await getDocumentProxy(bytes);
  } catch {
    throw new ResumeFileError("This PDF could not be read. It may be damaged or password-protected.");
  }
  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new ResumeFileError(`The PDF has ${pdf.numPages} pages; a resume should have at most ${MAX_PDF_PAGES}.`);
    }
    const { text } = await extractText(pdf, { mergePages: true });
    const cleaned = cleanExtractedText(text);
    if (cleaned.length < MIN_RESUME_CHARS) {
      throw new ResumeFileError(
        "No readable text was found in this PDF. If it is a scanned image, export it from your editor as a text PDF, or paste the text on the Profile page.",
      );
    }
    return { text: cleaned, pages: pdf.numPages };
  } finally {
    // Release the worker transport (PDFDocumentLoadingTask.destroy) so serverless memory is freed.
    await pdf.loadingTask.destroy().catch(() => {});
  }
}
