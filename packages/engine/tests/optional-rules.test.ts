import { content, type ContentSet, type DanceCard } from "@clave/content";
import { describe, expect, it } from "vitest";
import { createGame, snapshotFor, type GameAction, type GameState } from "../src/index.js";
import { applyOk, readyGame, setHand, testSeed } from "./helpers.js";

/** The bundled content with `moveStyle` on some Positions, and some rules changed. */
function patched(
  extras: Record<string, { moveStyle: number }>,
  rules: Partial<ContentSet["rules"]> = {},
): ContentSet {
  return {
    ...content,
    rules: { ...content.rules, ...rules },
    cards: content.cards.map((card) => ({ ...card, ...extras[card.id] }) as DanceCard),
  };
}

const awkward = patched({}, { awkwardConnectionCost: 1, awkwardFreeWhenHoldTaken: true });
/** Content that charges a hold taken on an empty floor like any other quiet 8-count. */
const strict = patched({}, { awkwardConnectionCost: 1, awkwardFreeWhenHoldTaken: undefined });
/** Content that prints no awkward cost, as every game stored before it does. */
const free = patched({}, { awkwardConnectionCost: undefined });
const messages = (state: GameState) => state.log.map((entry) => entry.message);

/** The Follow's count 2, on the Lead's Open floor, with `callId` standing over it if given. */
function followTurn(set: ContentSet, hand: string[], callId: string | null = null): GameState {
  let state = readyGame(testSeed(42), set);
  setHand(state, "lead", ["pos_001", "mov_002"]);
  const [position, move] = state.players.lead.hand;
  for (const action of [
    {
      type: "PLAY_OPEN",
      role: "lead",
      positionInstanceId: position!.instanceId,
      moveInstanceId: move!.instanceId,
    },
    { type: "END_DANCE", role: "lead", callId },
    { type: "END_LESSON", role: "lead" },
  ] satisfies GameAction[])
    state = applyOk(state, action, set);
  setHand(state, "follow", hand);
  state.checkpoint!.players = structuredClone(state.players);
  return state;
}

/** `state` after the active player plays the first card in hand printed as `cardId`. */
function play(
  state: GameState,
  set: ContentSet,
  type: "PLAY_MOVE" | "ADJUST" | "TRANSITION" | "COVER_CALL",
  cardId: string,
): GameState {
  return applyOk(state, cardAction(state, type, cardId), set);
}

function cardAction(
  state: GameState,
  type: "PLAY_MOVE" | "ADJUST" | "TRANSITION" | "COVER_CALL",
  cardId: string,
): GameAction {
  const role = state.activeRole;
  const id = state.players[role].hand.find((entry) => entry.cardId === cardId)!.instanceId;
  switch (type) {
    case "PLAY_MOVE":
      return { type, role, moveInstanceId: id };
    case "COVER_CALL":
      return { type, role, recoveryInstanceId: id };
    default:
      return { type, role, positionInstanceId: id };
  }
}

function end(state: GameState, set: ContentSet, callId: string | null = null): GameState {
  return applyOk(state, { type: "END_DANCE", role: state.activeRole, callId }, set);
}

describe("a Position's moveStyle", () => {
  const set = patched({ pos_001: { moveStyle: 2 }, pos_002: { moveStyle: 5 } });

  it("pays a Move danced from it, whether it opens the dance or was already the floor", () => {
    const state = followTurn(set, ["mov_002"]);
    // The Lead opened from Open: 1 printed Style and 2 from the Position.
    expect(state.shared.style).toBe(3);
    const danced = play(state, set, "PLAY_MOVE", "mov_002");
    expect(danced.shared.style).toBe(6);
    expect(messages(danced).slice(-2)).toEqual([
      "Follow danced Follow Left Turn for 1 Style.",
      "Dancing from Open adds 2 Style.",
    ]);
  });

  it("pays for the Position danced from, not the one transitioned to", () => {
    let state = play(followTurn(set, ["mov_002", "pos_002"]), set, "PLAY_MOVE", "mov_002");
    const before = state.shared.style;
    state = play(state, set, "TRANSITION", "pos_002");
    expect(state.shared.style).toBe(before);
  });

  it("pays the Position a hold was adjusted to, and nothing for the hold itself", () => {
    let state = followTurn(set, ["pos_002", "mov_013"]);
    const before = state.shared.style;
    state = play(state, set, "ADJUST", "pos_002");
    expect(state.shared.style).toBe(before);
    expect(play(state, set, "PLAY_MOVE", "mov_013").shared.style).toBe(before + 2 + 5);
  });

  it("never makes a Move worth more to a call or a song card than it prints", () => {
    const state = play(followTurn(set, ["mov_002"], "call_007"), set, "PLAY_MOVE", "mov_002");
    expect(state.turnDance.moveStyle).toBe(1);
    expect(snapshotFor(state, "follow", set).call?.met).toBe(false);
    expect(end(state, set).turnDance.callDropped).toBe(true);
  });
});

