import { describe, expect, it } from "vitest";
import {
  canonicalStringify,
  ContentSetSchema,
  LevelSchema,
  content,
  contentForLevel,
  parseContentBytes,
  resolveLevel,
  sha256Hex,
  verifyContentHash,
  type ContentSet,
} from "../src/index.js";

const levels: ContentSet["levels"] = [
  { id: "lvl_001", name: "Social", description: "The game as printed.", rules: {} },
  {
    id: "lvl_002",
    name: "Festival",
    description: "Less room for error.",
    rules: { initialConnection: 3, awkwardConnectionCost: 2, missConnectionCost: 2 },
  },
  {
    id: "lvl_003",
    name: "Practice",
    description: "The basic is free.",
    rules: { awkwardConnectionCost: 0 },
  },
];
/** Every card and rule as printed, with none of the fields that games stored before levels lack. */
function withoutLevels(): ContentSet {
  const rest = { ...content };
  delete rest.levels;
  delete rest.defaultLevel;
  return rest;
}

const base: ContentSet = {
  ...content,
  rules: { ...content.rules, awkwardConnectionCost: 1 },
  levels,
  defaultLevel: "lvl_001",
};

describe("optional content fields", () => {
  it("adds nothing to content that prints none of them, so stored hashes still verify", () => {
    const rules = { ...content.rules };
    delete rules.awkwardConnectionCost;
    delete rules.awkwardFreeWhenHoldTaken;
    const decks = { ...content.decks };
    delete decks.starterFollow;
    const cards = content.cards.map((card) => {
      const stored = { ...card };
      if (stored.type === "position") delete stored.moveStyle;
      return stored;
    });
    const older = { ...withoutLevels(), rules, decks, cards };
    const bytes = canonicalStringify(older);
    expect(verifyContentHash(bytes, sha256Hex(bytes))).toEqual(older);
    expect(canonicalStringify(parseContentBytes(bytes))).toBe(bytes);
    expect(resolveLevel(older).content).toBe(older);
  });

  it("keeps every new field through a parse", () => {
    const full = {
      ...base,
      cards: base.cards.map((card) =>
        card.type === "position" ? { ...card, moveStyle: 1 } : card,
      ),
      decks: { ...base.decks, starterFollow: [{ cardId: "pos_001", count: 8 }] },
    };
    expect(ContentSetSchema.parse(full)).toEqual(full);
  });
});

describe("levels", () => {
  it("sets the default level without changing a rule it does not override", () => {
    const { content: resolved } = resolveLevel(base);
    expect(resolved).toEqual({ ...base, level: "lvl_001" });
  });

  it("merges one level's overrides into the rules and hashes the result as its own content", () => {
    const resolved = resolveLevel(base, "lvl_002");
    expect(resolved.content.level).toBe("lvl_002");
    expect(resolved.content.rules).toEqual({
      ...base.rules,
      initialConnection: 3,
      awkwardConnectionCost: 2,
      call: { ...base.rules.call, missConnectionCost: 2 },
    });
    expect(verifyContentHash(resolved.contentBytes, resolved.contentHash)).toEqual(
      resolved.content,
    );
    expect(resolved.contentHash).not.toBe(resolveLevel(base).contentHash);
    // The base is shared by every level, so none of them may write to it.
    expect(base.rules.call?.missConnectionCost).toBe(content.rules.call?.missConnectionCost);
  });

  it.each([0, null])("takes the awkward cost out of the game when overridden with %s", (cost) => {
    const [first] = levels;
    const removed = {
      ...base,
      levels: [{ ...first!, rules: { awkwardConnectionCost: cost } }],
    };
    expect(resolveLevel(removed).content.rules).not.toHaveProperty("awkwardConnectionCost");
  });

  it("refuses a level that is not printed, a second level, and any other rule", () => {
    expect(() => resolveLevel(base, "lvl_009")).toThrow("no level lvl_009");
    expect(() => contentForLevel("lvl_009")).toThrow("no level lvl_009");
    expect(() => resolveLevel(resolveLevel(base).content, "lvl_002")).toThrow("already at level");
    expect(LevelSchema.safeParse({ ...levels[0]!, rules: { handSize: 5 } }).success).toBe(false);
    expect(LevelSchema.safeParse({ ...levels[0]!, id: "level_1" }).success).toBe(false);
  });

  it("prints three levels, plays the middle one unless told otherwise, and none is its own rules", () => {
    expect(content.levels?.map(({ id, name }) => [id, name])).toEqual([
      ["lvl_001", "Class Night"],
      ["lvl_002", "Social"],
      ["lvl_003", "Showcase"],
    ]);
    expect(content.defaultLevel).toBe("lvl_002");
    expect(content).not.toHaveProperty("level");
    const numbers = (levelId?: string) => {
      const { rules } = contentForLevel(levelId).content;
      return [
        rules.initialConnection,
        rules.awkwardConnectionCost ?? 0,
        rules.call!.missConnectionCost,
      ];
    };
    expect(numbers("lvl_001")).toEqual([4, 0, 1]);
    expect(numbers()).toEqual([3, 1, 2]);
    expect(numbers("lvl_003")).toEqual([3, 2, 2]);
    // The default level plays the rules exactly as printed.
    expect(contentForLevel().content.rules).toEqual(content.rules);
  });

  it("resolves the bundled content once", () => {
    expect(contentForLevel()).toBe(contentForLevel());
  });
});
