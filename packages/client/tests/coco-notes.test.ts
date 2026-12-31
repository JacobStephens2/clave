// @vitest-environment happy-dom
import { contentForLevel } from "@clave/content";
import {
  adviseCall,
  chooseBotAction,
  createEnvelope,
  envelopeSnapshot,
  type GameAction,
  type PlayerSnapshot,
  type ResumeEnvelope,
} from "@clave/engine";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NO_NOTES,
  askLine,
  cocoAskLine,
  forgetAsk,
  keyAsks,
  notedAsk,
  storedNotes,
  type AskNote,
} from "../src/coco-notes.js";
import { BotTurn, narration } from "../src/components/BotTurn.js";
import { LatestNotes, NotesButton, SongNotes } from "../src/components/CocoNotes.js";
import { RulesProvider } from "../src/components/RulesDialog.js";
import { createAppStore, useAppStore } from "../src/store.js";
import { installLocalStorage } from "./fake-audio.js";
import { render } from "./render.js";
import { testSeed } from "./test-seed.js";

const { content } = contentForLevel();
const calls = content.rules.call!.options;
const view = envelopeSnapshot(createEnvelope({ seed: testSeed(73), gameId: "solo-x" }), "lead");
const { rules } = view;
const miss = rules.call!.missConnectionCost;

const note = (changes: Partial<AskNote> = {}): AskNote => ({
  songIndex: 0,
  asked: calls[0]!.id,
  best: calls[1]!.id,
  behind: 3,
  chance: 0.9,
  pays: 5,
  song: null,
  saves: false,
  ...changes,
});
const line = (changes: Partial<AskNote>) => askLine(note(changes), rules);

beforeEach(() => {
  installLocalStorage();
  useAppStore.setState({ notesOn: true, notes: NO_NOTES, savedSoloRole: null });
});
afterEach(() => {
  useAppStore.getState().leaveGame();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Coco's line on an ask", () => {
  const [mine, theirs] = [calls[0]!.name, calls[1]!.name];

  it("agrees, leans, or says what it would have asked", () => {
    expect(line({ best: calls[0]!.id, behind: 0 })).toBe(
      "Just what I’d have asked. I could answer that about 9 times in 10, for 5 Style.",
    );
    expect(line({ behind: 1.4 })).toBe(
      `Good ask. I’d have leaned to “${theirs}”: I could answer that about 9 times in 10, for 5 Style.`,
    );
    expect(line({ behind: 1.5 })).toBe(
      `I’d have asked “${theirs}”: I could answer that about 9 times in 10, for 5 Style.`,
    );
    expect(line({ asked: null, behind: 1 })).toMatch(/^Good choice\. I’d have leaned to “/);
  });

  it("says the chance in tenths, and nearly always above 95%", () => {
    expect(line({ chance: 0.95 })).toContain("about 9 times in 10");
    expect(line({ chance: 0.96 })).toContain("I could nearly always answer that");
    expect(line({ chance: 0.52 })).toContain("about 5 times in 10");
    expect(line({ chance: 0.11 })).toContain("about 1 time in 10");
    expect(line({ chance: 0.01 })).toContain("I could hardly ever answer that");
  });

  it("says so when it would have taken the song, and why", () => {
    const song = { style: 2, connection: 0 };
    expect(line({ best: null, song, chance: 0.2 })).toBe(
      "I’d have taken the song: +2 Style now beats an ask I’d likely miss.",
    );
    expect(line({ best: null, song, chance: 0.8 })).toBe(
      "I’d have taken the song: +2 Style now beats waiting on my answer.",
    );
    expect(line({ best: null, song: { style: 0, connection: 1 }, saves: true })).toBe(
      "I’d have taken the song: +1 Connection keeps us dancing.",
    );
    expect(line({ asked: null, best: null, behind: 0, song })).toBe(
      "Just what I’d have done. +2 Style now beats any ask here.",
    );
  });

  it("says so when it would have asked nothing, with the level's own cost of a miss", () => {
    expect(line({ best: null, chance: 0.2 })).toBe(
      `I’d have asked nothing: I’d likely miss “${mine}”, and that costs ${miss} Connection.`,
    );
    expect(line({ best: null, chance: 0.8 })).toBe(
      `I’d have asked nothing: a miss would cost us ${miss} Connection.`,
    );
  });

  it("speaks of the person's public deck when Coco calls", () => {
    expect(cocoAskLine({ songIndex: 1, chance: 0.9, pays: 3 })).toBe(
      "Your deck answers that about 9 times in 10.",
    );
    expect(cocoAskLine({ songIndex: 1, chance: 0.99, pays: 3 })).toBe(
      "Your deck nearly always answers that.",
    );
    expect(cocoAskLine({ songIndex: 1, chance: 0.3, pays: 5 })).toBe(
      "It’s a stretch for your deck, but it pays 5 Style.",
    );
  });
});

