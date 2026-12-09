# Wide-entropy shuffle stream

The legacy shuffle, formerly `packages/engine/src/rng.ts`, carried a 32-bit seed and a 32-bit
state. That space is small enough to enumerate against observed shuffles, so deck order is
predictable. Its replacement, in `packages/engine/src/shuffle-stream.ts`, is a
keyed stream built from the SHA-256 family already in the tree: `@noble/hashes` 2.2.0, the
same package version `@clave/content` pins for `sha256Hex`. The implementation is synchronous
pure JavaScript with no platform API beyond `TextEncoder`, so Node and browsers produce
identical bytes. Web Crypto's SubtleCrypto is asynchronous and Node's `crypto` does not exist
in browsers; both were rejected on that ground.

**Seed encoding.** A seed is a JSON string: lowercase hexadecimal, an even number of digits,
at least 64 digits (32 bytes, 256 bits). Shorter or malformed seeds are rejected. Hex costs
two characters per byte, accepted because a game stores one seed, and it encodes, decodes, and
validates identically on both platforms with one regular expression
(`/^(?:[0-9a-f]{2}){32,}$/`). Longer seeds are accepted as-is; the derivation below keys on
the full byte string, so widening a minter later needs no format change.

**Per-domain derivation.** Every shuffle names a domain (a lowercase ASCII identifier
matching `/^[a-z][a-z0-9_-]*$/`, chosen by the caller, such as `starter-lead`; the narrow
grammar keeps the encoding of a domain injective and every domain safe as a JSON object key,
and anything outside it is rejected). The domain key is
`HKDF-SHA256(IKM = seed bytes, salt = "clave-shuffle-stream-v1", info = UTF-8(domain), L = 32)`
from RFC 5869. Domains therefore derive separately: the outputs of one domain reveal nothing
usable about another, and adding a domain never perturbs an existing one.

**Stream construction.** Block `k` of a domain is
`HMAC-SHA256(domain key, k as an 8-byte big-endian integer)` (RFC 2104), 32 bytes per block,
concatenated in counter order. A shuffle reads unsigned 32-bit big-endian words from that
byte stream, turns each into an index in `[0, bound)` by rejection sampling (words at or
above `2^32 - (2^32 mod bound)` are discarded, so every index is equally likely), and runs
Fisher-Yates from the last item down, as the legacy shuffle does. Published vectors pin the
primitives in `packages/engine/tests/shuffle-stream.test.ts`: FIPS 180-4 SHA-256, RFC 4231
HMAC-SHA-256 cases 1 and 2, and RFC 5869 HKDF-SHA-256 case 1; golden permutations pin the
composition, reproducible with the independent implementation in
`scripts/shuffle-stream-vectors.py` (Python standard library only).

**Persisted state.** The stream state is JSON of the shape
`{"version": 1, "counters": {"<domain>": <integer>}}`, where each counter is the index of
the domain's next untouched block. A shuffle discards the unread tail of its last block, so a
counter alone resumes the stream exactly: rehydrating state and shuffling again gives the
same result as never having stopped. A shuffle of fewer than two items touches no block and
advances nothing. Counters are non-negative safe integers; a state carrying any other version
or counter is rejected rather than read. The seed and the counters are secrets of the same
standing as a deck order: they belong in the Resume envelope and game state only, never in a
Snapshot or a game identifier.

Changing any byte-level choice above (salt, domain encoding, counter width or endianness,
word size, rejection rule) changes every shuffle, so such a change takes a new state version
and a new salt, not an edit in place. This record and the module landed first, alone, with
switching games and envelopes over, minting seeds, and retiring the legacy stream as separate
tickets; the status update below supersedes that sequencing.

**Status update.** Engine version 7 runs every game shuffle on this stream: the game,
checkpoint, and Resume envelope schemas carry the hex seed and the persisted state above, and
the shuffles name the domains `starter-lead`, `starter-follow`, `market-intermediate`,
`market-advanced`, `mulligan-<role>`, and `discard-<role>`. An envelope stored by engine 6
carries its numeric seed and shuffle state, which this release cannot read, so that game ends
as **Unresumable** instead of continuing on a stream its decks were not shuffled by.

**Status update (retirement).** Rooms mint seeds with `randomBytes(32)` and hot-seat games
mint them with Web Crypto, both as lowercase hex. The legacy stream and the numeric adapter
(`shuffleSeedFromLegacySeed`) are deleted. `createGame` and `createEnvelope` accept only a
shuffle-stream seed and reject a number. A stored seed is reused for a replacement game only
when it is already a shuffle-stream seed; otherwise the replacement uses one fixed seed, not
an expansion of the old number. The engine 6 envelopes in
`packages/engine/fixtures/stored-v6-envelopes.json` still carry the numeric seed and `rngState`
they were stored with. This release does not read them as a seed. Those games end as
**Unresumable**.
