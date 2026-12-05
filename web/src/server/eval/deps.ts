import { buildMockResponse } from "@/server/llm/mock";
import { EXPLAIN_MATCH_PROMPT_VERSION } from "@/server/llm/prompts/explain-match";
import { PARSE_PREFERENCES_PROMPT_VERSION } from "@/server/llm/prompts/parse-preferences";
import { ExplainMatchOutputSchema, ParsePreferencesOutputSchema } from "@/server/llm/schemas";

import { explainInput, type EvalDeps } from "./run";

export const EVAL_PROMPT_VERSIONS = {
  parsePreferences: PARSE_PREFERENCES_PROMPT_VERSION,
  explainMatch: EXPLAIN_MATCH_PROMPT_VERSION,
};

/**
 * The mock answers, checked against the same schemas as live answers, with no database or network. CI runs the
 * whole harness with these; their scores say nothing about Gemini and are never published.
 */
export function mockEvalDeps(): EvalDeps {
  return {
    mode: "mock",
    promptVersions: EVAL_PROMPT_VERSIONS,
    parse: async (text) => ({
      data: ParsePreferencesOutputSchema.parse(buildMockResponse("parsePreferences", { rawText: text })),
      model: "mock",
      cacheHit: false,
      ms: 0,
    }),
    explain: async (c) => {
      const input = explainInput(c);
      return {
        data: ExplainMatchOutputSchema.parse(buildMockResponse("explainMatch", input)),
        model: "mock",
        cacheHit: false,
        ms: 0,
      };
    },
  };
}