/** Dances the person's side of a real solo game as an expert would, but asks as told. */
function danceSolo(store: () => ReturnType<typeof useAppStore.getState>, until: number) {
  const seen: { before: PlayerSnapshot; asked: string | null }[] = [];
  for (let guard = 0; guard < 400; guard += 1) {
    const now = store().snapshot!;
    if (now.status === "completed" || now.status === "lost" || now.songIndex >= until) break;
    let action = chooseBotAction(now, "expert");
    if (!action) {
      store().advanceBot(now);
      continue;
    }
    if (action.type === "END_DANCE") {
      const advice = adviseCall(now);
      const worst = advice.at(-1);
      if (seen.length % 2 === 0 && worst && !now.turn.ifCalledNow?.lost)
        action = { ...action, callId: worst.callId } as GameAction;
      seen.push({ before: now, asked: (action as { callId: string | null }).callId });
    }
    store().dispatch(action);
  }
  return seen;
}

function soloStore(seed = 73) {
  vi.stubGlobal("crypto", {
    getRandomValues: (bytes: Uint8Array) => {
      bytes.fill(0);
      bytes[bytes.length - 1] = seed;
      return bytes;
    },
  });
  const store = createAppStore({
    request: () => new Promise(() => {}),
    connect: () => {
      throw new Error("No room in this test.");
    },
  }).getState;
  store().newSolo("lead");
  return store;
}

describe("the notes a solo dance keeps", () => {
  it("weighs each 8-count from the person's snapshot just before it ended", () => {
    const store = soloStore();
    const seen = danceSolo(store, 8);
    const expected = seen.reduce(
      (notes, { before, asked }) => notedAsk(notes, before, asked),
      NO_NOTES,
    );
    expect(store().notes.asks).toEqual(expected.asks);
    expect(store().notes.asks.length).toBeGreaterThan(1);
    for (const kept of store().notes.asks) {
      const { before, asked } = seen.find(({ before }) => before.songIndex === kept.songIndex)!;
      const made = adviseCall(before).find(({ callId }) => callId === asked)!;
      expect(kept).toMatchObject({ asked, behind: made.behind });
    }
  });

  it("keeps them through a reload, with the reason for Coco's own call", () => {
    const store = soloStore();
    danceSolo(store, 8);
    const later = createAppStore({
      request: () => new Promise(() => {}),
      connect: () => {
        throw new Error("No room in this test.");
      },
    }).getState;
    later().resumeSolo();
    expect(later().notes).toEqual(store().notes);
  });

  it("drops the note of an 8-count that is taken back", () => {
    const notes = { ...NO_NOTES, asks: [note({ songIndex: 0 }), note({ songIndex: 2 })] };
    expect(forgetAsk(notes, 2).asks.map(({ songIndex }) => songIndex)).toEqual([0]);
  });

  it("keeps none for a rematch, or for two people", () => {
    const store = soloStore();
    danceSolo(store, 4);
    store().newSolo("lead", { level: undefined, skill: "social" });
    expect(store().notes).toEqual(NO_NOTES);
  });

  it("reads the same whatever Coco is holding", () => {
    const store = soloStore();
    let compared = 0;
    for (let guard = 0; guard < 60 && compared < 3; guard += 1) {
      const now = store().snapshot!;
      const action = chooseBotAction(now, "expert");
      if (!action) {
        store().advanceBot(now);
        continue;
      }
      if (action.type === "END_DANCE") {
        const envelope = structuredClone(store().envelope) as ResumeEnvelope;
        const coco = envelope.state.players.follow;
        // Another hand of the same size, out of the cards nobody can see.
        const unseen = [...coco.hand, ...coco.drawPile].reverse();
        coco.hand = unseen.splice(0, coco.hand.length);
        coco.drawPile = unseen;
        expect(coco.hand).not.toEqual(store().envelope!.state.players.follow.hand);
        const other = envelopeSnapshot(envelope, "lead");
        expect(notedAsk(NO_NOTES, other, action.callId)).toEqual(
          notedAsk(NO_NOTES, now, action.callId),
        );
        compared += 1;
      }
      store().dispatch(action);
    }
    expect(compared).toBe(3);
  });

  it("drops only what it cannot read from storage", () => {
    const good = note();
    expect(storedNotes({ asks: [good, { songIndex: 1 }, null], coco: { songIndex: 1 } })).toEqual({
      asks: [good],
      coco: null,
    });
    expect(storedNotes(undefined)).toEqual(NO_NOTES);
  });
});

