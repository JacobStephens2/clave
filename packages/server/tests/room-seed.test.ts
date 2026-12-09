import type * as NodeCrypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResumeEnvelope } from "@clave/engine";

// Room creation is specified to mint its seed from Node crypto randomness, so this file
// records every randomBytes call rooms make and checks the stored seed against the
// bytes actually minted. The real generator still runs; only its calls are observed.
const minted = vi.hoisted(() => ({ calls: [] as { size: number; hex: string }[] }));

vi.mock("node:crypto", async (importOriginal) => {
  const actual = await importOriginal<typeof NodeCrypto>();
  return {
    ...actual,
    randomBytes: (size: number) => {
      const bytes = actual.randomBytes(size);
      minted.calls.push({ size, hex: bytes.toString("hex") });
      return bytes;
    },
  };
});

import { RoomDatabase } from "../src/database.js";
import { RoomManager } from "../src/rooms.js";

describe("room seed minting", () => {
  beforeEach(() => {
    minted.calls.length = 0;
  });

  it("mints at least 256 bits with Node crypto randomness in the new hex encoding", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const lead = rooms.create("lead", true);

    const stored = database.getRoom(lead.code)!;
    const envelope = stored.envelope as ResumeEnvelope;
    // At least 256 bits were asked of Node crypto while creating this room.
    expect(minted.calls.some((call) => call.size * 8 >= 256)).toBe(true);
    // The stored seed is those minted bytes in the new encoding: lowercase hex,
    // at least 64 digits, and the same seed the game state carries.
    expect(envelope.seed).toMatch(/^(?:[0-9a-f]{2}){32,}$/);
    expect(envelope.seed.length).toBeGreaterThanOrEqual(64);
    expect(envelope.state.seed).toBe(envelope.seed);
    const mint = minted.calls.find((call) => call.hex === envelope.seed);
    expect(mint).toBeDefined();
    expect(mint!.size * 8).toBeGreaterThanOrEqual(256);
    // The seed is a secret of the envelope: neither the room code nor a Snapshot carries it.
    expect(lead.code.toLowerCase()).not.toContain(envelope.seed);
    expect(JSON.stringify(rooms.snapshot(lead.code, "lead", lead.seatToken))).not.toContain(
      envelope.seed,
    );
    database.close();
  });

  it("mints a different full-width seed for each new room", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const first = rooms.create("lead", true);
    const second = rooms.create("follow", true);
    const firstSeed = (database.getRoom(first.code)!.envelope as ResumeEnvelope).seed;
    const secondSeed = (database.getRoom(second.code)!.envelope as ResumeEnvelope).seed;
    expect(firstSeed).toMatch(/^(?:[0-9a-f]{2}){32,}$/);
    expect(secondSeed).toMatch(/^(?:[0-9a-f]{2}){32,}$/);
    expect(secondSeed).not.toBe(firstSeed);
    database.close();
  });
});
