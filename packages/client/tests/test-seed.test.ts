import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { testSeed } from "./test-seed.js";

/** The golden replays, whose labels `scripts/generate-golden.ts` encodes the same way. */
const replays = JSON.parse(
  readFileSync(new URL("../../engine/fixtures/golden-replays.json", import.meta.url), "utf8"),
) as { id: string; seed: string }[];

describe("the fixed test seed", () => {
  it("encodes a label exactly as the golden replays encode theirs", () => {
    expect(replays.length).toBeGreaterThan(0);
    for (const replay of replays) {
      const label = Number(replay.id.split("-").at(-1));
      expect(testSeed(label)).toBe(replay.seed);
    }
  });
});
