import { content } from "@clave/content";
import { describe, expect, it } from "vitest";
import { chooseBotAction, createGame, snapshotFor, type GameState } from "../src/index.js";
import { applyOk, readyGame, setHand, testSeed } from "./helpers.js";

function choose(state: GameState) {
  const view = snapshotFor(state, state.activeRole, content);
  const action = chooseBotAction(view);
  expect(view.legalActions).toContainEqual(action);
  return action!;
}

function standing(callId: string) {
  let state = readyGame(testSeed(151));
  state = applyOk(state, choose(state));
  state = applyOk(state, { type: "END_DANCE", role: "lead", callId });
  return applyOk(state, { type: "END_LESSON", role: "lead" });
}

describe("Coco", () => {
  it("answers a call by adjusting first, without looking at the waiting hand", () => {
    let state = standing("call_005");
    setHand(state, "follow", ["pos_002", "mov_013"]);
    const action = choose(state);
    expect(action.type).toBe("ADJUST");
    setHand(state, "lead", ["pos_001", "mov_001"]);
    expect(choose(state)).toEqual(action);
    expect(chooseBotAction(snapshotFor(state, "lead", content))).toBeUndefined();
    state = applyOk(state, action);
    state = applyOk(state, choose(state));
    expect(snapshotFor(state, "follow", content).call?.met).toBe(true);
  });

  it("uses Recovery to cover an impossible call", () => {
    const state = standing("call_006");
    setHand(state, "follow", ["mov_001", "rec_001"]);
    expect(choose(state).type).toBe("COVER_CALL");
  });

  it("protects the last Connection instead of sacrificing a rescue bonus to adjust", () => {
    const state = standing("call_006");
    state.songIndex = 4;
    state.currentSongId = "song_005";
    state.call!.forSongIndex = 4;
    state.shared.connection = content.rules.call!.missConnectionCost;
    setHand(state, "follow", ["pos_002", "mov_013"]);
    expect(choose(state)).toMatchObject({ type: "END_DANCE", callId: null });
    expect(applyOk(state, choose(state)).status).toBe("playing");
  });

  it("can play both seats through full songs using only legal, deterministic steps", () => {
    const played = new Set<string>();
    let calls = 0;
    for (let seed = 1; seed <= 8; seed++) {
      let state = createGame({ seed: testSeed(seed), content });
      for (
        let step = 0;
        step < 160 && (state.status === "setup" || state.status === "playing");
        step++
      ) {
        const view = snapshotFor(state, state.activeRole, content);
        const action = chooseBotAction(view);
        expect(chooseBotAction(view)).toEqual(action);
        expect(view.legalActions).toContainEqual(action);
        played.add(action!.type);
        if (action?.type === "END_DANCE" && action.callId) calls++;
        state = applyOk(state, action!);
      }
      expect(state.status).toBe("completed");
      expect(state.danceHistory).toHaveLength(content.song.cards.length);
      expect(chooseBotAction(snapshotFor(state, "lead", content))).toBeUndefined();
    }
    expect(calls).toBeGreaterThan(0);
    for (const type of ["PLAY_MOVE", "PLAY_FLOURISH", "BUY_LESSON", "LEARN_FROM_PARTNER"])
      expect(played.has(type)).toBe(true);
  });
});
