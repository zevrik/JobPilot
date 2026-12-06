import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const { mockVerify, mockQuery } = vi.hoisted(() => ({ mockVerify: vi.fn(), mockQuery: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({
  getServerEnv: () => ({ NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-test", FIREBASE_SERVICE_ACCOUNT_BASE64: undefined }),
}));
vi.mock("firebase-admin/app", () => ({
  getApps: () => [],
  getApp: vi.fn(),
  initializeApp: vi.fn(() => ({ name: "fake" })),
  cert: vi.fn(),
}));
// Fake verifier: no network, no real Firebase project.
vi.mock("firebase-admin/auth", () => ({ getAuth: () => ({ verifyIdToken: mockVerify }) }));
vi.mock("@/server/db", () => ({ query: mockQuery }));

import { BadRequestError, handleApiError } from "@/server/api-response";
import { AuthError, forgetCachedUser, requireUser } from "@/server/auth";

const USER_ROW = {
  id: "11111111-1111-4111-8111-111111111111",
  firebase_uid: "uid-1",
  email: "a@example.com",
  display_name: "Ada",
};

function req(authorization?: string) {
  return new Request("http://localhost/api/me", {
    headers: authorization === undefined ? {} : { authorization },
  });
}

beforeEach(() => {
  mockVerify.mockReset();
  mockQuery.mockReset();
});

describe("requireUser", () => {
  it.each([
    [undefined, "Missing Authorization header"],
    ["Basic abc", "Invalid Authorization header format"],
    ["Bearer    ", "Invalid Authorization header format"],
  ])("rejects header %j without calling the verifier", async (header, message) => {
    await expect(requireUser(req(header))).rejects.toThrow(message);
    expect(mockVerify).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("returns 401 AuthError when the token does not verify", async () => {
    mockVerify.mockRejectedValue(new Error("expired"));
    const err = await requireUser(req("Bearer bad-token")).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuthError);
    expect((err as AuthError).status).toBe(401);
    expect((err as AuthError).message).toBe("Invalid or expired ID token");
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("upserts the verified uid and returns the DB user", async () => {
    mockVerify.mockResolvedValue({ uid: "uid-1", email: "a@example.com", name: "Ada" });
    mockQuery.mockImplementation(async (_sql: string, _params: unknown[], schema: z.ZodType) => [schema.parse(USER_ROW)]);
    const user = await requireUser(req("bearer good-token"));
    expect(mockVerify).toHaveBeenCalledWith("good-token");
    expect(mockQuery.mock.calls[0][1]).toEqual(["uid-1", "a@example.com", "Ada"]);
    expect(mockQuery.mock.calls[0][0]).toMatch(/ON CONFLICT \(firebase_uid\)/);
    expect(user).toEqual({ id: USER_ROW.id, firebaseUid: "uid-1", email: "a@example.com", displayName: "Ada" });
  });

  it("passes null for missing email/name claims", async () => {
    mockVerify.mockResolvedValue({ uid: "uid-2" });
    mockQuery.mockResolvedValue([{ ...USER_ROW, firebase_uid: "uid-2", email: null, display_name: null }]);
    await requireUser(req("Bearer t"));
    expect(mockQuery.mock.calls[0][1]).toEqual(["uid-2", null, null]);
  });

  it("reuses the users row for a minute, and upserts again for a new email, after forgetting, or after expiry", async () => {
    vi.useFakeTimers();
    try {
      const row = { ...USER_ROW, firebase_uid: "uid-cache" };
      mockVerify.mockResolvedValue({ uid: "uid-cache", email: "a@example.com", name: "Ada" });
      mockQuery.mockImplementation(async (_sql: string, _params: unknown[], schema: z.ZodType) => [schema.parse(row)]);
      const first = await requireUser(req("Bearer t"));
      expect(await requireUser(req("Bearer t"))).toEqual(first);
      // A token without the claims still matches the cached row.
      mockVerify.mockResolvedValue({ uid: "uid-cache" });
      await requireUser(req("Bearer t"));
      expect(mockQuery).toHaveBeenCalledTimes(1);

      mockVerify.mockResolvedValue({ uid: "uid-cache", email: "new@example.com", name: "Ada" });
      await requireUser(req("Bearer t"));
      expect(mockQuery).toHaveBeenCalledTimes(2);

      forgetCachedUser("uid-cache");
      await requireUser(req("Bearer t"));
      expect(mockQuery).toHaveBeenCalledTimes(3);

      vi.advanceTimersByTime(61_000);
      await requireUser(req("Bearer t"));
      expect(mockQuery).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails loudly if the upsert returns no row", async () => {
    mockVerify.mockResolvedValue({ uid: "uid-3" });
    mockQuery.mockResolvedValue([]);
    await expect(requireUser(req("Bearer t"))).rejects.toThrow("Failed to upsert authenticated user");
  });
});

describe("handleApiError", () => {
  async function body(res: NextResponse) {
    return { status: res.status, json: await res.json() };
  }

  it("maps auth, bad request, validation, and unknown errors", async () => {
    expect(await body(handleApiError(new AuthError(), "x"))).toEqual({
      status: 401,
      json: { error: { code: "UNAUTHORIZED", message: "Authentication required" } },
    });
    expect(await body(handleApiError(new BadRequestError("nope"), "x"))).toEqual({
      status: 400,
      json: { error: { code: "BAD_REQUEST", message: "nope" } },
    });
    const zodErr = z.object({ rawText: z.string() }).safeParse({}).error;
    const v = await body(handleApiError(zodErr, "x"));
    expect(v.status).toBe(400);
    expect(v.json.error.code).toBe("VALIDATION_ERROR");
    expect(v.json.error.message).toMatch(/^rawText: /);
    // Unknown errors never leak their message.
    expect(await body(handleApiError(new Error("db password is hunter2"), "Failed to load"))).toEqual({
      status: 500,
      json: { error: { code: "INTERNAL_ERROR", message: "Failed to load" } },
    });
  });
});
