import "server-only";

/**
 * Sends one email through Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email) with plain
 * fetch, so no SDK dependency. Disabled (null sender) until RESEND_API_KEY is set.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** One-click unsubscribe endpoint (RFC 8058), sent as List-Unsubscribe. */
  unsubscribePostUrl: string;
  /** Same key within 24 hours never sends twice (Resend idempotency). */
  idempotencyKey: string;
}

export type EmailSender = (message: EmailMessage) => Promise<{ id: string }>;

/** Default sender: Resend's shared test address, which only delivers to the Resend account's own email. */
export const DEFAULT_FROM = "JobPilot <onboarding@resend.dev>";

export class EmailSendError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "EmailSendError";
  }
}

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

/** The Resend sender, or null when RESEND_API_KEY is not set. */
export function getEmailSender(fetchImpl: typeof fetch = fetch): EmailSender | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;
  const from = process.env.DIGEST_FROM?.trim() || DEFAULT_FROM;

  return async (message) => {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        "idempotency-key": message.idempotencyKey,
      },
      body: JSON.stringify({
        from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        headers: {
          "List-Unsubscribe": `<${message.unsubscribePostUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
    if (!res.ok || !body?.id) {
      throw new EmailSendError(`Resend returned ${res.status}: ${body?.message ?? "no message"}`, res.status);
    }
    return { id: body.id };
  };
}
