import { content } from "@clave/content";
import { describe, expect, it } from "vitest";
import { snapshotFor, type GameState } from "../src/index.js";
import { applyOk, readyGame, setHand } from "./helpers.js";

describe("visibility and signaling · rulebook §9", () => {
  it("exposes only the viewer's hand and neither deck order", () => {
    const state = readyGame();
    const discarded = state.players.lead.hand.shift()!;
    state.players.lead.discardPile.push(discarded);
    const snapshot = snapshotFor(state, "lead", content);
    expect(snapshot.self.hand.map((entry) => entry.instanceId)).toEqual(
      state.players.lead.hand.map((entry) => entry.instanceId),
    );
    expect(snapshot.self.discard.map((entry) => entry.instanceId)).toEqual([discarded.instanceId]);
    expect(snapshot.partner.handCount).toBe(state.players.follow.hand.length);
    expect(JSON.stringify(snapshot)).not.toContain(state.players.follow.hand[0]!.instanceId);
    expect(snapshot.self).not.toHaveProperty("drawPile");
    expect(snapshot.partner).not.toHaveProperty("drawPile");

    const partnerSnapshot = snapshotFor(state, "follow", content);
    expect(partnerSnapshot.partner.discardCount).toBe(1);
    expect(JSON.stringify(partnerSnapshot)).not.toContain(discarded.instanceId);
  });

  it("carries no seed or shuffle stream state for either role", () => {
    const state = readyGame("0123456789abcdef".repeat(4));
    for (const role of ["lead", "follow"] as const) {
      const snapshot = snapshotFor(state, role, content);
      expect(snapshot).not.toHaveProperty("seed");
      expect(snapshot).not.toHaveProperty("shuffleState");
      const json = JSON.stringify(snapshot);
      expect(json).not.toContain(state.seed);
      expect(json).not.toContain(state.seed.slice(0, 32));
      expect(json).not.toContain("shuffleState");
      expect(json).not.toContain("counters");
      for (const domain of [
        "starter-lead",
        "starter-follow",
        "market-intermediate",
        "market-advanced",
        "mulligan-lead",
        "mulligan-follow",
        "discard-lead",
        "discard-follow",
      ])
        expect(json).not.toContain(domain);
      expect(snapshot.gameId).not.toContain(state.seed.slice(0, 32));
    }
  });

  it("reveals exactly the signaled card", () => {
    const state = readyGame();
    state.signal = { role: "lead", instanceId: state.players.lead.hand[0]!.instanceId };
    const partner = snapshotFor(state, "follow", content);
    expect(partner.signal?.card.instanceId).toBe(state.signal.instanceId);
    expect(JSON.stringify(partner)).not.toContain(state.players.lead.hand[1]!.instanceId);
  });

  it("shows both players the same public phrase choreography without card instances", () => {
    let state = readyGame();
    state = applyOk(state, { type: "END_DANCE", role: "lead", callId: null });
    const lead = snapshotFor(state, "lead", content);
    const follow = snapshotFor(state, "follow", content);
    expect(lead.danceHistory).toEqual(follow.danceHistory);
    expect(lead.danceHistory).toEqual([
      expect.objectContaining({
        phrase: 1,
        count: 1,
        role: "lead",
        outcome: "basic",
        move: null,
        position: null,
        flourish: null,
      }),
    ]);
    expect(JSON.stringify(lead.danceHistory)).not.toContain("lead-");
  });

  it("shows both players each deck's whole composition and not where any card is", () => {
    let state = readyGame();
    const counts = (deck: typeof content.decks.starter) =>
      Object.fromEntries(deck.map(({ cardId, count }) => [cardId, count]));
    expect(snapshotFor(state, "lead", content).decks).toEqual({
      lead: counts(content.decks.starter),
      follow: counts(content.decks.starterFollow!),
    });

    // Cards on the floor and in the discard pile are still in their owner's deck.
    setHand(state, "lead", ["pos_001", "mov_002"]);
    state.checkpoint!.players = structuredClone(state.players);
    const dealt = snapshotFor(state, "lead", content).decks;
    const [position, move] = state.players.lead.hand;
    state = applyOk(state, {
      type: "PLAY_OPEN",
      role: "lead",
      positionInstanceId: position!.instanceId,
      moveInstanceId: move!.instanceId,
    });
    expect(snapshotFor(state, "follow", content).decks).toEqual(dealt);
    state = applyOk(state, { type: "END_DANCE", role: "lead", callId: null });
    state = applyOk(state, {
      type: "BUY_LESSON",
      role: "lead",
      source: "beginner",
      cardId: "rec_001",
    });
    const learned = { ...dealt.lead, rec_001: (dealt.lead.rec_001 ?? 0) + 1 };
    const { decks } = snapshotFor(state, "follow", content);
    expect(decks).toEqual({ lead: learned, follow: dealt.follow });
    const catalog = content.cards.map(({ id }) => id);
    const order = Object.keys(decks.lead).map((id) => catalog.indexOf(id));
    expect(order).toEqual([...order].sort((left, right) => left - right));
    state = applyOk(state, { type: "UNDO_TURN", role: "lead" });
    expect(snapshotFor(state, "follow", content).decks).toEqual(dealt);
  });

  /** The Lead, with money to spend, at the lesson step of count 1. */
  function leadLesson(): GameState {
    const state = readyGame();
    state.players.lead.money = 9;
    state.checkpoint!.players.lead.money = 9;
    // Room for the basics these tests dance, each of which costs Connection.
    state.shared.connection = content.rules.maximumConnection;
    state.checkpoint!.shared.connection = content.rules.maximumConnection;
    return applyOk(state, { type: "END_DANCE", role: "lead", callId: null });
  }

  it("says which private lesson is certainly in a hand, until that player's next turn ends", () => {
    let state = leadLesson();
    const cardId = state.market.intermediateDisplay[0]!;
    const buy = { type: "BUY_LESSON", role: "lead", source: "intermediate", cardId } as const;
    const nothing = { lead: null, follow: null };

    // Bought but not drawn yet, then taken back.
    const undone = applyOk(applyOk(state, buy), { type: "UNDO_TURN", role: "lead" });
    let kept = applyOk(undone, { type: "END_DANCE", role: "lead", callId: null });
    kept = applyOk(kept, { type: "END_LESSON", role: "lead" });
    expect(snapshotFor(kept, "follow", content).justLearned).toEqual(nothing);

    state = applyOk(state, buy);
    expect(snapshotFor(state, "follow", content).justLearned).toEqual(nothing);
    state = applyOk(state, { type: "END_LESSON", role: "lead" });
    expect(state.players.lead.hand.map((entry) => entry.cardId)).toContain(cardId);
    for (const role of ["lead", "follow"] as const)
      expect(snapshotFor(state, role, content).justLearned).toEqual({ lead: cardId, follow: null });

    state = applyOk(state, { type: "END_DANCE", role: "follow", callId: null });
    state = applyOk(state, { type: "END_LESSON", role: "follow" });
    state = applyOk(state, { type: "END_DANCE", role: "lead", callId: null });
    expect(snapshotFor(state, "follow", content).justLearned.lead).toBe(cardId);
    state = applyOk(state, { type: "END_LESSON", role: "lead" });
    expect(snapshotFor(state, "follow", content).justLearned).toEqual(nothing);
  });

  it("does not name a lesson that went to the discard pile", () => {
    let state = leadLesson();
    state = applyOk(state, {
      type: "BUY_LESSON",
      role: "lead",
      source: "beginner",
      cardId: "rec_001",
    });
    state = applyOk(state, { type: "END_LESSON", role: "lead" });
    expect(snapshotFor(state, "follow", content).justLearned.lead).toBeNull();
  });

  it("reads the decks and lessons the same however the hidden cards lie", () => {
    let state = leadLesson();
    state = applyOk(state, {
      type: "BUY_LESSON",
      role: "lead",
      source: "intermediate",
      cardId: state.market.intermediateDisplay[0]!,
    });
    state = applyOk(state, { type: "END_LESSON", role: "lead" });
    const shuffled = structuredClone(state);
    for (const player of [shuffled.players.lead, shuffled.players.follow]) {
      const hidden = [...player.discardPile, ...player.drawPile, ...player.hand].reverse();
      player.hand = hidden.splice(0, player.hand.length);
      player.drawPile = hidden.splice(0, player.drawPile.length);
      player.discardPile = hidden;
    }
    expect(shuffled.players.lead.hand).not.toEqual(state.players.lead.hand);
    for (const role of ["lead", "follow"] as const) {
      const before = snapshotFor(state, role, content);
      const after = snapshotFor(shuffled, role, content);
      expect(JSON.stringify(after.decks)).toBe(JSON.stringify(before.decks));
      expect(after.justLearned).toEqual(before.justLearned);
      expect(JSON.stringify([before.decks, before.justLearned])).not.toMatch(/(lead|follow)-\d/);
    }
  });

  it("shows both players the same standing call and still no partner hand", () => {
    let state = readyGame();
    setHand(state, "lead", ["pos_001", "mov_002"]);
    const [position, move] = state.players.lead.hand;
    state = applyOk(state, {
      type: "PLAY_OPEN",
      role: "lead",
      positionInstanceId: position!.instanceId,
      moveInstanceId: move!.instanceId,
    });
    state = applyOk(state, { type: "END_DANCE", role: "lead", callId: "call_005" });
    state = applyOk(state, { type: "END_LESSON", role: "lead" });
    const lead = snapshotFor(state, "lead", content);
    const follow = snapshotFor(state, "follow", content);
    expect(lead.call).toEqual(follow.call);
    expect(JSON.stringify(lead.call)).toBe(JSON.stringify(follow.call));
    expect(lead.calls).toEqual(follow.calls);
    // The projections judge the active player's dance too, so they read the same for both.
    expect(JSON.stringify(lead.afinque)).toBe(JSON.stringify(follow.afinque));
    expect(JSON.stringify(lead.turn)).toBe(JSON.stringify(follow.turn));
    // `met` judges the answerer's dance, not the viewer's, so both roles read the same.
    expect(lead.call?.met).toBe(false);
    expect(JSON.stringify(lead)).not.toContain(state.players.follow.hand[0]!.instanceId);
    expect(JSON.stringify(follow)).not.toContain(state.players.lead.hand[0]!.instanceId);
  });
});
