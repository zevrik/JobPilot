/**
 * Splits streamed text into complete lines (NDJSON: one JSON value per line). A partial last line is kept until
 * the next chunk completes it; `flush` returns whatever is left when the stream ends.
 */
export function createLineSplitter() {
  let buffer = "";
  return {
    push(chunk: string): string[] {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      return lines.map((line) => line.trim()).filter(Boolean);
    },
    flush(): string[] {
      const rest = buffer.trim();
      buffer = "";
      return rest ? [rest] : [];
    },
  };
}
