import { NextResponse } from "next/server";
import { z } from "zod";

import { BadRequestError, handleApiError, jsonError } from "@/server/api-response";
import { requireUser } from "@/server/auth";
import { query } from "@/server/db";
import { LlmBudgetError } from "@/server/llm/budget";
import { ExplainMatchOutputSchema, ParsedPreferencesSchema } from "@/server/llm/schemas";
import { buildFallbackExplanation, explainMatch } from "@/server/llm/tasks";

const IdParamSchema = z.coerce.number().int().positive();

const MatchDetailRowSchema = z.object({
  id: z.coerce.number().int(),
  explanation: z.unknown().nullable(),
  title: z.string(),
  company_name: z.string(),
  skills: z.array(z.string()),
  description_text: z.string(),
});

const PrefRowSchema = z.object({
  parsed: ParsedPreferencesSchema,
});

const ProfileRowSchema = z.object({
  skills: z.array(z.string()),
});

/** Generate (or return cached) AI explanation + skill-gap analysis for one match. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    const matchIdParsed = IdParamSchema.safeParse(id);
    if (!matchIdParsed.success) {
      throw new BadRequestError("Match id must be a positive integer");
    }
    const matchId = matchIdParsed.data;

    const matchRows = await query(
      `
      SELECT
        m.id,
        m.explanation,
        j.title,
        c.name AS company_name,
        j.skills,
        j.description_text
      FROM matches m
      JOIN jobs j ON j.id = m.job_id
      JOIN companies c ON c.id = j.company_id
      WHERE m.id = $1::bigint AND m.user_id = $2::uuid;
      `,
      [matchId, user.id],
      MatchDetailRowSchema,
    );

    const match = matchRows[0];
    if (!match) {
      return jsonError("NOT_FOUND", "Match not found", 404);
    }

    if (match.explanation !== null) {
      const existing = ExplainMatchOutputSchema.safeParse(match.explanation);
      if (existing.success) {
        return NextResponse.json({
          data: {
            explanation: existing.data,
            fallback: false,
            cacheHit: true,
          },
        });
      }
    }

    const [prefRows, profileRows] = await Promise.all([
      query("SELECT parsed FROM preferences WHERE user_id = $1::uuid;", [user.id], PrefRowSchema),
      query("SELECT skills FROM user_profiles WHERE user_id = $1::uuid;", [user.id], ProfileRowSchema),
    ]);

    const preferences = prefRows[0]?.parsed ?? ParsedPreferencesSchema.parse({});
    const userSkills = profileRows[0]?.skills ?? [];

    let explanationData;
    let fallback = false;
    let cacheHit = false;
    let notice: string | null = null;

    try {
      const result = await explainMatch({
        preferences,
        userSkills,
        job: {
          title: match.title,
          company: match.company_name,
          skills: match.skills,
          description: match.description_text,
        },
        userId: user.id,
      });
      explanationData = result.data;
      cacheHit = result.cacheHit;
    } catch (err) {
      if (err instanceof LlmBudgetError) {
        notice = err.message;
      } else {
        notice = "AI explanation unavailable; showing rule-based analysis.";
      }
      fallback = true;
      explanationData = buildFallbackExplanation({
        preferences,
        userSkills,
        job: {
          title: match.title,
          company: match.company_name,
          skills: match.skills,
        },
      });
    }

    await query(
      "UPDATE matches SET explanation = $1::jsonb, updated_at = now() WHERE id = $2::bigint AND user_id = $3::uuid;",
      [JSON.stringify(explanationData), matchId, user.id],
      z.object({}).passthrough(),
    );

    return NextResponse.json({
      data: {
        explanation: explanationData,
        fallback,
        cacheHit,
        notice,
      },
    });
  } catch (err) {
    return handleApiError(err, "Failed to explain match");
  }
}
