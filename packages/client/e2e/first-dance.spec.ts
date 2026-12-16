import { expect, test, type Page } from "@playwright/test";
import { seedDeal } from "./game-states.js";
import { testSeed } from "../tests/test-seed.js";

const choose = (page: Page, name: RegExp) => page.getByRole("button", { name }).click();

async function openFloor(page: Page) {
  await choose(page, /Open Position/);
  await choose(page, /Follow Left Turn/);
  await expect(page.getByRole("heading", { name: /Claim the bonus/ })).toBeVisible();
}

test("rehearses both endings without replacing the real dance", async ({ page }) => {
  await page.goto("/");
  await choose(page, /Pass & play/);
  await page.reload();
  const save = () => page.evaluate(() => localStorage.getItem("clave.hotseat.v1"));
  const before = await save();
  expect(before).toBeTruthy();
  await choose(page, /First dance/);
  await choose(page, /Closed Position/);
  await expect(page.getByRole("status")).toContainText("takes the hold");
  await openFloor(page);
  await choose(page, /Stay with me/);
  await choose(page, /Play as the Follow/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await choose(page, /Cross Body Lead/);
  await expect(page.getByRole("status")).toContainText("Needs Closed");
  await choose(page, /Follow Right Turn/);
  await choose(page, /Claim song bonus/);
  await expect(page.getByRole("heading", { name: "Perfect answer!" })).toBeVisible();
  await expect(page.locator(".practice-finish")).toContainText(
    "4 Style · 4 Connection · 1 afinque",
  );
  await choose(page, /Try a different ending/);
  await openFloor(page);
  await choose(page, /Claim song bonus/);
  await choose(page, /Play as the Follow/);
  await choose(page, /Follow Right Turn/);
  await choose(page, /Hand Twist/);
  await choose(page, /Claim song bonus/);
  await expect(page.locator(".practice-finish")).toContainText(
    "4 Style · 5 Connection · 0 afinque",
  );
  await expect(page.locator(".practice-finish")).toContainText("Last try · 4 Style");
  await choose(page, /Choose a game/);
  await expect(page.getByRole("button", { name: /First dance/ })).toBeFocused();
  expect(await save()).toEqual(before);
});

test("the basic can drop a call in rehearsal", async ({ page }) => {
  await page.goto("/");
  await choose(page, /First dance/);
  await openFloor(page);
  await choose(page, /Stay with me/);
  await choose(page, /Play as the Follow/);
  await choose(page, /Dance the basic/);
  await expect(page.getByRole("heading", { name: "The call dropped" })).toBeVisible();
  await choose(page, /Exit first dance/);
  await expect(page.getByRole("button", { name: "Resume" })).toHaveCount(0);
});

test("points to the opening pair even with a mismatched hold available", async ({ page }) => {
  await seedDeal(page, testSeed(151));
  await page.goto("/");
  await choose(page, /Pass & play/);
  for (const role of [/I’m the Lead/, /I’m the Follow/]) {
    await choose(page, role);
    await choose(page, /Keep this hand/);
  }
  await choose(page, /I’m the Lead/);
  await expect(page.locator(".dance-step-note")).toContainText("Open Position → Follow Left Turn");
  await expect(page.locator(".hand-scroll [data-alternative=true] h4")).toHaveText(
    "Closed Position",
  );
  const stage = page.getByRole("button", { name: "Stage Position" }).first();
  await expect(stage).toBeInViewport();
  await stage.click();
  await choose(page, /Dance move/);
  await choose(page, /Claim song bonus/);
  await expect(page.locator(".landing")).toContainText("Clean");
  await expect(page.getByRole("region", { name: "Shared goals" })).toContainText(
    "Danced from Open",
  );
});
