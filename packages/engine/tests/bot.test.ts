import { cocoModelFor, contentForLevel } from "@clave/content";
import { describe, expect, it } from "vitest";
import {
  adviseCall,
  BOT_SKILLS,
  chooseBotAction,
  createGame,
  snapshotFor,
  type BotSkill,
  type GameState,
} from "../src/index.js";
import { weighPlans } from "../src/judgement.js";
import { applyOk, readyGame, setHand, testSeed } from "./helpers.js";

const { content, contentHash } = contentForLevel();

function choose(state: GameState, skill?: BotSkill) {
  const view = snapshotFor(state, state.activeRole, content);
  const action = chooseBotAction(view, skill);
  expect(view.legalActions).toContainEqual(action);
  return action!;
}

/** One seat's whole 8-count, a card at a time. */
function finishDance(state: GameState, skill?: BotSkill) {
  const { songIndex } = state;
  while (state.status === "playing" && state.phase === "dance" && state.songIndex === songIndex)
    state = applyOk(state, choose(state, skill));
  return state;
}

function standing(callId: string) {
  let state = readyGame(testSeed(151));
  setHand(state, "lead", ["pos_001", "mov_001", "mov_003", "flo_003"]);
  state = applyOk(state, {
    type: "PLAY_OPEN",
    role: "lead",
    positionInstanceId: state.players.lead.hand.find((c) => c.cardId === "pos_001")!.instanceId,
    moveInstanceId: state.players.lead.hand.find((c) => c.cardId === "mov_001")!.instanceId,
  });
  state = applyOk(state, { type: "END_DANCE", role: "lead", callId });
  return applyOk(state, { type: "END_LESSON", role: "lead" });
}

function song(seed: number, skills: Record<"lead" | "follow", BotSkill>) {
  let state = createGame({ seed: testSeed(seed), content, contentHash });
  const played = new Set<string>();
  while (state.status === "setup" || state.status === "playing") {
    const role = state.status === "setup" ? state.setupRole : state.activeRole;
    const view = snapshotFor(state, role, content);
    const action = chooseBotAction(view, skills[role]);
    expect(view.legalActions).toContainEqual(action);
    played.add(action!.type);
    state = applyOk(state, action!);
  }
  return { state, played, score: state.status === "completed" ? state.finalScore! : 0 };
}

