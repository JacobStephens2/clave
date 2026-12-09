import { content, hashCanonical } from "@clave/content";
import { describe, expect, it } from "vitest";
import { applyOk, readyGame, setHand } from "./helpers.js";

describe("undo · FR-13", () => {
  it("restores the active player's turn checkpoint, including score, hand, table, market, and shuffle stream state", () => {
    let state = readyGame();
    setHand(state, "lead", ["mov_005", "pos_002", "flo_001", "pos_001"]);
    state.checkpoint = {
      ...state.checkpoint!,
      players: structuredClone(state.players),
      table: structuredClone(state.table),
      shared: structuredClone(state.shared),
      market: structuredClone(state.market),
      phrase: structuredClone(state.phrase),
      moveHistory: structuredClone(state.moveHistory),
      danceHistory: structuredClone(state.danceHistory),
      turnDance: structuredClone(state.turnDance),
      call: state.call,
    };
    const checkpointHash = hashCanonical(state.checkpoint);
    const [move, position, , opening] = state.players.lead.hand;
    state = applyOk(state, {
      type: "PLAY_OPEN",
      role: "lead",
      positionInstanceId: opening!.instanceId,
      moveInstanceId: move!.instanceId,
    });
    state = applyOk(state, {
      type: "TRANSITION",
      role: "lead",
      positionInstanceId: position!.instanceId,
    });
    state = applyOk(state, { type: "END_DANCE", role: "lead", callId: null });
    state.players.lead.money = 5;
    state = applyOk(state, {
      type: "BUY_LESSON",
      role: "lead",
      source: "intermediate",
      cardId: state.market.intermediateDisplay[0]!,
    });
    state = applyOk(state, { type: "UNDO_TURN", role: "lead" });
    expect(
      hashCanonical({
        players: state.players,
        table: state.table,
        shared: state.shared,
        market: state.market,
        phrase: state.phrase,
        moveHistory: state.moveHistory,
        danceHistory: state.danceHistory,
        shuffleState: state.shuffleState,
        nextInstance: state.nextInstance,
        turnDance: state.turnDance,
        signal: state.signal,
        call: state.call,
      }),
    ).toBe(checkpointHash);
    expect(state.phase).toBe("dance");
    expect(state.contentHash).toBeTruthy();
    expect(content.rules.lessonCosts.intermediate).toBe(2);
  });
});