describe("where the notes are read", () => {
  const during = (songIndex: number, changes: Partial<PlayerSnapshot> = {}): PlayerSnapshot => ({
    ...view,
    status: "playing",
    songIndex,
    ...changes,
  });
  const show = (asks: AskNote[]) => useAppStore.setState({ notes: { asks, coco: null } });

  it("shows the last ask beside Coco's turn, politely, until notes are off", async () => {
    show([note({ songIndex: 0 })]);
    const host = await render(
      createElement(
        RulesProvider,
        null,
        createElement(NotesButton),
        createElement(BotTurn, { view: during(1), paused: true }),
      ),
    );
    const shown = host.querySelector(".coco-note");
    expect(shown?.textContent).toBe(line({}));
    expect(shown?.getAttribute("role")).toBe("status");
    const toggle = host.querySelector<HTMLButtonElement>(".notes-button")!;
    expect(toggle.getAttribute("aria-label")).toBe("Coco’s notes");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    await act(async () => toggle.click());
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(host.querySelector(".coco-note")).toBeNull();
    useAppStore.setState({ notesOn: true });
    useAppStore.getState().hydrate();
    expect(useAppStore.getState().notesOn).toBe(false);
  });

  it("never shows an older 8-count's note as the last one", async () => {
    show([note({ songIndex: 0 })]);
    const host = await render(
      createElement(RulesProvider, null, createElement(BotTurn, { view: during(3), paused: true })),
    );
    expect(host.querySelector(".coco-note")).toBeNull();
  });

  it("keeps Coco's last words through the person's next 8-count", async () => {
    const call = { ...calls[0]!, met: false } as unknown as PlayerSnapshot["call"];
    useAppStore.setState({
      notes: { asks: [note({ songIndex: 0 })], coco: { songIndex: 1, chance: 0.9, pays: 2 } },
    });
    const host = await render(createElement(LatestNotes, { view: during(2, { call }) }));
    expect(host.textContent).toContain(
      `I called “${calls[0]!.name}”. Your deck answers that about 9 times in 10.`,
    );
    expect(host.textContent).toContain(`On your last 8-count: ${line({})}`);
  });

  it("ends the song with the three asks that mattered most, in the order danced", async () => {
    const asks = [2, 1.5, 4, 0.2, 3].map((behind, index) => note({ behind, songIndex: index * 2 }));
    const notes = { asks, coco: null };
    expect(keyAsks(notes).map(({ behind }) => behind)).toEqual([2, 4, 3]);
    const host = await render(createElement(SongNotes, { view, notes }));
    const items = [...host.querySelectorAll("li")].map((item) => item.textContent);
    expect(items).toHaveLength(3);
    expect(items[1]).toBe(`8-count 5You asked “${calls[0]!.name}”. ${line({ behind: 4 })}`);
  });

  it("says so when it would change nothing", async () => {
    const notes = { asks: [note({ behind: 0.4 })], coco: null };
    const host = await render(createElement(SongNotes, { view, notes }));
    expect(host.textContent).toContain("I wouldn’t change a single ask.");
    expect(host.querySelector("li")).toBeNull();
  });
});

describe("what Coco says of its own 8-count", () => {
  /** Coco's lesson step after an 8-count that ended like this. */
  function after(
    entry: object,
    awkwardConnectionCost: number | null = 1,
    awkwardFreeWhenHoldTaken = true,
  ): PlayerSnapshot {
    const last = { hold: null, move: null, rung: "awkward", callOutcome: null, callMade: null };
    return {
      ...view,
      status: "playing",
      phase: "lesson",
      songIndex: 1,
      log: [],
      rules: { ...rules, awkwardConnectionCost, awkwardFreeWhenHoldTaken },
      danceHistory: [{ ...last, ...entry }] as unknown as PlayerSnapshot["danceHistory"],
    };
  }

  it("says what a basic cost, at this level's price", () => {
    expect(narration(after({}))).toBe("I danced the basic. No Move, so −1 Connection.");
    expect(narration(after({}, 2))).toContain("−2 Connection");
    expect(narration(after({}, null))).toBe("I danced the basic. Your turn next!");
    expect(narration(after({ hold: "adjusted" }))).toBe(
      "I only adjusted the hold. No Move, so −1 Connection.",
    );
    expect(narration(after({ hold: "taken" }, 1, false))).toBe(
      "I only took the hold. No Move, so −1 Connection.",
    );
  });

  it("claims no cost for an 8-count that was spared one", () => {
    expect(narration(after({ hold: "taken" }))).toBe("I only took the hold. Your turn next!");
    expect(narration(after({ rung: "break" }))).toBe("I stumbled. Fresh floor, your turn!");
    expect(narration(after({ rung: "recovered", callOutcome: "covered" }))).toBe(
      "I covered your call. Your turn next!",
    );
  });

  it("adds why it called only when it has a reason to give", () => {
    const called = after({ callMade: { name: "Open it up" } });
    expect(narration(called)).toBe("Your turn next. I call “Open it up”!");
    expect(narration(called, { songIndex: 1, chance: 0.9, pays: 2 })).toBe(
      "I call “Open it up”! Your deck answers that about 9 times in 10.",
    );
  });
});