describe("Coco", () => {
  it("adjusts into the hold a call asks for", () => {
    let state = standing("call_005");
    setHand(state, "follow", ["pos_002", "mov_013"]);
    expect(choose(state).type).toBe("ADJUST");
    state = finishDance(state);
    expect(state.danceHistory.at(-1)?.callOutcome).toBe("answered");
  });

  it("covers an impossible call instead of dropping it", () => {
    const state = standing("call_006");
    setHand(state, "follow", ["mov_001", "rec_001"]);
    expect(choose(state).type).toBe("COVER_CALL");
  });

  it("never lets the last Connection go while a card can save it", () => {
    let state = standing("call_006");
    state.shared.connection = 1;
    setHand(state, "follow", ["mov_001", "rec_001"]);
    state = finishDance(state);
    expect(state.status).toBe("playing");
  });

  it("takes the hold on an empty floor when the basic would end the dance", () => {
    let state = readyGame(testSeed(151), content);
    setHand(state, "lead", ["pos_002"]);
    state.shared.connection = 1;
    expect(choose(state).type).toBe("ADJUST");
    const ending = (hold: boolean) => {
      const { plans } = weighPlans(snapshotFor(state, "lead", content), cocoModelFor("lvl_002"));
      return plans.find(
        ({ option }) => !option.stumble && option.call < 0 && option.hold >= 0 === hold,
      )!.value;
    };
    // Weighing again with the hold already down, Coco still knows the 8-count is free.
    const [planned, basic] = [ending(true), ending(false)];
    expect(planned).toBeGreaterThan(basic);
    state = applyOk(state, choose(state));
    expect(ending(false)).toBeCloseTo(planned, 6);
    expect(finishDance(state).shared.connection).toBe(1);
  });

  it("chooses the same whatever its partner is hiding", () => {
    for (const skill of BOT_SKILLS) {
      let state = createGame({ seed: testSeed(31), content, contentHash });
      while (state.status === "setup" || state.status === "playing") {
        const role = state.status === "setup" ? state.setupRole : state.activeRole;
        const other = role === "lead" ? "follow" : "lead";
        const swapped = structuredClone(state);
        const partner = swapped.players[other];
        // Deal the partner another hand from the cards nobody else can place.
        const learned = swapped.justLearned?.[other];
        const held = partner.hand.find((card) => card.cardId === learned);
        const unseen = [...partner.drawPile, ...partner.discardPile, ...partner.hand].filter(
          (card) => card !== held,
        );
        const size = partner.hand.length - (held ? 1 : 0);
        partner.hand = [...(held ? [held] : []), ...unseen.slice(0, size)];
        const drawCount = partner.drawPile.length;
        partner.drawPile = unseen.slice(size, size + drawCount);
        partner.discardPile = unseen.slice(size + drawCount);
        // Nor may the order of either draw pile, or of the lessons still to come, matter.
        swapped.players[role].drawPile.reverse();
        swapped.market.intermediateDeck.reverse();
        swapped.market.advancedDeck.reverse();
        const action = chooseBotAction(snapshotFor(state, role, content), skill)!;
        expect(chooseBotAction(snapshotFor(swapped, role, content), skill)).toEqual(action);
        expect(adviseCall(snapshotFor(swapped, role, content))).toEqual(
          adviseCall(snapshotFor(state, role, content)),
        );
        state = applyOk(state, action);
      }
    }
  });

  it("values its plan the same after every card, so it never drops one halfway", () => {
    let compared = 0;
    for (let seed = 1; seed <= 6; seed++) {
      let state = createGame({ seed: testSeed(seed), content, contentHash });
      let turn = -1;
      let expected = 0;
      while (state.status === "setup" || state.status === "playing") {
        const role = state.status === "setup" ? state.setupRole : state.activeRole;
        const view = snapshotFor(state, role, content);
        if (state.status === "playing" && state.phase === "dance") {
          const { plans } = weighPlans(view, cocoModelFor(view.rules.level?.id));
          const worth = view.shared.style + Math.max(...plans.map(({ value }) => value));
          if (turn === state.songIndex) {
            expect(worth).toBeCloseTo(expected, 6);
            compared++;
          }
          turn = state.songIndex;
          expected = worth;
        }
        state = applyOk(state, chooseBotAction(view)!);
      }
    }
    expect(compared).toBeGreaterThan(100);
  });

  it("plays both seats through whole songs with legal, deterministic steps", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 4; seed++) {
      const first = song(seed, { lead: "expert", follow: "social" });
      expect(song(seed, { lead: "expert", follow: "social" }).state).toEqual(first.state);
      for (const type of first.played) seen.add(type);
      expect(chooseBotAction(snapshotFor(first.state, "lead", content))).toBeUndefined();
    }
    for (const type of [
      "PLAY_MOVE",
      "TRANSITION",
      "PLAY_FLOURISH",
      "BUY_LESSON",
      "LEARN_FROM_PARTNER",
    ])
      expect(seen.has(type), type).toBe(true);
  });

  it("dances better at each skill", () => {
    const mean = (skill: BotSkill) => {
      let total = 0;
      for (let seed = 100; seed < 116; seed++)
        total += song(seed, { lead: skill, follow: skill }).score;
      return total / 16;
    };
    const [learning, social, expert] = BOT_SKILLS.map(mean);
    expect(social).toBeGreaterThan(learning! + 5);
    expect(expert).toBeGreaterThan(social! + 3);
    expect(expert).toBeGreaterThan(95);
  }, 60_000);

  it("says what it would ask for, how likely an answer is, and what it would pay", () => {
    let state = readyGame(testSeed(151));
    expect(adviseCall(snapshotFor(state, "follow", content))).toEqual([]);
    while (!snapshotFor(state, "lead", content).turn.moveCardId)
      state = applyOk(state, choose(state));
    const advice = adviseCall(snapshotFor(state, "lead", content));
    expect(advice).toHaveLength(content.rules.call!.options.length + 1);
    expect(advice[0]!.behind).toBe(0);
    for (const [at, { chance, behind }] of advice.entries()) {
      expect(chance).toBeGreaterThanOrEqual(0);
      expect(chance).toBeLessThanOrEqual(1);
      if (at) expect(behind).toBeGreaterThanOrEqual(advice[at - 1]!.behind);
    }
    const stay = advice.find(({ callId }) => callId === "call_001")!;
    const { options, inPocketStyle } = content.rules.call!;
    // The first song card favours it, so an answer lands in the pocket.
    expect(content.song.cards[0]!.favouredCall ?? null).not.toBeNull();
    expect(stay.pays).toBe(
      options[0]!.style + (content.song.cards[0]!.favouredCall === "call_001" ? inPocketStyle : 0),
    );
  });
});