describe("the awkward cost", () => {
  it("charges the basic and an adjusted hold alone, after the song card pays, and breaks the afinque", () => {
    const basic = followTurn(awkward, []);
    basic.shared.afinque = 2;
    const { connection } = basic.shared;
    expect(snapshotFor(basic, "follow", awkward).turn.ifEndedNow).toEqual({
      style: 0,
      connection: -1,
      lost: false,
    });
    const ended = end(basic, awkward);
    expect(ended.shared).toMatchObject({ connection: connection - 1, afinque: 0 });
    expect(ended.turnDance.rung).toBe("awkward");
    expect(ended.phrase.droppedCall).toBe(false);
    expect(messages(ended).at(-1)).toBe("The 8-count goes by without a Move: −1 Connection.");

    const held = play(followTurn(awkward, ["pos_002"]), awkward, "ADJUST", "pos_002");
    expect(end(held, awkward).shared.connection).toBe(connection - 1);

    // "Stay close" pays +1 Connection for playing no Position, which the basic also earns.
    const paid = followTurn(awkward, []);
    paid.songIndex = 4;
    paid.currentSongId = "song_005";
    paid.shared.connection = 1;
    expect(end(paid, awkward)).toMatchObject({ status: "playing", shared: { connection: 1 } });
  });

  it("spares a hold taken on a floor that was empty when the 8-count began", () => {
    const opening = readyGame(testSeed(42), awkward);
    setHand(opening, "lead", ["pos_001"]);
    opening.shared.afinque = 2;
    const { connection } = opening.shared;
    // The basic on that same empty floor still pays.
    expect(end(opening, awkward).shared.connection).toBe(connection - 1);

    const held = play(opening, awkward, "ADJUST", "pos_001");
    expect(snapshotFor(held, "lead", awkward).turn.ifEndedNow).toMatchObject({ connection: 0 });
    for (const callId of [null, "call_001"]) {
      const ended = end(held, awkward, callId);
      expect(ended.shared).toMatchObject({ connection, afinque: 0 });
      expect(ended.turnDance.rung).toBe("awkward");
      expect(messages(ended)).not.toContain("The 8-count goes by without a Move: −1 Connection.");
    }

    // At the last Connection it is what keeps the dance alive.
    held.shared.connection = 1;
    expect(end(held, awkward)).toMatchObject({ status: "playing", shared: { connection: 1 } });
  });

  it("charges a taken hold too where the content does not spare it", () => {
    const opening = readyGame(testSeed(42), strict);
    setHand(opening, "lead", ["pos_001"]);
    expect(snapshotFor(opening, "lead", strict).rules.awkwardFreeWhenHoldTaken).toBe(false);
    const held = play(opening, strict, "ADJUST", "pos_001");
    expect(end(held, strict).shared.connection).toBe(opening.shared.connection - 1);
  });

  it("charges nothing for an 8-count that danced, or where the content prints no cost", () => {
    const danced = play(followTurn(awkward, ["mov_002"]), awkward, "PLAY_MOVE", "mov_002");
    expect(end(danced, awkward).shared.connection).toBe(danced.shared.connection);
    const basic = followTurn(free, []);
    expect(end(basic, free).shared.connection).toBe(basic.shared.connection);
  });

  it("charges the basic that makes a call too", () => {
    const state = followTurn(awkward, []);
    const called = end(state, awkward, "call_001");
    expect(called.shared.connection).toBe(state.shared.connection - 1);
    expect(called.call?.callId).toBe("call_001");
  });

  it("charges only the drop when the basic drops a call, even a dearer or a free one", () => {
    for (const missConnectionCost of [0, 1, 2]) {
      const set = patched(
        {},
        { awkwardConnectionCost: 1, call: { ...content.rules.call!, missConnectionCost } },
      );
      const state = followTurn(set, [], "call_001");
      expect(end(state, set).shared.connection).toBe(state.shared.connection - missConnectionCost);
    }
  });

  it("charges nothing when a Recovery covered the call and no Move followed", () => {
    const state = followTurn(awkward, ["rec_001"], "call_005");
    const ended = end(play(state, awkward, "COVER_CALL", "rec_001"), awkward);
    expect(ended.shared.connection).toBe(state.shared.connection);
    expect(ended.danceHistory.at(-1)).toMatchObject({ rung: "recovered", callOutcome: "covered" });
  });

  it("charges only the stumble for a stumble", () => {
    const state = followTurn(awkward, []);
    const stumbled = applyOk(
      state,
      { type: "STUMBLE", role: "follow", recoveryInstanceId: null },
      awkward,
    );
    expect(stumbled.shared.connection).toBe(
      state.shared.connection - content.rules.stumble.defaultConnectionCost,
    );
  });

  it("loses the dance with the last Connection, as a dropped call does, and makes no call", () => {
    const state = followTurn(awkward, []);
    state.shared.connection = 1;
    state.shared.afinque = 2;
    expect(snapshotFor(state, "follow", awkward).turn).toMatchObject({
      ifEndedNow: { connection: -1, lost: true },
      ifCalledNow: { lost: true, nextAnswer: null },
    });
    expect(end(state, awkward, "call_001")).toMatchObject({
      status: "lost",
      phase: "terminal",
      terminalReason: "Connection reached 0.",
      finalScore: state.shared.style,
      checkpoint: null,
      call: null,
      shared: { connection: 0, afinque: 0 },
    });
  });
});

describe("the Follow's own starter", () => {
  const counts = (deck: ContentSet["decks"]["starter"]) =>
    Object.fromEntries(deck.map(({ cardId, count }) => [cardId, count]));

  it("deals each role its own deck", () => {
    const { decks } = snapshotFor(createGame({ seed: testSeed(5), content }), "lead", content);
    expect(decks.lead).toEqual(counts(content.decks.starter));
    expect(decks.follow).toEqual(counts(content.decks.starterFollow!));
    expect(decks.follow).not.toEqual(decks.lead);
  });

  it("deals both the same one when the content prints only one", () => {
    const decks = { ...content.decks };
    delete decks.starterFollow;
    const set = { ...content, decks };
    const view = snapshotFor(createGame({ seed: testSeed(5), content: set }), "lead", set);
    expect(view.decks.follow).toEqual(view.decks.lead);
  });
});
