import { expect, test } from "@playwright/test";

test("signed out: /demo shows precomputed matches without any LLM call", async ({ page, request }) => {
  const before = (await (await request.get("/api/pipeline/status")).json()).data.llm;

  await page.goto("/demo");
  await expect(page.getByRole("heading", { level: 1, name: "Ranked matches for a sample profile" })).toBeVisible();
  const cards = page.getByRole("list", { name: "Demo matches, ranked by fit" }).getByRole("article");
  await expect(cards.first()).toBeVisible();
  expect(await cards.count()).toBeGreaterThan(0);
  // Read-only: no Save / Dismiss / Explain actions.
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toHaveCount(0);

  const after = (await (await request.get("/api/pipeline/status")).json()).data.llm;
  expect(after.totalEvents).toBe(before.totalEvents);
  expect(after.liveCallsToday).toBe(0);
});
