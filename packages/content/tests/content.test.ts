import { describe, expect, it } from "vitest";
import {
  BonusConditionSchema,
  IMPLEMENTED_OPS,
  cardsById,
  canonicalStringify,
  content,
  contentBytes,
  contentHash,
  parseContentBytes,
  sha256Hex,
  verifyContentHash,
  type BonusCondition,
  type FlourishCard,
  type MoveCard,
  type Position,
} from "../src/index.js";

const starters = [
  ["Lead", content.decks.starter],
  ["Follow", content.decks.starterFollow!],
] as const;
type Deck = typeof content.decks.starter;

const count = (entries: readonly { count: number }[]) =>
  entries.reduce((sum, entry) => sum + entry.count, 0);

describe("v1 content", () => {
  it("matches the card-list counts", () => {
    for (const [, starter] of starters) expect(count(starter)).toBe(9);
    expect(count(content.decks.intermediate)).toBe(22);
    expect(count(content.decks.advanced)).toBe(4);
    expect(count(content.decks.full.lead)).toBe(16);
    expect(count(content.decks.full.follow)).toBe(16);
    expect(content.song.cards).toHaveLength(16);
  });

  it("references defined cards and preserves the exact bytes/hash pair", () => {
    const ids = [
      ...content.decks.starter,
      ...content.decks.starterFollow!,
      ...content.decks.intermediate,
      ...content.decks.advanced,
      ...content.decks.full.lead,
      ...content.decks.full.follow,
    ].map((entry) => entry.cardId);
    expect(ids.every((id) => cardsById[id])).toBe(true);
    expect(contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(parseContentBytes(contentBytes)).toEqual(content);
  });

  it("resumes legacy embedded content without adding a preset Position to new games", () => {
    const legacyContent = {
      ...content,
      rules: { ...content.rules, startingPosition: "Open" },
    };
    const legacyBytes = canonicalStringify(legacyContent);
    expect(verifyContentHash(legacyBytes, sha256Hex(legacyBytes))).toEqual(legacyContent);
    expect(content.rules).not.toHaveProperty("startingPosition");
  });

  it("keeps every represented position playable in each fixed deck", () => {
    const positionsById = Object.fromEntries(
      content.cards
        .filter((card) => card.type === "position")
        .map((card) => [card.id, card.position]),
    );
    const movesById = Object.fromEntries(
      content.cards.filter((card) => card.type === "move").map((card) => [card.id, card]),
    );

    for (const deck of [
      content.decks.starter,
      content.decks.starterFollow!,
      content.decks.full.lead,
      content.decks.full.follow,
    ]) {
      const positions = deck
        .map((entry) => positionsById[entry.cardId])
        .filter((position): position is Position => position !== undefined);
      const moves = deck
        .map((entry) => movesById[entry.cardId])
        .filter((move): move is MoveCard => move !== undefined);
      for (const position of positions)
        expect(moves.some((move) => move.positions.includes(position))).toBe(true);
    }
  });

  it("deals each role its own nine cards, with two ways to dance from Closed", () => {
    expect(content.decks.starter).toEqual([
      { cardId: "pos_001", count: 2 },
      { cardId: "pos_002", count: 1 },
      { cardId: "mov_001", count: 1 },
      { cardId: "mov_003", count: 1 },
      { cardId: "mov_004", count: 1 },
      { cardId: "mov_013", count: 1 },
      { cardId: "flo_003", count: 1 },
      { cardId: "rec_001", count: 1 },
    ]);
    expect(content.decks.starterFollow).toEqual([
      { cardId: "pos_001", count: 2 },
      { cardId: "pos_002", count: 1 },
      { cardId: "mov_001", count: 1 },
      { cardId: "mov_002", count: 1 },
      { cardId: "mov_006", count: 1 },
      { cardId: "mov_005", count: 1 },
      { cardId: "flo_003", count: 1 },
      { cardId: "rec_002", count: 1 },
    ]);
    const closedMoves = starters.map(([, starter]) =>
      starter
        .map((entry) => cardsById[entry.cardId]!)
        .filter((card) => card.type === "move" && card.positions.includes("Closed"))
        .map((card) => card.id),
    );
    expect(closedMoves).toEqual([
      ["mov_001", "mov_013"],
      ["mov_001", "mov_006"],
    ]);
  });

  /** What the 126 four-card hands of a starter hold. */
  function openingHands(starter: Deck) {
    const instances = starter.flatMap((entry) =>
      Array.from({ length: entry.count }, () => cardsById[entry.cardId]!),
    );
    const found = {
      hands: 0,
      matchingHands: 0,
      handsWithClosed: 0,
      handsWithClosedMatch: 0,
      handsWithoutPosition: 0,
      handsWithFlourish: 0,
      handsWithRecovery: 0,
    };
    for (let first = 0; first < instances.length; first += 1)
      for (let second = first + 1; second < instances.length; second += 1)
        for (let third = second + 1; third < instances.length; third += 1)
          for (let fourth = third + 1; fourth < instances.length; fourth += 1) {
            const hand = [first, second, third, fourth].map((index) => instances[index]!);
            const positions = hand.filter((card) => card.type === "position");
            const moves = hand.filter((card): card is MoveCard => card.type === "move");
            const dances = (position: Position) =>
              moves.some((move) => move.positions.includes(position));
            found.hands += 1;
            if (positions.some((card) => dances(card.position))) found.matchingHands += 1;
            if (positions.length === 0) found.handsWithoutPosition += 1;
            if (hand.some((card) => card.type === "flourish")) found.handsWithFlourish += 1;
            if (hand.some((card) => card.type === "recovery")) found.handsWithRecovery += 1;
            if (positions.some((card) => card.position === "Closed")) {
              found.handsWithClosed += 1;
              if (dances("Closed")) found.handsWithClosedMatch += 1;
            }
          }
    return found;
  }

  it.each([
    ["Lead", content.decks.starter, 98],
    ["Follow", content.decks.starterFollow!, 102],
  ])("opens the dance from most of the %s's hands", (_role, starter, matchingHands) => {
    expect(openingHands(starter)).toEqual({
      hands: 126,
      matchingHands,
      handsWithClosed: 56,
      handsWithClosedMatch: 36,
      handsWithoutPosition: 15,
      handsWithFlourish: 56,
      handsWithRecovery: 56,
    });
  });

  it("keeps Ponche a phrase-ending accent rather than a Style card", () => {
    const ponche = cardsById["flo_005"];
    expect(ponche).toMatchObject({
      id: "flo_005",
      name: "Ponche",
      tier: "B",
      type: "flourish",
      positions: "any",
      style: 0,
      pose: true,
    });
    expect(content.decks.beginnerSupply).toContain("flo_005");
    const handTwist = cardsById["flo_003"] as FlourishCard;
    expect((ponche as FlourishCard).style).toBeLessThan(handTwist.style);
  });

  it("sends private lessons to the top of the draw pile and group classes to the discard", () => {
    expect(content.rules.lessonToDrawTop).toEqual({
      beginner: false,
      intermediate: true,
      advanced: true,
    });
  });

  it("records the audited entry compatibility for all Moves", () => {
    const expected: Record<string, Position[]> = {
      mov_001: ["Open", "Closed", "Half-Open"],
      mov_002: ["Open", "Half-Open"],
      mov_003: ["Open", "Half-Open"],
      mov_004: ["Open", "Half-Open"],
      mov_005: ["Open", "Half-Open"],
      mov_013: ["Closed", "Half-Closed"],
      mov_006: ["Open", "Closed", "Half-Open", "Half-Closed"],
      mov_007: ["Open", "Closed", "Half-Open", "Half-Closed"],
      mov_008: ["Open", "Closed", "Half-Open", "Half-Closed"],
      mov_009: ["Open", "Half-Open"],
      mov_010: ["Open", "Half-Open"],
      mov_011: ["Open", "Half-Open"],
      mov_012: ["Open", "Half-Open"],
    };

    for (const [id, positions] of Object.entries(expected)) {
      const card = cardsById[id];
      expect(card?.type).toBe("move");
      if (card?.type === "move") expect(card.positions).toEqual(positions);
    }
  });
});

const callRules = () => {
  const rules = content.rules.call;
  if (!rules) throw new Error("The v1 content defines the calls.");
  return rules;
};

/** Could a dancer holding only `deck` answer `condition`, called by a partner holding only `partner`? */
function answerableFromStarter(condition: BonusCondition, deck: Deck, partner: Deck): boolean {
  const starter = deck.map((entry) => cardsById[entry.cardId]!);
  const moves = starter.filter((card): card is MoveCard => card.type === "move");
  const positions = starter.filter((card) => card.type === "position");
  switch (condition.op) {
    case "moveStyleAtLeast":
      return moves.some((move) => move.style >= condition.value);
    case "moveFrom":
      return moves.some((move) =>
        move.positions.some((position) => condition.positions.includes(position)),
      );
    case "flourishPlayed":
      return starter.some((card) => card.type === "flourish");
    case "positionChanged":
      return new Set(positions.map((card) => card.type === "position" && card.position)).size > 1;
    case "partnerPlayedMovePhrase":
      // The starters differ, so an echo needs a Move that both of them hold.
      return moves.some((move) => partner.some((entry) => entry.cardId === move.id));
    default:
      return false;
  }
}

describe("the call · rulebook §7.1", () => {
  it("prints the seven calls with their asks and Style", () => {
    expect(
      callRules().options.map(({ id, name, style, condition }) => ({ id, name, style, condition })),
    ).toEqual([
      {
        id: "call_001",
        name: "Stay with me",
        style: 1,
        condition: { op: "moveStyleAtLeast", value: 0 },
      },
      {
        id: "call_002",
        name: "Open it up",
        style: 2,
        condition: { op: "moveFrom", positions: ["Open", "Half-Open"] },
      },
      { id: "call_003", name: "Change the room", style: 5, condition: { op: "positionChanged" } },
      { id: "call_004", name: "Echo me", style: 5, condition: { op: "partnerPlayedMovePhrase" } },
      {
        id: "call_005",
        name: "Stay close",
        style: 4,
        condition: { op: "moveFrom", positions: ["Closed", "Half-Closed"] },
      },
      { id: "call_006", name: "Style it", style: 5, condition: { op: "flourishPlayed" } },
      {
        id: "call_007",
        name: "Show me something",
        style: 4,
        condition: { op: "moveStyleAtLeast", value: 3 },
      },
    ]);
    for (const option of callRules().options) expect(option.ask.length).toBeGreaterThan(0);
  });

  it("sets the afinque table, the in-the-pocket Style, and the dropped-call cost", () => {
    expect(callRules()).toMatchObject({
      missConnectionCost: 2,
      inPocketStyle: 1,
      afinqueBonus: [0, 0, 1, 1, 2],
      resetAfinqueAtPhraseEnd: true,
    });
  });

  it("prints a favoured call on every 8-count a call can be made on", () => {
    expect(content.song.cards.map((song) => song.favouredCall ?? null)).toEqual([
      "call_001",
      "call_002",
      "call_003",
      "call_005",
      "call_005",
      "call_004",
      "call_006",
      null,
      "call_003",
      "call_004",
      "call_007",
      "call_006",
      "call_004",
      "call_006",
      "call_006",
      null,
    ]);
    const ids = new Set(callRules().options.map((option) => option.id));
    for (const song of content.song.cards)
      if (song.favouredCall) expect(ids.has(song.favouredCall)).toBe(true);
  });

  it.each([
    ["Lead", content.decks.starter, content.decks.starterFollow!],
    ["Follow", content.decks.starterFollow!, content.decks.starter],
  ])(
    "only favours a call the %s's starter can answer before the montuno",
    (_role, deck, partner) => {
      const options = new Map(callRules().options.map((option) => [option.id, option]));
      for (const song of content.song.cards.slice(0, 8)) {
        if (!song.favouredCall) continue;
        const option = options.get(song.favouredCall)!;
        expect({
          song: song.id,
          call: option.id,
          answerable: answerableFromStarter(option.condition, deck, partner),
        }).toEqual({ song: song.id, call: option.id, answerable: true });
      }
      expect(content.song.cards.slice(0, 8).map((song) => song.favouredCall)).not.toContain(
        "call_007",
      );
    },
  );

  it("implements every condition the content asks for", () => {
    const used: BonusCondition["op"][] = [
      ...content.song.cards.flatMap((song) => song.bonuses.map((bonus) => bonus.condition.op)),
      ...callRules().options.map((option) => option.condition.op),
    ];
    for (const op of used) expect(IMPLEMENTED_OPS).toContain(op);
    // The list is the engine's side of the bargain, so it has to name the whole union: an op
    // the schema accepts and the list omits would pass the loop above by never being used.
    expect([...IMPLEMENTED_OPS].sort()).toEqual(
      BonusConditionSchema.options.map((option) => option.shape.op.value).sort(),
    );
  });

  it("describes every song card with the numbers it actually awards", () => {
    for (const song of content.song.cards)
      for (const { effect } of song.bonuses) {
        if (effect.style > 0) expect(song.description).toContain(`+${effect.style} Style`);
        if (effect.connection > 0)
          expect(song.description).toContain(`+${effect.connection} Connection`);
      }
  });

  it("builds the montuno's crescendo out of the song card Style", () => {
    const styleOf = (index: number) => content.song.cards[index]!.bonuses[0]!.effect.style;
    const cuerpo = content.song.cards
      .slice(0, 8)
      .reduce((sum, _, index) => sum + styleOf(index), 0);
    const montuno = content.song.cards
      .slice(8)
      .reduce((sum, _, index) => sum + styleOf(index + 8), 0);
    expect(montuno).toBeGreaterThan(cuerpo * 2);
    expect(styleOf(15)).toBe(7);
  });

  it("still parses and verifies content stored before the call existed", () => {
    const legacyRules = { ...content.rules };
    delete legacyRules.call;
    delete legacyRules.lessonToDrawTop;
    const legacy = {
      ...content,
      rules: legacyRules,
      cards: content.cards.filter((card) => card.id !== "flo_005"),
      song: {
        ...content.song,
        cards: content.song.cards.map((song) => {
          const stored = { ...song };
          delete stored.favouredCall;
          return stored;
        }),
      },
    };
    const legacyBytes = canonicalStringify(legacy);
    const resumed = verifyContentHash(legacyBytes, sha256Hex(legacyBytes));
    expect(resumed.rules.call).toBeUndefined();
    expect(resumed.rules.lessonToDrawTop).toBeUndefined();
    expect(resumed.song.cards[0]!.favouredCall).toBeUndefined();
  });
});
