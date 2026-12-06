import "server-only";

import { z } from "zod";

import { deleteFirebaseUser, forgetCachedUser, type AuthenticatedUser } from "@/server/auth";
import { query } from "@/server/db";

const loose = z.looseObject({});

/**
 * Everything JobPilot stores about one user, as plain JSON ("Download my data").
 * Shared job postings are referenced by title, company and link; cached AI responses are keyed by a
 * hash of their input and are not linked to any account, so there is nothing per-user to export there.
 */
export async function exportUserData(user: AuthenticatedUser) {
  const [account, preferences, profile, resumes, matches, tailorings, interviewPreps, suggestionDecisions, aiUsage] = await Promise.all([
    query(
      "SELECT email, display_name, created_at, digest_enabled AS weekly_email, digest_last_sent_at AS weekly_email_last_sent_at FROM users WHERE id = $1::uuid;",
      [user.id],
      loose,
    ),
    query("SELECT raw_text, parsed, version, updated_at FROM preferences WHERE user_id = $1::uuid;", [user.id], loose),
    query(
      "SELECT skills, resume_text, active_resume_id, updated_at FROM user_profiles WHERE user_id = $1::uuid;",
      [user.id],
      loose,
    ),
    query(
      `SELECT id, name, resume_text, extracted_skills, selected_skills, score_role, score_result, scored_at, created_at, updated_at
       FROM resumes WHERE user_id = $1::uuid ORDER BY created_at;`,
      [user.id],
      loose,
    ),
    query(
      `SELECT j.title, c.name AS company, j.apply_url, m.status, m.score, m.score_breakdown, m.meaning_score, m.filtered_out,
              m.filter_reason, m.explanation, m.notes, m.applied_at, m.created_at, m.updated_at
       FROM matches m
       JOIN jobs j ON j.id = m.job_id
       JOIN companies c ON c.id = j.company_id
       WHERE m.user_id = $1::uuid
       ORDER BY m.score DESC, m.id;`,
      [user.id],
      loose,
    ),
    query(
      `SELECT j.title, c.name AS company, r.name AS resume, t.result, t.created_at
       FROM resume_tailorings t
       JOIN matches m ON m.id = t.match_id
       JOIN jobs j ON j.id = m.job_id
       JOIN companies c ON c.id = j.company_id
       JOIN resumes r ON r.id = t.resume_id
       WHERE t.user_id = $1::uuid
       ORDER BY t.created_at DESC;`,
      [user.id],
      loose,
    ),
    query(
      `SELECT j.title, c.name AS company, ip.result, ip.answers, ip.answers_scored, ip.created_at, ip.updated_at
       FROM interview_preps ip
       JOIN matches m ON m.id = ip.match_id
       JOIN jobs j ON j.id = m.job_id
       JOIN companies c ON c.id = j.company_id
       WHERE ip.user_id = $1::uuid
       ORDER BY ip.updated_at DESC;`,
      [user.id],
      loose,
    ),
    query(
      `SELECT kind, value, previous_value, evidence, decision, decided_at
       FROM preference_suggestions WHERE user_id = $1::uuid ORDER BY decided_at DESC, id DESC;`,
      [user.id],
      loose,
    ),
    query(
      `SELECT task, count(*)::int AS requests, max(created_at) AS last_request
       FROM llm_events WHERE user_id = $1::uuid GROUP BY task ORDER BY task;`,
      [user.id],
      loose,
    ),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    account: account[0] ?? null,
    preferences: preferences[0] ?? null,
    profile: profile[0] ?? null,
    resumes,
    matches,
    tailorings,
    interviewPreps,
    suggestionDecisions,
    aiUsage,
  };
}

/**
 * Permanently delete an account: the Firebase sign-in first (so the account cannot be used again), then the
 * users row, which cascades to preferences, profile, resumes, matches, tailorings, interview preps and suggestion decisions. AI usage counts stay without a user
 * link (llm_events.user_id is ON DELETE SET NULL) so daily budgets remain accurate.
 */
export async function deleteAccount(user: AuthenticatedUser): Promise<void> {
  await deleteFirebaseUser(user.firebaseUid);
  await query("DELETE FROM users WHERE id = $1::uuid RETURNING id;", [user.id], z.object({ id: z.string() }));
  forgetCachedUser(user.firebaseUid);
}
