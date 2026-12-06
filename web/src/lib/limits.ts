/** Size limits shared by API validation and the UI. */

/** Private notes on one match. Mirrors the CHECK constraint in db/migrations/0006_notes_and_digest.sql. */
export const NOTES_MAX = 2000;

/** Matches search text. */
export const SEARCH_MAX = 100;

/** One Ask JobPilot question. */
export const QUESTION_MIN = 3;
export const QUESTION_MAX = 500;

/** Saves, applications and dismissals needed before JobPilot looks for patterns in them. */
export const LEARN_MIN_CHOICES = 20;

/** One interview practice answer. */
export const INTERVIEW_ANSWER_MIN = 30;
export const INTERVIEW_ANSWER_MAX = 3000;
