import { expect, test, type Page } from "@playwright/test";
import { content } from "@clave/content";
import { seedDeal } from "./game-states.js";
import { testSeed } from "../tests/test-seed.js";

const choose = async (page: Page, name: RegExp) =>
  page.getByRole("button", { name }).first().click();

test("Coco answers a call, finishes the song and can swap roles", async ({ page }) => {
  test.slow();
  const completions: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/events/hotseat")) completions.push(req.url());
  });
  await seedDeal(page, testSeed(151));
  await page.goto("/");
  await choose(page, /Pass & play/);
  await page.reload();
  const couch = () => page.evaluate(() => localStorage.getItem("clave.hotseat.v1"));
  const saved = await couch();
  expect(saved).toBeTruthy();
  await choose(page, /Play with a bot/);
  await choose(page, /Play as Lead/);
  await choose(page, /Keep this hand/);
  await expect(page.locator(".mode-label")).toHaveText("You lead · Coco follows");
  await choose(page, /Stage Position/);
  await choose(page, /Dance move/);
  await choose(page, /Make a call/);
  await choose(page, /^Stay with me/);
  await choose(page, /Finish turn/);
  await expect(page.getByRole("region", { name: "Coco’s turn" })).toBeVisible();
  await expect(page.locator(".song-count > span")).toHaveText("03", { timeout: 10000 });
  await expect(page.getByRole("article", { name: /^8-count 2\./ })).toHaveAccessibleName(/Perfect/);
  await expect(page.locator(".hand-heading")).toContainText("Lead hand");
  await expect(page.getByRole("button", { name: /Reveal .* as a signal/ })).toHaveCount(0);
  for (let index = 2; index < content.song.cards.length; index += 2) {
    await choose(page, /^Dance the basic/);
    await choose(page, /Finish turn/);
    await choose(page, /Skip ahead/);
  }
  await expect(page.getByText("final score")).toBeVisible();
  await choose(page, /Switch roles with Coco/);
  await expect(page.locator(".mode-label")).toHaveText("You follow · Coco leads");
  await expect(page.locator(".goals .score-record")).toContainText("Best with Coco");
  await choose(page, /Keep this hand/);
  await expect(page.locator(".song-count > span")).toHaveText("02", { timeout: 8000 });
  await expect(page.locator(".hand-heading")).toContainText("Follow hand");
  expect(await couch()).toEqual(saved);
  expect(completions).toEqual([]);
});

test("a reload in Coco’s turn resumes with the same human seat and no handoff", async ({
  page,
}) => {
  await seedDeal(page, testSeed(151));
  await page.goto("/");
  await choose(page, /Play with a bot/);
  await choose(page, /Play as Follow/);
  await choose(page, /Keep this hand/);
  await expect(page.locator(".bot-turn")).toBeVisible();
  await page.reload();
  await choose(page, /Play with a bot/);
  await choose(page, /Resume with Coco/);
  await expect(page.locator(".mode-label")).toHaveText("You follow · Coco leads");
  await expect(page.locator(".song-count > span")).toHaveText("02", { timeout: 8000 });
  await choose(page, /Dance move/);
  await choose(page, /Return home/);
  await choose(page, /Play with a bot/);
  await choose(page, /Start over/);
  await choose(page, /Keep dance/);
  await choose(page, /Resume with Coco/);
  await expect(page.locator(".song-count > span")).toHaveText("02");
  await expect(page.getByRole("button", { name: /Claim song bonus/ })).toBeVisible();
  await choose(page, /Return home/);
  await choose(page, /Play with a bot/);
  await choose(page, /Start over/);
  await choose(page, /Discard dance/);
  await expect(page.getByRole("button", { name: /Play as Lead/ })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("clave.solo.v1"))).toBeNull();
});
