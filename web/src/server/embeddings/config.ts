/**
 * Embedding settings shared with the pipeline. The source of truth is shared/embedding.json; a unit test checks this
 * copy against it (the web build does not read files outside web/ at runtime).
 */
export const EMBEDDING = {
  model: "gemini-embedding-001",
  dimensions: 768,
  textVersion: "job-v1",
  maxChars: 2000,
  summaryChars: 500,
  requirementHeadings: [
    "requirements",
    "qualifications",
    "what you'll need",
    "what you will need",
    "what you'll bring",
    "what you bring",
    "what we're looking for",
    "what we are looking for",
    "about you",
    "who you are",
    "your profile",
    "must have",
    "skills and experience",
  ],
} as const;

/** Model id stored with mock vectors, so they are never compared with Gemini vectors. */
export const MOCK_EMBEDDING_MODEL = "mock-embedding";

/** Version of the profile text (buildProfileText); part of the cache key. */
export const PROFILE_TEXT_VERSION = "profile-v1";

/**
 * Cosine similarity mapped to the 0-100 meaning score: at or below LOW is 0, at or above HIGH is 100. Chosen from
 * gemini-embedding-001 similarities between profiles and jobs (an unrelated job lands near 0.55, a close one above
 * 0.8). Only the ordering matters for the report card's accuracy measure; these make the number readable.
 */
export const MEANING_COSINE_LOW = 0.55;
export const MEANING_COSINE_HIGH = 0.85;
