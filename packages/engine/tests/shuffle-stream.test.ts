import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { describe, expect, it } from "vitest";
import {
  createShuffleStreamState,
  shuffleFromStream,
  shuffleSeedFromLegacySeed,
  ShuffleSeedSchema,
  ShuffleStreamStateSchema,
  type ShuffleStreamState,
} from "../src/index.js";

// The golden permutations below come from the independent implementation of ADR 0002
// in scripts/shuffle-stream-vectors.py (Python standard library), not from this module.
// `python3 scripts/shuffle-stream-vectors.py` re-prints them.
const SEED = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const LONG_SEED =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f" +
  "202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f";
const TEN = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

describe("shuffle stream · published vectors", () => {
  it("matches FIPS 180-4 SHA-256 for 'abc'", () => {
    expect(bytesToHex(sha256(new TextEncoder().encode("abc")))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("matches RFC 4231 HMAC-SHA-256 test cases 1 and 2", () => {
    expect(
      bytesToHex(hmac(sha256, hexToBytes("0b".repeat(20)), new TextEncoder().encode("Hi There"))),
    ).toBe("b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7");
    expect(
      bytesToHex(
        hmac(
          sha256,
          new TextEncoder().encode("Jefe"),
          new TextEncoder().encode("what do ya want for nothing?"),
        ),
      ),
    ).toBe("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
  });

  it("matches RFC 5869 HKDF-SHA-256 test case 1", () => {
    const okm = hkdf(
      sha256,
      hexToBytes("0b".repeat(22)),
      hexToBytes("000102030405060708090a0b0c"),
      hexToBytes("f0f1f2f3f4f5f6f7f8f9"),
      42,
    );
    expect(bytesToHex(okm)).toBe(
      "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf" + "34007208d5b887185865",
    );
  });

  it("produces the ADR 0002 golden permutations per domain and counter", () => {
    const first = shuffleFromStream(TEN, {
      seed: SEED,
      state: createShuffleStreamState(),
      domain: "starter-lead",
    });
    expect(first.items).toEqual([6, 3, 0, 5, 2, 9, 7, 4, 1, 8]);
    expect(first.state).toEqual({ version: 1, counters: { "starter-lead": 2 } });

    const second = shuffleFromStream(TEN, {
      seed: SEED,
      state: first.state,
      domain: "starter-lead",
    });
    expect(second.items).toEqual([8, 3, 1, 0, 2, 4, 5, 6, 7, 9]);
    expect(second.state.counters["starter-lead"]).toBe(4);

    const otherDomain = shuffleFromStream(TEN, {
      seed: SEED,
      state: createShuffleStreamState(),
      domain: "starter-follow",
    });
    expect(otherDomain.items).toEqual([0, 1, 2, 3, 7, 9, 8, 5, 4, 6]);
  });

  it("produces the ADR 0002 golden permutation for a 52-card shuffle", () => {
    const fiftyTwo = Array.from({ length: 52 }, (_, index) => index);
    const result = shuffleFromStream(fiftyTwo, {
      seed: SEED,
      state: createShuffleStreamState(),
      domain: "market",
    });
    expect(result.items).toEqual([
      4, 38, 34, 18, 39, 7, 13, 30, 43, 28, 6, 19, 8, 15, 44, 46, 10, 17, 40, 1, 31, 2, 23, 0, 12,
      45, 32, 3, 27, 5, 48, 47, 14, 24, 26, 16, 50, 49, 41, 25, 36, 29, 9, 33, 37, 20, 21, 35, 11,
      22, 51, 42,
    ]);
    expect(result.state.counters["market"]).toBe(7);
  });

  it("encodes counters past 2^32 as 8-byte big-endian block indexes", () => {
    const result = shuffleFromStream(TEN, {
      seed: SEED,
      state: { version: 1, counters: { "starter-lead": 4_294_967_301 } },
      domain: "starter-lead",
    });
    expect(result.items).toEqual([9, 0, 5, 8, 4, 6, 2, 1, 3, 7]);
    expect(result.state.counters["starter-lead"]).toBe(4_294_967_303);
  });

  it("keys on the full seed, so a longer seed shuffles differently from its prefix", () => {
    const result = shuffleFromStream(TEN, {
      seed: LONG_SEED,
      state: createShuffleStreamState(),
      domain: "starter-lead",
    });
    expect(result.items).toEqual([4, 3, 9, 7, 5, 6, 1, 8, 2, 0]);
  });
});

describe("shuffle stream · behaviour", () => {
  it("is deterministic and does not mutate the items or the state it was given", () => {
    const state = createShuffleStreamState();
    const first = shuffleFromStream(TEN, { seed: SEED, state, domain: "discard-lead" });
    const second = shuffleFromStream(TEN, { seed: SEED, state, domain: "discard-lead" });
    expect(second).toEqual(first);
    expect(TEN).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(state).toEqual({ version: 1, counters: {} });
    expect([...first.items].sort((a, b) => a - b)).toEqual(TEN);
  });

  it("resumes from persisted counters exactly as if it had never stopped", () => {
    const letters = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const first = shuffleFromStream(letters, {
      seed: SEED,
      state: createShuffleStreamState(),
      domain: "discard-lead",
    });
    expect(first.items).toEqual(["d", "h", "a", "c", "e", "g", "f", "b"]);

    const persisted = ShuffleStreamStateSchema.parse(JSON.parse(JSON.stringify(first.state)));
    const resumed = shuffleFromStream(letters, {
      seed: SEED,
      state: persisted,
      domain: "discard-lead",
    });
    const uninterrupted = shuffleFromStream(letters, {
      seed: SEED,
      state: first.state,
      domain: "discard-lead",
    });
    expect(resumed).toEqual(uninterrupted);
    expect(resumed.items).toEqual(["g", "a", "c", "f", "e", "h", "b", "d"]);
  });

  it("keeps domains' counters separate in one state", () => {
    let state: ShuffleStreamState = createShuffleStreamState();
    state = shuffleFromStream(TEN, { seed: SEED, state, domain: "starter-lead" }).state;
    state = shuffleFromStream(TEN, { seed: SEED, state, domain: "starter-follow" }).state;
    expect(state.counters).toEqual({ "starter-lead": 2, "starter-follow": 2 });
    // The second domain's shuffle left the first domain's next shuffle untouched.
    const again = shuffleFromStream(TEN, { seed: SEED, state, domain: "starter-lead" });
    expect(again.items).toEqual([8, 3, 1, 0, 2, 4, 5, 6, 7, 9]);
  });

  it("advances nothing for a shuffle of fewer than two items", () => {
    const state = createShuffleStreamState();
    expect(shuffleFromStream([], { seed: SEED, state, domain: "starter-lead" })).toEqual({
      items: [],
      state,
    });
    expect(shuffleFromStream(["only"], { seed: SEED, state, domain: "starter-lead" })).toEqual({
      items: ["only"],
      state,
    });
  });

  it("hands back a state the caller can mutate without touching the input state", () => {
    const state = createShuffleStreamState();
    const result = shuffleFromStream(["only"], { seed: SEED, state, domain: "starter-lead" });
    result.state.counters["starter-lead"] = 99;
    expect(state).toEqual({ version: 1, counters: {} });
  });
});

describe("shuffle stream · legacy numeric seed adapter", () => {
  it("expands a numeric seed deterministically into a valid shuffle seed", () => {
    const expanded = shuffleSeedFromLegacySeed(42);
    expect(ShuffleSeedSchema.safeParse(expanded).success).toBe(true);
    expect(shuffleSeedFromLegacySeed(42)).toBe(expanded);
    expect(shuffleSeedFromLegacySeed(43)).not.toBe(expanded);
    expect(shuffleSeedFromLegacySeed(0)).not.toBe(expanded);
  });

  it("keeps the legacy unsigned 32-bit reading of a numeric seed", () => {
    expect(shuffleSeedFromLegacySeed(-1)).toBe(shuffleSeedFromLegacySeed(0xffff_ffff));
  });
});

describe("shuffle stream · rejection", () => {
  it("accepts seeds of at least 256 bits as lowercase hex JSON strings", () => {
    expect(ShuffleSeedSchema.safeParse(SEED).success).toBe(true);
    expect(ShuffleSeedSchema.safeParse(LONG_SEED).success).toBe(true);
  });

  it.each([
    ["empty", ""],
    ["31 bytes", "00".repeat(31)],
    ["odd length", `${SEED}a`],
    ["uppercase", SEED.toUpperCase()],
    ["non-hex", "zz".repeat(32)],
    ["padded", ` ${SEED} `],
  ])("rejects a %s seed", (_label, seed) => {
    expect(ShuffleSeedSchema.safeParse(seed).success).toBe(false);
    expect(() =>
      shuffleFromStream(TEN, { seed, state: createShuffleStreamState(), domain: "starter-lead" }),
    ).toThrow(/seed/);
  });

  it("rejects a non-string seed", () => {
    expect(ShuffleSeedSchema.safeParse(42).success).toBe(false);
    expect(() =>
      shuffleFromStream(TEN, {
        seed: 42 as unknown as string,
        state: createShuffleStreamState(),
        domain: "starter-lead",
      }),
    ).toThrow(/seed/);
  });

  it.each([
    ["empty", ""],
    ["prototype-named", "__proto__"],
    ["a lone surrogate", "\uD800"],
    ["a replacement character", "\uFFFD"],
    ["uppercase", "Starter-Lead"],
    ["spaced", "starter lead"],
  ])("rejects a %s domain", (_label, domain) => {
    expect(() =>
      shuffleFromStream(TEN, { seed: SEED, state: createShuffleStreamState(), domain }),
    ).toThrow(/domain/);
  });

  it.each([
    ["another version", { version: 2, counters: {} }],
    ["a negative counter", { version: 1, counters: { "starter-lead": -1 } }],
    ["a fractional counter", { version: 1, counters: { "starter-lead": 1.5 } }],
    ["an unsafe counter", { version: 1, counters: { "starter-lead": 2 ** 53 } }],
    ["an empty-string counter domain", { version: 1, counters: { "": 3 } }],
    ["counters as an array", { version: 1, counters: [1, 2] }],
  ])("rejects persisted state with %s", (_label, state) => {
    expect(ShuffleStreamStateSchema.safeParse(state).success).toBe(false);
    expect(() =>
      shuffleFromStream(TEN, {
        seed: SEED,
        state: state as unknown as ShuffleStreamState,
        domain: "starter-lead",
      }),
    ).toThrow(/state|counter/);
  });

  it("rejects persisted state with a prototype-named counter domain", () => {
    // From JSON.parse, since an object literal creates no own "__proto__" key.
    const state = JSON.parse('{"version":1,"counters":{"__proto__":3}}') as ShuffleStreamState;
    expect(Object.hasOwn(state.counters, "__proto__")).toBe(true);
    expect(ShuffleStreamStateSchema.safeParse(state).success).toBe(false);
    expect(() => shuffleFromStream(TEN, { seed: SEED, state, domain: "starter-lead" })).toThrow(
      /state|counter/,
    );
  });
});
