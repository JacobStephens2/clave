// @vitest-environment happy-dom
import { content } from "@clave/content";
import { BOT_SKILLS, type PlayerSnapshot, type ResumeEnvelope } from "@clave/engine";
import { act, createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bestScore, rememberScore } from "../src/best-score.js";
import { HomeScreen } from "../src/components/HomeScreen.js";
import { MusicProvider } from "../src/components/MusicPlayer.js";
import { RulesProvider } from "../src/components/RulesDialog.js";
import { SoundEffectsProvider } from "../src/components/SoundEffects.js";
import type { RoomTransport } from "../src/room.js";
import { createAppStore, useAppStore } from "../src/store.js";
import { installLocalStorage } from "./fake-audio.js";
import { render } from "./render.js";

const LEVEL_KEY = "clave.level.v1";
const SKILL_KEY = "clave.skill.v1";
const SOLO_KEY = "clave.solo.v1";
const [classNight, social, showcase] = content.levels!;

function appStore(request: RoomTransport["request"] = () => new Promise(() => {})) {
  const connect = () => {
    throw new Error("No room in this test.");
  };
  return createAppStore({ request, connect }).getState;
}

let storage: Storage;
beforeEach(() => {
  storage = installLocalStorage();
});

describe("the level and the Coco chosen for the next dance", () => {
  it("starts from the content's default level and a social dancer", () => {
    const store = appStore();
    store().hydrate();
    expect(store()).toMatchObject({ nextLevel: content.defaultLevel, nextSkill: "social" });
  });

  it("remembers both for the next visit", () => {
    const store = appStore();
    store().chooseLevel(showcase!.id);
    store().chooseSkill("expert");
    const later = appStore();
    later().hydrate();
    expect(later()).toMatchObject({ nextLevel: showcase!.id, nextSkill: "expert" });
  });

  it("falls back when storage names a level or skill this app does not have", () => {
    storage.setItem(LEVEL_KEY, "lvl_999");
    storage.setItem(SKILL_KEY, "wizard");
    const store = appStore();
    store().hydrate();
    expect(store()).toMatchObject({ nextLevel: content.defaultLevel, nextSkill: "social" });
  });

  it("still starts the chosen dance when the choice cannot be stored", () => {
    const { getItem, setItem } = storage;
    const blocking = (key: string) => {
      if (key === LEVEL_KEY || key === SKILL_KEY) throw new Error("blocked");
    };
    storage.getItem = (key) => (blocking(key), getItem(key));
    storage.setItem = (key, value) => (blocking(key), setItem(key, value));
    const store = appStore();
    store().hydrate();
    expect(store().nextLevel).toBe(content.defaultLevel);
    store().chooseLevel(classNight!.id);
    store().newHotseat();
    expect(store().snapshot?.rules.level?.id).toBe(classNight!.id);
  });

  it("starts solo, pass and play and a room at that level", async () => {
    const request = vi.fn<RoomTransport["request"]>(() => Promise.reject(new Error("full")));
    const store = appStore(request);
    store().chooseLevel(showcase!.id);
    store().chooseSkill("learning");
    store().newSolo("lead");
    expect(store().snapshot?.rules.level?.id).toBe(showcase!.id);
    expect(store().skill).toBe("learning");
    store().newHotseat();
    expect(store().snapshot?.rules.level?.id).toBe(showcase!.id);
    await store().createOnline("follow");
    expect(request).toHaveBeenCalledWith("follow", undefined, showcase!.id);
  });

  it("keeps a rematch at the level and skill just danced, whatever is chosen for later", async () => {
    const request = vi.fn<RoomTransport["request"]>(() => Promise.reject(new Error("full")));
    const store = appStore(request);
    store().chooseLevel(showcase!.id);
    store().newSolo("lead", { level: classNight!.id, skill: "expert" });
    expect(store().snapshot?.rules.level?.id).toBe(classNight!.id);
    expect(store().skill).toBe("expert");
    store().newHotseat(classNight!.id);
    expect(store().snapshot?.rules.level?.id).toBe(classNight!.id);
    await store().createOnline("lead", classNight!.id);
    expect(request).toHaveBeenCalledWith("lead", undefined, classNight!.id);
    expect(store().nextLevel).toBe(showcase!.id);
  });

  it("starts a rematch of a dance from before levels at the default one", () => {
    const store = appStore();
    store().newSolo("lead", { level: undefined, skill: "social" });
    expect(store().snapshot?.rules.level?.id).toBe(content.defaultLevel);
  });
});

describe("resuming a solo dance", () => {
  it("brings back its level and its Coco after a reload", () => {
    const store = appStore();
    store().chooseLevel(classNight!.id);
    store().chooseSkill("expert");
    store().newSolo("follow");
    const later = appStore();
    later().hydrate();
    later().chooseLevel(showcase!.id);
    later().chooseSkill("learning");
    later().resumeSolo();
    expect(later().snapshot?.rules.level?.id).toBe(classNight!.id);
    expect(later().skill).toBe("expert");
  });

  it.each([
    ["an entry from before skills", {}],
    ["an entry with a skill and notes it cannot read", { skill: "wizard", notes: "none" }],
  ])("resumes %s with a social dancer and no notes", (_case, extra) => {
    const store = appStore();
    store().newSolo("lead");
    const { role, envelope } = JSON.parse(storage.getItem(SOLO_KEY)!) as {
      role: string;
      envelope: ResumeEnvelope;
    };
    storage.setItem(SOLO_KEY, JSON.stringify({ role, envelope, ...extra }));
    const later = appStore();
    later().resumeSolo();
    expect(later()).toMatchObject({ mode: "solo", skill: "social", notes: { asks: [] } });
    expect(later().snapshot).toEqual(store().snapshot);
  });
});

