import { expect, test, type Page } from "@playwright/test";
import { content } from "@clave/content";
import { seedDeal } from "./game-states.js";
import { testSeed } from "../tests/test-seed.js";

const [classNight, social, showcase] = content.levels!;

const choose = async (page: Page, name: RegExp) =>
  page.getByRole("button", { name }).first().click();
const levels = (page: Page) => page.getByRole("radiogroup", { name: "Level for a new dance" });
const skills = (page: Page) => page.getByRole("radiogroup", { name: "Coco dances as" });

test("the level and Coco chosen for a solo dance outlast a reload and a rematch", async ({
  page,
}) => {
  test.slow();
  await seedDeal(page, testSeed(73));
  await page.goto("/");
  await expect(levels(page).getByRole("radio", { name: social!.name })).toBeChecked();
  await levels(page).getByRole("radio", { name: showcase!.name }).click();
  await expect(levels(page).getByText(showcase!.description)).toBeVisible();
  await expect(levels(page).getByText(social!.description)).toBeHidden();
  await choose(page, /Play with a bot/);
  await skills(page).getByRole("radio", { name: "Expert" }).click();

  await page.reload();
  await expect(levels(page).getByRole("radio", { name: showcase!.name })).toBeChecked();
  await choose(page, /Play with a bot/);
  await expect(skills(page).getByRole("radio", { name: "Expert" })).toBeChecked();

  await choose(page, /Play as Lead/);
  await expect(page.locator(".deal-guide")).toContainText(showcase!.name);
  await choose(page, /Keep this hand/);
  const cost = content.levels!.find(({ id }) => id === showcase!.id)!.rules.awkwardConnectionCost!;
  const basic = page.getByRole("button", { name: /^Dance the basic/ });
  await expect(basic).toHaveAccessibleName(new RegExp(`−${cost} Connection`));

  // Two basics spend this level's Connection, so the rematch is a dance away.
  const over = page.getByText("final score");
  while (!(await over.isVisible())) {
    await basic.click();
    const finish = page.getByRole("button", { name: /Finish turn/ });
    await expect(finish.or(over).first()).toBeVisible();
    if (await over.isVisible()) break;
    await finish.click();
    await choose(page, /Skip ahead/);
    await expect(basic.or(over).first()).toBeVisible();
  }
  await choose(page, /Dance again/);
  await expect(page.locator(".deal-guide")).toContainText(showcase!.name);
  const saved = await page.evaluate(() => localStorage.getItem("clave.solo.v1"));
  expect((JSON.parse(saved!) as { skill: string }).skill).toBe("expert");
});

test("Coco’s notes follow an ask through a reload, and can be turned off", async ({ page }) => {
  await seedDeal(page, testSeed(73));
  await page.goto("/");
  await choose(page, /Play with a bot/);
  await choose(page, /Play as Lead/);
  await choose(page, /Keep this hand/);
  await choose(page, /Stage Position/);
  await choose(page, /Dance move/);
  await choose(page, /Make a call/);
  await choose(page, /^Show me something/);
  await choose(page, /Finish turn/);
  await expect(page.locator(".bot-turn .coco-note")).toHaveText(/I’d have/);
  await choose(page, /Skip ahead/);

  const waiting = page.locator(".coco-latest");
  await waiting.getByText("Coco’s note").click();
  await expect(waiting).toContainText("On your last 8-count: ");
  await page.reload();
  await choose(page, /Play with a bot/);
  await choose(page, /Resume with Coco/);
  await expect(waiting).toBeVisible();

  const toggle = page.getByRole("button", { name: "Coco’s notes" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(waiting).toHaveCount(0);
  await page.reload();
  await choose(page, /Play with a bot/);
  await choose(page, /Resume with Coco/);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("choosing on the narrowest phone moves nothing and stays easy to tap", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await choose(page, /Play with a bot/);
  const below = page.getByRole("button", { name: /Two devices/ });
  // Measured in the page's own coordinates, so scrolling cannot hide or fake a shift.
  const top = () => below.evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
  const before = await top();
  for (const group of [levels(page), skills(page)]) {
    for (const radio of await group.getByRole("radio").all()) {
      await radio.click();
      await expect(radio).toBeChecked();
      expect(await top()).toBe(before);
      expect((await radio.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  }
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await choose(page, /Play as Lead/);
  await choose(page, /Keep this hand/);
  const notes = (await page.getByRole("button", { name: "Coco’s notes" }).boundingBox())!;
  expect(Math.min(notes.width, notes.height)).toBeGreaterThanOrEqual(36);
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test("a room is danced at the level its creator chose", async ({ page }) => {
  await page.goto("/");
  await levels(page).getByRole("radio", { name: classNight!.name }).click();
  await choose(page, /Two devices/);
  await choose(page, /^Create room/);
  await expect(page.locator(".deal-guide")).toContainText(classNight!.name);
});
