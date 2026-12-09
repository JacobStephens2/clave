import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import {
  ShuffleDomainSchema,
  ShuffleSeedSchema,
  ShuffleStreamStateSchema,
  type ShuffleSeed,
  type ShuffleStreamState,
} from "./schemas.js";

// The wide-entropy shuffle stream of ADR 0002, beside the legacy stream in rng.ts.
// Synchronous pure JavaScript, so Node and browsers produce identical bytes.

const SALT = new TextEncoder().encode("clave-shuffle-stream-v1");
const WORD_RANGE = 4_294_967_296; // 2^32

export function createShuffleStreamState(): ShuffleStreamState {
  return { version: 1, counters: {} };
}

/**
 * Temporary adapter for callers that still mint numeric seeds: expands one deterministically
 * into the new seed encoding, keeping the legacy unsigned 32-bit reading. The expansion adds
 * no entropy; it goes away once every caller mints a full-width seed.
 */
export function shuffleSeedFromLegacySeed(seed: number): ShuffleSeed {
  const numeric = new Uint8Array(4);
  new DataView(numeric.buffer).setUint32(0, seed >>> 0, false);
  const label = new TextEncoder().encode("clave-legacy-numeric-seed-v1");
  const input = new Uint8Array(label.length + numeric.length);
  input.set(label);
  input.set(numeric, label.length);
  return bytesToHex(sha256(input));
}

function parseSeed(seed: ShuffleSeed): Uint8Array {
  if (!ShuffleSeedSchema.safeParse(seed).success) {
    throw new Error(
      "Shuffle stream seed must be a lowercase hex string of at least 64 digits (256 bits).",
    );
  }
  return hexToBytes(seed);
}

function parseDomain(domain: string): string {
  if (!ShuffleDomainSchema.safeParse(domain).success) {
    throw new Error(
      "Shuffle stream domain must be a lowercase ASCII identifier (a-z, then a-z, 0-9, - or _).",
    );
  }
  return domain;
}

function parseState(state: ShuffleStreamState): ShuffleStreamState {
  const parsed = ShuffleStreamStateSchema.safeParse(state);
  if (!parsed.success) {
    throw new Error(
      "Shuffle stream state must be a version 1 state whose counters are non-negative safe integers.",
    );
  }
  return parsed.data;
}

function counterFor(state: ShuffleStreamState, domain: string): number {
  return Object.hasOwn(state.counters, domain) ? (state.counters[domain] ?? 0) : 0;
}

/**
 * Shuffles `items` under `domain`, deriving that domain's stream from `seed` at the
 * counter persisted in `state`. The returned state carries the domain's counter past
 * every block this shuffle touched; neither `items` nor `state` is mutated.
 */
export function shuffleFromStream<T>(
  items: readonly T[],
  options: { seed: ShuffleSeed; state: ShuffleStreamState; domain: string },
): { items: T[]; state: ShuffleStreamState } {
  const seed = parseSeed(options.seed);
  const domain = parseDomain(options.domain);
  const state = parseState(options.state);
  const counter = counterFor(state, domain);
  const shuffled = [...items];
  if (shuffled.length < 2) return { items: shuffled, state };

  const domainKey = hkdf(sha256, seed, SALT, new TextEncoder().encode(domain), 32);
  let nextBlock = counter;
  let block: Uint8Array | null = null;
  let offset = 0;

  const nextWord = (): number => {
    if (block === null || offset >= block.length) {
      const counterBytes = new Uint8Array(8);
      new DataView(counterBytes.buffer).setBigUint64(0, BigInt(nextBlock), false);
      block = hmac(sha256, domainKey, counterBytes);
      nextBlock += 1;
      if (!Number.isSafeInteger(nextBlock)) {
        throw new Error("Shuffle stream state counter exhausted the safe integer range.");
      }
      offset = 0;
    }
    const word =
      ((block[offset]! << 24) |
        (block[offset + 1]! << 16) |
        (block[offset + 2]! << 8) |
        block[offset + 3]!) >>>
      0;
    offset += 4;
    return word;
  };

  const nextInt = (bound: number): number => {
    const limit = WORD_RANGE - (WORD_RANGE % bound);
    let word = nextWord();
    while (word >= limit) word = nextWord();
    return word % bound;
  };

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const target = nextInt(index + 1);
    [shuffled[index], shuffled[target]] = [shuffled[target]!, shuffled[index]!];
  }

  return {
    items: shuffled,
    state: { version: 1, counters: { ...state.counters, [domain]: nextBlock } },
  };
}
