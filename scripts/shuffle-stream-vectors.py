#!/usr/bin/env python3
"""Independent implementation of the ADR 0002 shuffle stream (stdlib only).

Prints the golden permutations frozen into
packages/engine/tests/shuffle-stream.test.ts, so they can be re-derived
without trusting the TypeScript module:

    python3 scripts/shuffle-stream-vectors.py

Construction: domain key = HKDF-SHA256(seed, salt="clave-shuffle-stream-v1",
info=domain, L=32); block k = HMAC-SHA256(domain key, uint64be(k)); words are
uint32be; indexes use rejection sampling; Fisher-Yates runs from the end; a
shuffle discards the unread tail of its last block, and the persisted counter
is the next untouched block index. Seed, domain and counter validation mirror
ADR 0002 so this script cannot print a vector the engine would reject.
"""

import hashlib
import hmac
import re
import struct

SEED_RE = re.compile(r"(?:[0-9a-f]{2}){32,}")
DOMAIN_RE = re.compile(r"[a-z][a-z0-9_-]*")
MAX_SAFE_INTEGER = 2**53 - 1
SALT = b"clave-shuffle-stream-v1"


def check_published_vectors() -> None:
    """Fail hard (never via assert) unless the primitives match their RFCs."""
    vectors = [
        (
            "RFC 5869 HKDF-SHA-256 test case 1",
            hkdf_sha256(
                bytes.fromhex("0b" * 22),
                bytes.fromhex("000102030405060708090a0b0c"),
                bytes.fromhex("f0f1f2f3f4f5f6f7f8f9"),
                42,
            ).hex(),
            "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf"
            "34007208d5b887185865",
        ),
        (
            "RFC 4231 HMAC-SHA-256 test case 1",
            hmac.new(bytes.fromhex("0b" * 20), b"Hi There", hashlib.sha256).hexdigest(),
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
        ),
        (
            "RFC 4231 HMAC-SHA-256 test case 2",
            hmac.new(b"Jefe", b"what do ya want for nothing?", hashlib.sha256).hexdigest(),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
        ),
    ]
    for label, actual, expected in vectors:
        if actual != expected:
            raise SystemExit(f"{label} mismatch: {actual} != {expected}")


def hkdf_sha256(ikm: bytes, salt: bytes, info: bytes, length: int) -> bytes:
    prk = hmac.new(salt, ikm, hashlib.sha256).digest()
    out, previous, counter = b"", b"", 1
    while len(out) < length:
        previous = hmac.new(prk, previous + info + bytes([counter]), hashlib.sha256).digest()
        out += previous
        counter += 1
    return out[:length]


def shuffle(items, seed_hex: str, counter: int, domain: str):
    if not isinstance(seed_hex, str) or SEED_RE.fullmatch(seed_hex) is None:
        raise ValueError("seed must be a lowercase hex string of at least 64 digits (256 bits)")
    if not isinstance(domain, str) or DOMAIN_RE.fullmatch(domain) is None:
        raise ValueError("domain must be a lowercase ASCII identifier")
    if type(counter) is not int or not 0 <= counter <= MAX_SAFE_INTEGER:
        raise ValueError("counter must be a non-negative safe integer")

    key = hkdf_sha256(bytes.fromhex(seed_hex), SALT, domain.encode(), 32)
    next_block = counter
    block = b""
    offset = 0

    def next_word() -> int:
        nonlocal next_block, block, offset
        if offset + 4 > len(block):
            block = hmac.new(key, struct.pack(">Q", next_block), hashlib.sha256).digest()
            next_block += 1
            if next_block > MAX_SAFE_INTEGER:
                raise ValueError("counter exhausted the safe integer range")
            offset = 0
        word = struct.unpack(">I", block[offset : offset + 4])[0]
        offset += 4
        return word

    def next_int(bound: int) -> int:
        limit = (1 << 32) - ((1 << 32) % bound)
        while True:
            word = next_word()
            if word < limit:
                return word % bound

    shuffled = list(items)
    if len(shuffled) < 2:
        return shuffled, counter
    for index in range(len(shuffled) - 1, 0, -1):
        target = next_int(index + 1)
        shuffled[index], shuffled[target] = shuffled[target], shuffled[index]
    return shuffled, next_block


def main() -> None:
    check_published_vectors()

    seed = bytes(range(32)).hex()
    long_seed = bytes(range(64)).hex()
    ten = list(range(10))

    first, counter = shuffle(ten, seed, 0, "starter-lead")
    print(f"starter-lead #1: {first} counter {counter}")
    second, counter = shuffle(ten, seed, counter, "starter-lead")
    print(f"starter-lead #2: {second} counter {counter}")
    follow, _ = shuffle(ten, seed, 0, "starter-follow")
    print(f"starter-follow #1: {follow}")
    market, market_counter = shuffle(list(range(52)), seed, 0, "market")
    print(f"market 52: {market} counter {market_counter}")
    wide, _ = shuffle(ten, seed, 4_294_967_301, "starter-lead")
    print(f"starter-lead @4294967301: {wide}")
    long_seed_first, _ = shuffle(ten, long_seed, 0, "starter-lead")
    print(f"long-seed starter-lead #1: {long_seed_first}")
    letters, letter_counter = shuffle(list("abcdefgh"), seed, 0, "discard-lead")
    print(f"discard-lead letters #1: {letters} counter {letter_counter}")
    letters, _ = shuffle(list("abcdefgh"), seed, letter_counter, "discard-lead")
    print(f"discard-lead letters #2: {letters}")


if __name__ == "__main__":
    main()
