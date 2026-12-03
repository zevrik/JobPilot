import { z } from "zod";

const ClientEnvSchema = z.object({
  NEXT_PUBLIC_FIREBASE_API_KEY: z.string().min(1),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: z.string().min(1),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: z.string().min(1),
  NEXT_PUBLIC_FIREBASE_APP_ID: z.string().min(1),
});

const ServerEnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
  FIREBASE_SERVICE_ACCOUNT_BASE64: z.string().optional(),
  FIREBASE_AUTH_EMULATOR_HOST: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: z.string().min(1),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().min(1).optional(),
  GEMINI_FALLBACK_MODEL: z.string().min(1).optional(),
  LLM_MODE: z.enum(["mock", "live"]).default("mock"),
  LLM_DAILY_BUDGET: z.coerce.number().int().min(0).default(150),
  LLM_USER_DAILY_LIMIT: z.coerce.number().int().min(0).default(20),
});

export type ClientEnv = z.infer<typeof ClientEnvSchema>;
export type ServerEnv = z.infer<typeof ServerEnvSchema>;

/** Read and validate public Firebase Web SDK environment variables. */
export function getClientEnv(): ClientEnv {
  return ClientEnvSchema.parse({
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  });
}

/** Read and validate server-only environment variables. */
export function getServerEnv(): ServerEnv {
  if (typeof window !== "undefined") {
    throw new Error("getServerEnv() must never be called from browser code.");
  }
  const parsed = ServerEnvSchema.parse({
    DATABASE_URL: process.env.DATABASE_URL,
    FIREBASE_SERVICE_ACCOUNT_BASE64: process.env.FIREBASE_SERVICE_ACCOUNT_BASE64,
    FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY || undefined,
    GEMINI_MODEL: process.env.GEMINI_MODEL || undefined,
    GEMINI_FALLBACK_MODEL: process.env.GEMINI_FALLBACK_MODEL || undefined,
    LLM_MODE: process.env.LLM_MODE || undefined,
    LLM_DAILY_BUDGET: process.env.LLM_DAILY_BUDGET || undefined,
    LLM_USER_DAILY_LIMIT: process.env.LLM_USER_DAILY_LIMIT || undefined,
  });
  if (!parsed.FIREBASE_SERVICE_ACCOUNT_BASE64 && !parsed.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error(
      "Either FIREBASE_SERVICE_ACCOUNT_BASE64 or FIREBASE_AUTH_EMULATOR_HOST must be set.",
    );
  }
  if (parsed.LLM_MODE === "live" && (!parsed.GEMINI_API_KEY || !parsed.GEMINI_MODEL)) {
    throw new Error("GEMINI_API_KEY and GEMINI_MODEL must be set when LLM_MODE=live.");
  }
  return parsed;
}
