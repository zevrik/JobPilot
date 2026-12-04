export type HighlightMark = "keyword" | "elsewhere" | "nowhere";

export interface HighlightSegment {
  text: string;
  mark: HighlightMark | null;
}

const PRIORITY: Record<HighlightMark, number> = { keyword: 1, elsewhere: 2, nowhere: 3 };
const WORD_CHAR = /[A-Za-z0-9]/;

/**
 * Splits text into plain and highlighted parts. Phrases match case-insensitively on word boundaries
 * ("Go" does not match "Google"); where phrases overlap, a fact-check flag wins over a job keyword.
 */
export function highlightSegments(text: string, phrases: { phrase: string; mark: HighlightMark }[]): HighlightSegment[] {
  const owner: (HighlightMark | null)[] = Array.from({ length: text.length }, () => null);
  const lower = text.toLowerCase();
  for (const { phrase, mark } of phrases) {
    const needle = phrase.trim().toLowerCase();
    if (!needle) continue;
    for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, at + 1)) {
      const end = at + needle.length;
      const startsWord = !WORD_CHAR.test(needle[0]) || at === 0 || !WORD_CHAR.test(text[at - 1]);
      const endsWord = !WORD_CHAR.test(needle[needle.length - 1]) || end === text.length || !WORD_CHAR.test(text[end]);
      if (!startsWord || !endsWord) continue;
      for (let i = at; i < end; i++) {
        const current = owner[i];
        if (current === null || PRIORITY[mark] > PRIORITY[current]) owner[i] = mark;
      }
    }
  }
  const segments: HighlightSegment[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = segments[segments.length - 1];
    if (last && last.mark === owner[i]) last.text += text[i];
    else segments.push({ text: text[i], mark: owner[i] });
  }
  return segments;
}
