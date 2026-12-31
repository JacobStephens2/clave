import { expect, test, type Page } from "@playwright/test";
import { content } from "@clave/content";
import { chooseBotAction, envelopeSnapshot, type ResumeEnvelope } from "@clave/engine";
import { seedDeal } from "./game-states.js";
import { testSeed } from "../tests/test-seed.js";

const choose = async (page: Page, name: RegExp) =>
  page.getByRole("button", { name }).first().click();

/**
 * Dances the 8-count's Move and holds as Coco would: a human who let every call drop would lose
 * the dance before the end. Reads the game from the save, and takes the cards from the hand.
 */
async function danceWell(page: Page): Promise<void> {
  for (;;) {
    const saved = await page.evaluate(() => localStorage.getItem("clave.solo.v1"));
    const { envelope } = JSON.parse(saved!) as { envelope: ResumeEnvelope };
    const view = envelopeSnapshot(envelope, "lead");
    const action = chooseBotAction(view);
    const press = async (instanceId: string, name: string) => {
      const index = view.self.hand.findIndex((held) => held.instanceId === instanceId);
      const card = page.locator(".hand-scroll .dance-card").nth(index);
      await card.getByRole("button", { name }).click();
    };
    if (action?.type === "PLAY_OPEN") await press(action.positionInstanceId, "Stage Position");
    if (action?.type === "PLAY_OPEN" || action?.type === "PLAY_MOVE")
      await press(action.moveInstanceId, "Dance move");
    else if (action?.type === "TRANSITION") await press(action.positionInstanceId, "Transition");
    else return;
    const played = envelope.actions.length;
    await expect
      .poll(() =>
        page.evaluate(() => {
          const entry = localStorage.getItem("clave.solo.v1")!;
          return (JSON.parse(entry) as { envelope: ResumeEnvelope }).envelope.actions.length;
        }),
      )
      .toBeGreaterThan(played);
  }
}

test("Coco answers a call, dances to the end and can swap roles", async ({ page }) => {
  test.slow();
  const completions: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/events/hotseat")) completions.push(req.url());
  });
  await seedDeal(page, testSeed(73));
  await page.goto("/");
  // Class Night, where the couple keeps enough Connection to reach the end and a best score.
  await page.getByRole("radio", { name: "Class Night" }).click();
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
  const over = page.getByText("final score");
  const finish = page.getByRole("button", { name: /Finish turn/ });
  const end = page.getByRole("button", {
    name: /^(Claim song bonus|Finish the 8-count|Dance the basic)/,
  });
  for (let index = 2; index < content.song.cards.length; index += 2) {
    await expect(end.first()).toBeVisible({ timeout: 10_000 });
    await danceWell(page);
    await end.first().click();
    await finish.click();
    await choose(page, /Skip ahead/);
  }
  await expect(over).toBeVisible();
  await expect(page.locator(".song-recap")).toHaveAttribute("data-outcome", "completed");
  await expect(page.getByRole("heading", { name: "Coco’s notes" })).toBeVisible();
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
  await seedDeal(page, testSeed(73));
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
  const danced = page.locator('[data-slot="move"]');
  await expect(danced.locator(".empty-slot")).toHaveCount(0);
  await choose(page, /Return home/);
  await choose(page, /Play with a bot/);
  await choose(page, /Start over/);
  await choose(page, /Keep dance/);
  await choose(page, /Resume with Coco/);
  await expect(page.locator(".song-count > span")).toHaveText("02");
  await expect(danced.locator(".empty-slot")).toHaveCount(0);
  await choose(page, /Return home/);
  await choose(page, /Play with a bot/);
  await choose(page, /Start over/);
  await choose(page, /Discard dance/);
  await expect(page.getByRole("button", { name: /Play as Lead/ })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("clave.solo.v1"))).toBeNull();
});
