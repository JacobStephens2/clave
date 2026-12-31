import type * as Content from "@clave/content";
import { describe, expect, it, vi } from "vitest";
import { createEnvelope, envelopeSnapshot, rehydrateEnvelope } from "../src/index.js";
import { testSeed } from "./helpers.js";

// The bundled content prints no levels, so this file plays a set that does.
vi.mock("@clave/content", async (importOriginal) => {
  const original = await importOriginal<typeof Content>();
  const levelled: Content.ContentSet = {
    ...original.content,
    rules: { ...original.content.rules, awkwardConnectionCost: 1 },
    levels: [
      { id: "lvl_001", name: "Social", description: "The game as printed.", rules: {} },
      {
        id: "lvl_002",
        name: "Practice",
        description: "More room for error.",
        rules: { initialConnection: 7, awkwardConnectionCost: null, missConnectionCost: 0 },
      },
    ],
    defaultLevel: "lvl_001",
  };
  return {
    ...original,
    contentForLevel: (levelId?: string) => original.resolveLevel(levelled, levelId),
  };
});

const seed = testSeed(8);

describe("a game created at a level", () => {
  it("plays and publishes that level's rules", () => {
    const envelope = createEnvelope({ seed, level: "lvl_002" });
    expect(envelope.state.shared.connection).toBe(7);
    expect(envelope.state.contentHash).toBe(envelope.contentHash);
    const { rules } = envelopeSnapshot(envelope, "lead");
    expect(rules).toMatchObject({
      level: { id: "lvl_002", name: "Practice" },
      initialConnection: 7,
      awkwardConnectionCost: null,
      call: { missConnectionCost: 0 },
    });
  });

  it("takes the default level when none is chosen", () => {
    const { rules } = envelopeSnapshot(createEnvelope({ seed }), "follow");
    expect(rules).toMatchObject({
      level: { id: "lvl_001", name: "Social" },
      awkwardConnectionCost: 1,
    });
  });

  it("keeps its level when it is stored and resumed", () => {
    const envelope = createEnvelope({ seed, level: "lvl_002" });
    const resumed = rehydrateEnvelope(JSON.parse(JSON.stringify(envelope)));
    expect(resumed).toEqual({ kind: "resumed", envelope, detail: null });
    expect(envelopeSnapshot(resumed.envelope, "lead").rules.level?.id).toBe("lvl_002");
  });

  it("refuses a level the content does not print", () => {
    expect(() => createEnvelope({ seed, level: "lvl_009" })).toThrow("no level lvl_009");
  });
});
