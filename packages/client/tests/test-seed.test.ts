import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { testSeed } from "./test-seed.js";

/** The golden replays, whose labels `scripts/generate-golden.ts` encodes the same way. */
const replays = JSON.parse(
  readFileSync(new URL("../../engine/fixtures/golden-replays.json", import.meta.url), "utf8"),
) as { id: string; seed: string }[];

describe("the fixed test seed", () => {
  it("is a 32-byte lowercase hex shuffle stream seed", () => {
    // The form new hot-seat games mint (ADR 0002), fixed here so deals repeat. Label
    // 0xab exercises the a-f letters an uppercase encoding would break.
    for (const label of [0, 7, 42, 151, 0xab, 1031]) {
      expect(testSeed(label)).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(testSeed(0xab)).toBe("00000000000000000000000000000000000000000000000000000000000000ab");
  });

  it("encodes a label exactly as the golden replays encode theirs", () => {
    expect(replays.length).toBeGreaterThan(0);
    for (const replay of replays) {
      const label = Number(replay.id.split("-").at(-1));
      expect(testSeed(label)).toBe(replay.seed);
    }
  });
});
