/**
 * The weekly "new jobs for you" email: subject, HTML and plain text. Pure (no I/O) so it is unit-tested.
 * Every value from a job posting is HTML-escaped; links are only http(s).
 */
import { formatSalary } from "@/lib/format";

export interface DigestJob {
  title: string;
  company: string;
  location: string | null;
  isRemote: boolean;
  score: number;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  applyUrl: string;
}

export interface DigestEmail {
  subject: string;
  html: string;
  text: string;
}

/** Most jobs in one email. */
export const DIGEST_MAX_JOBS = 5;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** The URL when it is http(s), otherwise null (a posting's link must never become javascript: or data:). */
export function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function where(job: DigestJob): string {
  if (job.isRemote) return job.location ? `Remote · ${job.location}` : "Remote";
  return job.location ?? "Location not listed";
}

export function digestSubject(count: number): string {
  return count === 1 ? "1 new job that fits you this week" : `${count} new jobs that fit you this week`;
}

export function composeDigest({
  jobs,
  appUrl,
  unsubscribeUrl,
  name,
}: {
  jobs: DigestJob[];
  appUrl: string;
  unsubscribeUrl: string;
  name?: string | null;
}): DigestEmail {
  const list = jobs.slice(0, DIGEST_MAX_JOBS);
  const subject = digestSubject(list.length);
  const matchesUrl = `${appUrl}/app/matches`;
  const settingsUrl = `${appUrl}/app/settings`;
  const greeting = name?.trim() ? `Hi ${name.trim().split(/\s+/)[0]},` : "Hi,";
  const intro = `${list.length === 1 ? "This new job fits" : `These ${list.length} new jobs fit`} what you asked for. Each one is newly listed on JobPilot since your last weekly email (or this past week).`;

  const textJobs = list.map((j, i) => {
    const salary = formatSalary(j);
    const url = safeHttpUrl(j.applyUrl);
    return [
      `${i + 1}. ${j.title} at ${j.company} (fit ${Math.round(j.score)}/100)`,
      `   ${where(j)}${salary ? ` · ${salary}` : ""}`,
      url ? `   ${url}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  });
  const text = [
    greeting,
    "",
    intro,
    "",
    ...textJobs.flatMap((t) => [t, ""]),
    `See all your matches: ${matchesUrl}`,
    "",
    "You get this email because you turned on the weekly email in JobPilot settings.",
    `Stop these emails: ${unsubscribeUrl}`,
    `Settings: ${settingsUrl}`,
  ].join("\n");

  const rows = list
    .map((j) => {
      const salary = formatSalary(j);
      const url = safeHttpUrl(j.applyUrl);
      const title = escapeHtml(j.title);
      const titleHtml = url
        ? `<a href="${escapeHtml(url)}" style="color:#4338ca;font-weight:600;text-decoration:none">${title}</a>`
        : `<span style="font-weight:600">${title}</span>`;
      return `<tr><td style="padding:14px 0;border-top:1px solid #e2e8f0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-size:15px;line-height:1.4">${titleHtml}<br>
<span style="color:#0f172a">${escapeHtml(j.company)}</span><br>
<span style="color:#475569;font-size:13px">${escapeHtml(where(j))}${salary ? ` · ${escapeHtml(salary)}` : ""}</span></td>
<td width="64" align="right" valign="top" style="font-size:13px;color:#475569;white-space:nowrap">Fit <strong style="color:#0f172a;font-size:16px">${Math.round(j.score)}</strong></td>
</tr></table></td></tr>`;
    })
    .join("\n");

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px">
<tr><td style="padding:24px 24px 8px">
<p style="margin:0 0 16px;font-size:18px;font-weight:700">Job<span style="color:#4f46e5">Pilot</span></p>
<p style="margin:0 0 8px;font-size:15px">${escapeHtml(greeting)}</p>
<p style="margin:0;font-size:15px;line-height:1.5;color:#334155">${escapeHtml(intro)}</p>
</td></tr>
<tr><td style="padding:8px 24px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows}
</table></td></tr>
<tr><td style="padding:16px 24px 24px">
<a href="${escapeHtml(matchesUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;padding:10px 18px;border-radius:8px">See all your matches</a>
</td></tr>
</table>
<p style="max-width:560px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#475569">
You get this email because you turned on the weekly email in JobPilot settings.
<a href="${escapeHtml(unsubscribeUrl)}" style="color:#475569">Stop these emails</a> ·
<a href="${escapeHtml(settingsUrl)}" style="color:#475569">Settings</a>
</p>
</td></tr></table>
</body></html>`;

  return { subject, html, text };
}
