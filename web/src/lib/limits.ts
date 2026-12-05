/** Size limits shared by API validation and the UI. */

/** Private notes on one match. Mirrors the CHECK constraint in db/migrations/0006_notes_and_digest.sql. */
export const NOTES_MAX = 2000;

/** Matches search text. */
export const SEARCH_MAX = 100;

/** One Ask JobPilot question. */
export const QUESTION_MIN = 3;
export const QUESTION_MAX = 500;
