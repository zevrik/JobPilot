import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DEFAULT_FROM, emailConfigured, EmailSendError, getEmailSender } from "./send";

const MESSAGE = {
  to: "a@example.com",
  subject: "1 new job that fits you this week",
  html: "<p>hi</p>",
  text: "hi",
  unsubscribePostUrl: "https://x.test/api/digest/unsubscribe?token=t",
  idempotencyKey: "digest-u-2026-12-07",
};

afterEach(() => vi.unstubAllEnvs());

describe("getEmailSender", () => {
  it("is disabled without RESEND_API_KEY", () => {
    vi.stubEnv("RESEND_API_KEY", "");
    expect(emailConfigured()).toBe(false);
    expect(getEmailSender(vi.fn())).toBeNull();
  });

  it("posts one email to Resend with unsubscribe headers and the idempotency key", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key-not-real");
    vi.stubEnv("DIGEST_FROM", "");
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "em_1" }), { status: 200 }));
    const send = getEmailSender(fetchImpl as unknown as typeof fetch);
    expect(emailConfigured()).toBe(true);
    await expect(send!(MESSAGE)).resolves.toEqual({ id: "em_1" });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers).toMatchObject({ authorization: "Bearer test-key-not-real", "idempotency-key": MESSAGE.idempotencyKey });
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ from: DEFAULT_FROM, to: ["a@example.com"], subject: MESSAGE.subject, text: "hi" });
    expect(body.headers).toEqual({
      "List-Unsubscribe": `<${MESSAGE.unsubscribePostUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });

  it("uses DIGEST_FROM when set", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key-not-real");
    vi.stubEnv("DIGEST_FROM", "JobPilot <digest@jobpilot.test>");
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "em_2" }), { status: 200 }));
    await getEmailSender(fetchImpl as unknown as typeof fetch)!(MESSAGE);
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).from).toBe("JobPilot <digest@jobpilot.test>");
  });

  it("throws EmailSendError with Resend's status and message on failure", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key-not-real");
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ message: "domain not verified" }), { status: 403 }));
    const err = await getEmailSender(fetchImpl as unknown as typeof fetch)!(MESSAGE).catch((e) => e);
    expect(err).toBeInstanceOf(EmailSendError);
    expect(err.status).toBe(403);
    expect(err.message).toBe("Resend returned 403: domain not verified");
  });
});
