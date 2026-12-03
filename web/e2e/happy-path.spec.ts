import { expect, test, type Page } from "@playwright/test";

/** Sign in through the Firebase Auth Emulator's Google sign-in widget (no real Google account). */
async function signInWithEmulatorGoogle(page: Page) {
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState();
  await popup.getByText("Add new account").click();
  await popup.getByText("Auto-generate user information").click();
  await popup.getByRole("button", { name: /Sign in with Google\.com/i }).click();
  await popup.waitForEvent("close");
}

test("sign in, enter preferences, see ranked cards, open the drawer, open Filtered out", async ({ page, request }) => {
  const consoleErrors: string[] = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));

  await page.goto("/app/onboarding");
  await signInWithEmulatorGoogle(page);

  // Preferences (LLM_MODE=mock: deterministic parse, no Gemini)
  await page.getByLabel("Describe the job you want").fill(
    "Remote senior backend engineer using Python and PostgreSQL, around $140k",
  );
  await page.getByRole("button", { name: "Parse" }).click();
  await expect(page.getByText(/^Version \d+$/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Backend Engineer from Target roles" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Remote" })).toHaveAttribute("aria-checked", "true");

  await page.getByRole("button", { name: "Show my matches" }).click();
  await page.waitForURL("**/app/matches");

  // Ranked cards: best Python/PostgreSQL remote match first, top 3 carry a summary.
  const cards = page.getByRole("list", { name: "Ranked matches" }).getByRole("article");
  await expect(cards.first()).toBeVisible();
  await expect(cards.first().getByRole("heading")).toHaveText("Senior Backend Engineer");
  const count = await cards.count();
  expect(count).toBeGreaterThanOrEqual(3);
  for (let i = 0; i < 3; i++) {
    // Mock explanation text; the real one comes from Gemini. Either way it names the job's company.
    await expect(cards.nth(i).getByText(/ at Northwind Labs\.$/)).toBeVisible();
  }
  // The on-site job violates the remote preference, so it is not in the ranked list.
  await expect(page.getByRole("heading", { name: "Backend Engineer (On-site)" })).toHaveCount(0);

  // Drawer
  await cards.first().getByRole("button", { name: "View details" }).click();
  const drawer = page.locator("dialog[open]");
  await expect(drawer.getByRole("heading", { name: "Score breakdown" })).toBeVisible();
  await expect(drawer.getByText("Build and run backend services in Python")).toBeVisible();
  const apply = drawer.getByRole("link", { name: /Apply on company site/ });
  await expect(apply).toHaveAttribute("href", "https://example.com/jobs/e2e-1");
  await expect(apply).toHaveAttribute("target", "_blank");
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);

  // Filtered out, grouped by reason
  await page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", { name: "Filtered out" }).click();
  await page.waitForURL("**/app/filtered");
  const group = page.getByRole("region", { name: "Work-mode mismatch" });
  await expect(group).toBeVisible();
  await expect(group.getByText("Backend Engineer (On-site)")).toBeVisible();
  await expect(group.getByText("Work-mode mismatch: requires remote")).toBeVisible();

  // No live Gemini call happened.
  const status = await (await request.get("/api/pipeline/status")).json();
  expect(status.data.llm.liveCallsToday).toBe(0);
  expect(consoleErrors).toEqual([]);
});