describe("best scores", () => {
  it("keeps one for each level, each Coco, and another person", () => {
    const store = appStore();
    const hashAt = (level: string) => {
      store().newHotseat(level);
      return (store().snapshot as PlayerSnapshot).contentHash;
    };
    const [easy, usual] = [hashAt(classNight!.id), hashAt(social!.id)];
    expect(easy).not.toBe(usual);
    rememberScore(usual, 40, "social");
    rememberScore(usual, 30, "social");
    rememberScore(usual, 60, "expert");
    rememberScore(easy, 70, null);
    expect(bestScore(usual, "social")).toBe(40);
    expect(bestScore(usual, "expert")).toBe(60);
    expect(bestScore(usual, "learning")).toBeNull();
    expect(bestScore(usual, null)).toBeNull();
    expect(bestScore(easy, null)).toBe(70);
  });

  it("does not read the solo best kept before Coco had skills", () => {
    storage.setItem("clave.best.v1.solo.hash", "99");
    for (const skill of BOT_SKILLS) expect(bestScore("hash", skill)).toBeNull();
  });
});

describe("the home screen", () => {
  const home = () =>
    render(
      createElement(
        MusicProvider,
        null,
        createElement(
          SoundEffectsProvider,
          null,
          createElement(RulesProvider, null, createElement(HomeScreen)),
        ),
      ),
    );
  const group = (host: HTMLElement, legend: string) =>
    [...host.querySelectorAll<HTMLElement>('[role="radiogroup"]')].find(
      (each) => each.querySelector("legend")?.textContent === legend,
    )!;
  const radios = (host: HTMLElement, legend: string) => [
    ...group(host, legend).querySelectorAll<HTMLButtonElement>('[role="radio"]'),
  ];
  const checked = (host: HTMLElement, legend: string) =>
    radios(host, legend).filter((radio) => radio.getAttribute("aria-checked") === "true");

  beforeEach(() => {
    useAppStore.setState({ nextLevel: content.defaultLevel, nextSkill: "social" });
    useAppStore.setState({ savedSoloRole: null });
  });

  it("offers every level with the content's own line, before any way to play one", async () => {
    const host = await home();
    const legend = "Level for a new dance";
    expect(radios(host, legend).map((radio) => radio.textContent)).toEqual(
      content.levels!.map((level) => level.name),
    );
    const [chosen, ...others] = checked(host, legend);
    expect(others).toEqual([]);
    expect(chosen!.textContent).toBe(social!.name);
    const line = document.getElementById(chosen!.getAttribute("aria-describedby")!);
    expect(line?.textContent).toBe(social!.description);
    const play = [...host.querySelectorAll("button")].filter((button) =>
      /Play with a bot|Pass & play|Two devices/.test(button.textContent ?? ""),
    );
    expect(play).toHaveLength(3);
    for (const button of play)
      expect(
        group(host, legend).compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
  });

  it("chooses with the arrow keys, wraps, and keeps one stop in the tab order", async () => {
    const host = await home();
    const legend = "Level for a new dance";
    const press = (key: string) =>
      act(async () => {
        document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
    checked(host, legend)[0]!.focus();
    await press("ArrowRight");
    expect(useAppStore.getState().nextLevel).toBe(showcase!.id);
    expect(document.activeElement?.textContent).toBe(showcase!.name);
    await press("ArrowRight");
    expect(useAppStore.getState().nextLevel).toBe(classNight!.id);
    expect(radios(host, legend).map((radio) => radio.tabIndex)).toEqual([0, -1, -1]);
    expect(storage.getItem(LEVEL_KEY)).toBe(classNight!.id);
  });

  it("offers every Coco in the solo panel, and dances with the one chosen", async () => {
    const host = await home();
    const click = (name: RegExp) =>
      act(async () => {
        [...host.querySelectorAll("button")]
          .find((button) => name.test(button.textContent ?? ""))!
          .click();
      });
    await click(/Play with a bot/);
    const legend = "Coco dances as";
    expect(radios(host, legend).map((radio) => radio.textContent)).toEqual([
      "Learning",
      "Social dancer",
      "Expert",
    ]);
    expect(checked(host, legend).map((radio) => radio.textContent)).toEqual(["Social dancer"]);
    for (const [index, skill] of BOT_SKILLS.entries()) {
      await act(async () => radios(host, legend)[index]!.click());
      expect(useAppStore.getState().nextSkill).toBe(skill);
    }
    await click(/Play as Lead/);
    expect(useAppStore.getState()).toMatchObject({ mode: "solo", skill: "expert" });
  });
});
