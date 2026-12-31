import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { canonicalStringify, sha256Hex } from "@clave/content";
import {
  ENGINE_VERSION,
  createEnvelope,
  type GameAction,
  type GameState,
  type ResumeEnvelope,
} from "@clave/engine";
import { RoomDatabase } from "../src/database.js";
import { RoomManager, type SeatCredentials } from "../src/rooms.js";

const LONG_AGO = "2026-10-01T12:00:00.000Z";

function gameEvents(database: RoomDatabase, code: string) {
  return database.db
    .prepare(
      "SELECT type, mode, occurred_at, test FROM game_events WHERE room_code = ? ORDER BY id",
    )
    .all(code);
}

// A Class Night room whose two seats played basic turns until the song ended: the level where an
// 8-count with no Move is free, so every deal finishes.
function finishedRoom(
  rooms: RoomManager,
  database: RoomDatabase,
): Record<"lead" | "follow", SeatCredentials> {
  const code = "CLASS";
  const timestamp = new Date().toISOString();
  database.createRoom({
    code,
    envelope: createEnvelope({ seed: "0".repeat(64), gameId: code, level: "lvl_001" }),
    leadToken: "lead-seat-token",
    followToken: null,
    createdAt: timestamp,
    lastActiveAt: timestamp,
    started: false,
    terminalEvent: null,
    test: true,
  });
  const lead: SeatCredentials = { code, role: "lead", seatToken: "lead-seat-token" };
  const seats = { lead, follow: rooms.join(code, "follow") };
  let view = rooms.snapshot(lead.code, "lead", lead.seatToken);
  while (view.status === "setup" || view.status === "playing") {
    const role = view.status === "setup" ? view.setupRole : view.activeRole;
    const action: GameAction =
      view.status === "setup"
        ? { type: "CONFIRM_HAND", role }
        : view.phase === "dance"
          ? { type: "END_DANCE", role, callId: null }
          : { type: "END_LESSON", role };
    view = rooms.action(lead.code, role, seats[role].seatToken, view.sequence, action).snapshot;
  }
  return seats;
}

// Rewrites a room's stored envelope, as last played long ago.
function rewriteStoredEnvelope(
  database: RoomDatabase,
  code: string,
  edit: (envelope: ResumeEnvelope) => void,
): void {
  const room = database.getRoom(code)!;
  const envelope = room.envelope as ResumeEnvelope;
  edit(envelope);
  database.commitEnvelope(
    code,
    envelope,
    LONG_AGO,
    [],
    room.started,
    room.terminalEvent,
    room.test,
  );
}

// Engine 3 games: stored before this release's engine version.
function storedByEngineThree(envelope: ResumeEnvelope): void {
  envelope.engineVersion = 3;
  envelope.state.engineVersion = 3;
}

/**
 * An engine 5 game: stored before the call, by content that printed none. Every field engine 6
 * added is removed from the state, and every key it added from the embedded content, which is
 * then re-hashed as that release would have stored it.
 */
function storedByEngineFive(envelope: ResumeEnvelope): void {
  envelope.engineVersion = 5;
  envelope.state.engineVersion = 5;
  const content = JSON.parse(envelope.contentBytes) as {
    rules: Record<string, unknown>;
    cards: { id: string }[];
    decks: { beginnerSupply: string[] };
    song: { cards: Record<string, unknown>[] };
  };
  delete content.rules.call;
  delete content.rules.lessonToDrawTop;
  content.cards = content.cards.filter((card) => card.id !== "flo_005");
  content.decks.beginnerSupply = content.decks.beginnerSupply.filter((id) => id !== "flo_005");
  for (const song of content.song.cards) delete song.favouredCall;
  envelope.contentBytes = canonicalStringify(content);
  envelope.contentHash = sha256Hex(envelope.contentBytes);
  envelope.state.contentHash = envelope.contentHash;
  delete (envelope.state as Partial<GameState>).call;
  delete (envelope.state.shared as Partial<GameState["shared"]>).afinque;
  delete (envelope.state.phrase as Partial<GameState["phrase"]>).droppedCall;
  for (const key of [
    "callMade",
    "callAnswered",
    "callDropped",
    "callCovered",
    "callStyle",
    "hold",
    "rung",
  ] as const)
    delete (envelope.state.turnDance as Partial<GameState["turnDance"]>)[key];
  for (const entry of envelope.state.danceHistory)
    for (const key of [
      "rung",
      "styleGained",
      "afinqueAfter",
      "callMade",
      "callOutcome",
      "songBonus",
      "hold",
    ] as const)
      delete (entry as Partial<GameState["danceHistory"][number]>)[key];
}

// Genuine envelopes stored by engine 6 - the previous engine version, whose numeric
// seed and shuffle state this release cannot read - kept as the engine's fixtures.
const storedV6Envelopes = JSON.parse(
  readFileSync(new URL("../../engine/fixtures/stored-v6-envelopes.json", import.meta.url), "utf8"),
) as { id: string; envelope: unknown }[];

// A Room as a previous release stored it: its envelope goes in verbatim, ahead of any
// RoomManager, so a manager restart is what rehydrates it.
function storePreviousVersionRoom(database: RoomDatabase, code: string, envelope: unknown): void {
  database.createRoom({
    code,
    envelope: envelope as ResumeEnvelope,
    leadToken: "lead-seat-token",
    followToken: "follow-seat-token",
    createdAt: LONG_AGO,
    lastActiveAt: LONG_AGO,
    started: true,
    terminalEvent: null,
    test: true,
  });
}

function tamperedContent(envelope: ResumeEnvelope): void {
  envelope.contentBytes = envelope.contentBytes.replace(
    '"initialConnection":4',
    '"initialConnection":9',
  );
}

describe("authoritative room persistence", () => {
  // Rehydration logs every room it changes; keep that off the test output.
  let log: MockInstance<typeof console.error>;
  beforeEach(() => {
    log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => log.mockRestore());

  it("claims private seats, persists accepted actions, and resumes after a manager restart", () => {
    const database = new RoomDatabase(":memory:");
    const first = new RoomManager(database);
    const lead = first.create("lead", true);
    const follow = first.join(lead.code, "follow");
    const before = first.snapshot(lead.code, "lead", lead.seatToken);
    first.action(lead.code, "lead", lead.seatToken, before.sequence, {
      type: "CONFIRM_HAND",
      role: "lead",
    });
    const stored = database.getRoom(lead.code)!;
    const storedEnvelope = stored.envelope as ResumeEnvelope;
    expect(storedEnvelope.state.sequence).toBe(1);
    expect(stored.started).toBe(true);

    const restarted = new RoomManager(database);
    const leadView = restarted.snapshot(lead.code, "lead", lead.seatToken);
    const followView = restarted.snapshot(follow.code, "follow", follow.seatToken);
    expect(leadView.sequence).toBe(1);
    expect(followView.setupRole).toBe("follow");
    expect(JSON.stringify(leadView)).not.toContain(
      storedEnvelope.state.players.follow.hand[0]!.instanceId,
    );
    database.close();
  });

  it("rejects stale-ahead sequences and treats repeated committed submissions idempotently", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const lead = rooms.create("lead", true);
    rooms.join(lead.code, "follow");
    const committed = rooms.action(lead.code, "lead", lead.seatToken, 0, {
      type: "CONFIRM_HAND",
      role: "lead",
    });
    expect(committed.duplicate).toBe(false);
    const duplicate = rooms.action(lead.code, "lead", lead.seatToken, 0, {
      type: "CONFIRM_HAND",
      role: "lead",
    });
    expect(duplicate.duplicate).toBe(true);
    expect(() =>
      rooms.action(lead.code, "lead", lead.seatToken, 9, { type: "CONFIRM_HAND", role: "lead" }),
    ).toThrow(/ahead/);
    database.close();
  });

  it("records the start once when the first action is retried after a failed write", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const lead = rooms.create("lead", true);
    rooms.join(lead.code, "follow");
    const before = database.getRoom(lead.code);
    const snapshot = rooms.snapshot(lead.code, "lead", lead.seatToken);
    const confirm = () =>
      rooms.action(lead.code, "lead", lead.seatToken, snapshot.sequence, {
        type: "CONFIRM_HAND",
        role: "lead",
      });
    database.db.exec(`
      CREATE TRIGGER fail_start BEFORE INSERT ON game_events
      WHEN NEW.type = 'game_started'
      BEGIN
        SELECT RAISE(ABORT, 'start write failed');
      END;
    `);

    try {
      expect(confirm).toThrow("start write failed");
      expect(rooms.snapshot(lead.code, "lead", lead.seatToken)).toEqual(snapshot);
      expect(database.getRoom(lead.code)).toEqual(before);
      expect(gameEvents(database, lead.code)).toEqual([]);

      database.db.exec("DROP TRIGGER fail_start");
      expect(confirm()).toMatchObject({ duplicate: false, snapshot: { sequence: 1 } });
      expect(confirm().duplicate).toBe(true);
      expect(database.getRoom(lead.code)?.started).toBe(true);
      expect(gameEvents(database, lead.code)).toEqual([
        expect.objectContaining({ type: "game_started", mode: "online", test: 1 }),
      ]);
    } finally {
      database.close();
    }
  });

  it("frees a finished room's place on the floor", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const seats = Array.from({ length: 50 }, () => rooms.create("lead", true));
    expect(() => rooms.create("lead", true)).toThrow(/full/);

    const lead = seats[0]!;
    const follow = rooms.join(lead.code, "follow");
    const play = (role: "lead" | "follow", token: string, action: GameAction) =>
      rooms.action(lead.code, role, token, rooms.snapshot(lead.code, role, token).sequence, action);
    play("lead", lead.seatToken, { type: "CONFIRM_HAND", role: "lead" });
    play("follow", follow.seatToken, { type: "CONFIRM_HAND", role: "follow" });
    play("lead", lead.seatToken, { type: "STUMBLE", role: "lead", recoveryInstanceId: null });
    play("lead", lead.seatToken, { type: "END_LESSON", role: "lead" });
    play("follow", follow.seatToken, { type: "STUMBLE", role: "follow", recoveryInstanceId: null });
    expect(rooms.snapshot(lead.code, "lead", lead.seatToken).status).toBe("lost");

    expect(() => rooms.create("lead", true)).not.toThrow();
    database.close();
  });

  describe("Room lifecycle sweep", () => {
    const sweepTime = "2026-10-31T00:00:00.000Z";
    let database: RoomDatabase;
    let rooms: RoomManager;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      database = new RoomDatabase(":memory:");
      rooms = new RoomManager(database);
    });

    afterEach(() => {
      database.close();
      vi.useRealTimers();
    });

    it("abandons an idle unstarted Room and frees its place on the floor", () => {
      vi.setSystemTime(new Date("2026-10-27T23:59:59.999Z"));
      const idle = rooms.create("lead", true);
      const stored = database.getRoom(idle.code);
      const snapshot = rooms.snapshot(idle.code, "lead", idle.seatToken);

      vi.setSystemTime(new Date("2026-10-28T00:00:00.000Z"));
      const atCutoff = rooms.create("lead", true);
      for (let i = 0; i < 48; i++) rooms.create("lead", true);
      expect(() => rooms.create("lead", true)).toThrow(/full/);

      rooms.sweep(Date.parse(sweepTime));

      expect(database.getRoom(idle.code)).toEqual({ ...stored, terminalEvent: "abandoned" });
      expect(gameEvents(database, idle.code)).toEqual([
        { type: "abandoned", mode: "online", occurred_at: sweepTime, test: 1 },
      ]);
      expect(database.getRoom(atCutoff.code)?.terminalEvent).toBeNull();
      expect(gameEvents(database, atCutoff.code)).toEqual([]);
      expect(() => rooms.create("lead", true)).not.toThrow();
      expect(() => rooms.create("lead", true)).toThrow(/full/);

      for (const manager of [rooms, new RoomManager(database)]) {
        expect(() => manager.join(idle.code, "follow")).toThrow(/ended/);
        expect(() =>
          manager.action(idle.code, "lead", idle.seatToken, snapshot.sequence, {
            type: "CONFIRM_HAND",
            role: "lead",
          }),
        ).toThrow(/ended/);
        expect(() => manager.snapshot(idle.code, "lead", "wrong-token")).toThrow(/own that seat/);
        expect(manager.snapshot(idle.code, "lead", idle.seatToken)).toEqual(snapshot);
      }
    });

    it("expires cached terminal Rooms and hot-seat beacons while retaining a Room at the cutoff", () => {
      vi.setSystemTime(new Date("2026-09-30T23:59:59.999Z"));
      const { lead: finished } = finishedRoom(rooms, database);
      const beaconCode = "hotseat:expired";
      database.recordHotseatEvent(beaconCode, "completed", new Date().toISOString());
      expect(gameEvents(database, finished.code)).toHaveLength(2);
      expect(gameEvents(database, beaconCode)).toHaveLength(1);

      vi.setSystemTime(new Date("2026-10-01T00:00:00.000Z"));
      const retained = rooms.create("lead", true);
      const stored = database.getRoom(retained.code);
      const snapshot = rooms.snapshot(retained.code, "lead", retained.seatToken);

      rooms.sweep(Date.parse(sweepTime));

      for (const code of [finished.code, beaconCode]) {
        expect(database.getRoom(code)).toBeNull();
        expect(gameEvents(database, code)).toEqual([]);
      }
      for (const manager of [rooms, new RoomManager(database)]) {
        expect(() => manager.availableRole(finished.code)).toThrow("Room not found.");
        expect(() => manager.snapshot(finished.code, "lead", finished.seatToken)).toThrow(
          "Room not found.",
        );
        expect(manager.snapshot(retained.code, "lead", retained.seatToken)).toEqual(snapshot);
      }

      rooms.sweep(Date.parse(sweepTime));
      expect(database.getRoom(retained.code)).toEqual({ ...stored, terminalEvent: "abandoned" });
      expect(gameEvents(database, retained.code)).toEqual([
        { type: "abandoned", mode: "online", occurred_at: sweepTime, test: 1 },
      ]);

      rooms.sweep(Date.parse(sweepTime) + 1);
      expect(() => rooms.snapshot(retained.code, "lead", retained.seatToken)).toThrow(
        "Room not found.",
      );
      expect(gameEvents(database, retained.code)).toEqual([]);
    });

    it("preserves a completed Room's outcome, events, and Snapshot within retention", () => {
      vi.setSystemTime(new Date("2026-10-26T00:00:00.000Z"));
      const { lead } = finishedRoom(rooms, database);
      const stored = database.getRoom(lead.code);
      const events = gameEvents(database, lead.code);
      const snapshot = rooms.snapshot(lead.code, "lead", lead.seatToken);
      expect(stored?.terminalEvent).toBe("completed");

      for (const sweptAt of [sweepTime, "2026-10-31T01:00:00.000Z"]) {
        rooms.sweep(Date.parse(sweptAt));
        expect(database.getRoom(lead.code)).toEqual(stored);
        expect(gameEvents(database, lead.code)).toEqual(events);
        expect(rooms.snapshot(lead.code, "lead", lead.seatToken)).toEqual(snapshot);
      }
    });

    it("rolls back abandonment and expiry together, then applies both on retry", () => {
      vi.setSystemTime(new Date("2026-09-30T23:59:59.999Z"));
      const expired = rooms.create("lead", true);
      const expiredRow = database.getRoom(expired.code);
      const expiredSnapshot = rooms.snapshot(expired.code, "lead", expired.seatToken);

      vi.setSystemTime(new Date("2026-10-27T23:59:59.999Z"));
      const lead = rooms.create("lead");
      rooms.join(lead.code, "follow");
      const confirm = () =>
        rooms.action(lead.code, "lead", lead.seatToken, 0, { type: "CONFIRM_HAND", role: "lead" });
      const { snapshot } = confirm();
      const stored = database.getRoom(lead.code);
      const events = gameEvents(database, lead.code);
      database.db.exec(`
        CREATE TRIGGER fail_expiry AFTER DELETE ON rooms
        WHEN OLD.terminal_event = 'abandoned'
        BEGIN
          SELECT RAISE(ABORT, 'expiry write failed');
        END;
      `);

      expect(() => rooms.sweep(Date.parse(sweepTime))).toThrow("expiry write failed");
      expect(database.getRoom(expired.code)).toEqual(expiredRow);
      expect(gameEvents(database, expired.code)).toEqual([]);
      expect(database.getRoom(lead.code)).toEqual(stored);
      expect(gameEvents(database, lead.code)).toEqual(events);
      expect(rooms.snapshot(expired.code, "lead", expired.seatToken)).toEqual(expiredSnapshot);
      expect(confirm()).toEqual({ duplicate: true, snapshot });

      database.db.exec("DROP TRIGGER fail_expiry");
      rooms.sweep(Date.parse(sweepTime));

      expect(database.getRoom(expired.code)).toBeNull();
      expect(gameEvents(database, expired.code)).toEqual([]);
      expect(() => rooms.availableRole(expired.code)).toThrow("Room not found.");
      expect(database.getRoom(lead.code)).toEqual({ ...stored, terminalEvent: "abandoned" });
      expect(gameEvents(database, lead.code)).toEqual([
        ...events,
        { type: "abandoned", mode: "online", occurred_at: sweepTime, test: 0 },
      ]);
      expect(confirm).toThrow(/ended/);
      expect(rooms.snapshot(lead.code, "lead", lead.seatToken)).toEqual(snapshot);
    });
  });

  it("resumes a version-mismatched active room from its stored snapshot", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const lead = rooms.create("lead", true);
    rooms.join(lead.code, "follow");
    const record = database.getRoom(lead.code)!;
    const envelope = record.envelope as ResumeEnvelope;
    envelope.engineVersion = 99;
    envelope.state.engineVersion = 99;
    database.commitEnvelope(
      record.code,
      envelope,
      record.lastActiveAt,
      [],
      record.started,
      record.terminalEvent,
      record.test,
    );
    const restarted = new RoomManager(database);
    expect(restarted.snapshot(lead.code, "lead", lead.seatToken).engineVersion).toBe(
      ENGINE_VERSION,
    );
    database.close();
  });

  it("shows a finished room stored by an older release after a restart", () => {
    const database = new RoomDatabase(":memory:");
    const { lead } = finishedRoom(new RoomManager(database), database);
    rewriteStoredEnvelope(database, lead.code, (envelope) => {
      storedByEngineThree(envelope);
      // Engine 4 added the dance history.
      delete (envelope.state as Partial<GameState>).danceHistory;
    });
    const restarted = new RoomManager(database);
    expect(restarted.snapshot(lead.code, "lead", lead.seatToken)).toMatchObject({
      status: "completed",
      danceHistory: [],
    });
    database.close();
  });

  it("keeps a room's last-active time through the restart that upgrades it", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const lead = rooms.create("lead", true);
    rooms.join(lead.code, "follow");
    rooms.action(lead.code, "lead", lead.seatToken, 0, { type: "CONFIRM_HAND", role: "lead" });
    rewriteStoredEnvelope(database, lead.code, storedByEngineThree);
    new RoomManager(database);
    expect(database.getRoom(lead.code)!.lastActiveAt).toBe(LONG_AGO);
    database.close();
  });

  it("logs an upgraded room once and nothing on the next plain restart", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const lead = rooms.create("lead", true);
    rooms.join(lead.code, "follow");
    rooms.action(lead.code, "lead", lead.seatToken, 0, { type: "CONFIRM_HAND", role: "lead" });
    rewriteStoredEnvelope(database, lead.code, (envelope) => {
      storedByEngineThree(envelope);
      // Engine 3 scored this game differently, so its log does not replay under engine 4.
      envelope.state.shared.style += 1;
    });
    new RoomManager(database);
    expect(log.mock.calls).toEqual([[expect.stringMatching(`upgraded in room ${lead.code}: `)]]);
    log.mockClear();
    new RoomManager(database);
    expect(log).not.toHaveBeenCalled();
    database.close();
  });

  it("resumes a room stored by engine 5, before the call, on this release's defaults", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const lead = rooms.create("lead", true);
    const follow = rooms.join(lead.code, "follow");
    for (const seat of [lead, follow])
      rooms.action(
        lead.code,
        seat.role,
        seat.seatToken,
        rooms.snapshot(lead.code, seat.role, seat.seatToken).sequence,
        { type: "CONFIRM_HAND", role: seat.role },
      );
    rewriteStoredEnvelope(database, lead.code, storedByEngineFive);

    const restarted = new RoomManager(database);
    const view = restarted.snapshot(lead.code, "lead", lead.seatToken);
    expect(view).toMatchObject({
      status: "playing",
      engineVersion: ENGINE_VERSION,
      call: null,
      calls: [],
      afinque: { links: 0, cap: 0, nextBonus: 0 },
    });
    expect(view.rules.call).toBeNull();
    // Read from the room's own content: this game sends every lesson to the discard pile.
    expect(view.rules.lessonToDrawTop).toBeNull();
    expect(view.turn.rung).toBe("pending");
    expect(view.turn.hold).toBeNull();
    // The game plays on under this release: it simply has no call to make.
    const played = restarted.action(lead.code, "lead", lead.seatToken, view.sequence, {
      type: "END_DANCE",
      role: "lead",
      callId: null,
    });
    expect(played.snapshot.phase).toBe("lesson");
    expect(played.snapshot.danceHistory.at(-1)).toMatchObject({
      rung: "awkward",
      styleGained: 0,
      // The 8-counts this room danced before the call made none and met none.
      callMade: null,
      callOutcome: null,
      hold: null,
    });
    expect(() =>
      restarted.action(lead.code, "lead", lead.seatToken, played.snapshot.sequence, {
        type: "END_DANCE",
        role: "lead",
        callId: "call_001",
      }),
    ).toThrow();
    database.close();
  });

  it("shows a room whose content fails its hash as unresumable, with that reason", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const lead = rooms.create("lead", true);
    rooms.join(lead.code, "follow");
    rewriteStoredEnvelope(database, lead.code, tamperedContent);
    const restarted = new RoomManager(database);
    expect(restarted.snapshot(lead.code, "lead", lead.seatToken)).toMatchObject({
      status: "unresumable",
      terminalReason: "Stored content does not match its hash.",
    });
    expect(database.getRoom(lead.code)!.terminalEvent).toBe("unresumable");
    database.close();
  });

  it("plays a newly minted room through joining, actions, and a manager restart on its minted seed", () => {
    const database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const lead = rooms.create("lead", true);
    const mintedSeed = (database.getRoom(lead.code)!.envelope as ResumeEnvelope).seed;
    expect(mintedSeed).toMatch(/^[0-9a-f]{64}$/);
    expect((database.getRoom(lead.code)!.envelope as ResumeEnvelope).state.seed).toBe(mintedSeed);
    expect(lead.code.toLowerCase()).not.toContain(mintedSeed);

    const follow = rooms.join(lead.code, "follow");
    for (const seat of [lead, follow]) {
      expect(JSON.stringify(rooms.snapshot(lead.code, seat.role, seat.seatToken))).not.toContain(
        mintedSeed,
      );
      rooms.action(
        lead.code,
        seat.role,
        seat.seatToken,
        rooms.snapshot(lead.code, seat.role, seat.seatToken).sequence,
        { type: "CONFIRM_HAND", role: seat.role },
      );
    }
    expect((database.getRoom(lead.code)!.envelope as ResumeEnvelope).seed).toBe(mintedSeed);

    // A fresh manager rehydrates the stored room and the game plays on.
    const restarted = new RoomManager(database);
    const leadView = restarted.snapshot(lead.code, "lead", lead.seatToken);
    expect(leadView).toMatchObject({ status: "playing", sequence: 2 });
    expect(JSON.stringify(leadView)).not.toContain(mintedSeed);
    const played = restarted.action(lead.code, "lead", lead.seatToken, leadView.sequence, {
      type: "END_DANCE",
      role: "lead",
      callId: null,
    });
    expect(played.snapshot).toMatchObject({ phase: "lesson", sequence: 3 });
    expect((database.getRoom(lead.code)!.envelope as ResumeEnvelope).seed).toBe(mintedSeed);

    const restartedAgain = new RoomManager(database);
    expect(restartedAgain.snapshot(follow.code, "follow", follow.seatToken).sequence).toBe(3);
    expect((database.getRoom(lead.code)!.envelope as ResumeEnvelope).seed).toBe(mintedSeed);
    expect(log).not.toHaveBeenCalled();
    database.close();
  });

  it.each(storedV6Envelopes.map((game): [string, unknown] => [game.id, game.envelope]))(
    "ends a stored previous-version room (%s) as Unresumable on a manager restart",
    (id, envelope) => {
      const database = new RoomDatabase(":memory:");
      const code = `V6-${id.toUpperCase()}`;
      storePreviousVersionRoom(database, code, structuredClone(envelope));

      let restarted: RoomManager | undefined;
      expect(() => {
        restarted = new RoomManager(database);
      }).not.toThrow();
      for (const role of ["lead", "follow"] as const)
        expect(
          restarted!.snapshot(
            code,
            role,
            role === "lead" ? "lead-seat-token" : "follow-seat-token",
          ),
        ).toMatchObject({
          status: "unresumable",
          terminalReason: "Stored state cannot be read by this release.",
        });
      expect(database.getRoom(code)!.terminalEvent).toBe("unresumable");
      expect((database.getRoom(code)!.envelope as ResumeEnvelope).engineVersion).toBe(
        ENGINE_VERSION,
      );
      expect(() => restarted!.join(code, "follow")).toThrow(/ended/);

      // The room it stored rehydrates cleanly on the next restart: still Unresumable, no new log.
      log.mockClear();
      const restartedAgain = new RoomManager(database);
      expect(restartedAgain.snapshot(code, "lead", "lead-seat-token").status).toBe("unresumable");
      expect(log).not.toHaveBeenCalled();
      database.close();
    },
  );

  it("keeps the terminal event of a room that ended before it turned out unresumable", () => {
    const database = new RoomDatabase(":memory:");
    const { lead } = finishedRoom(new RoomManager(database), database);
    rewriteStoredEnvelope(database, lead.code, tamperedContent);
    const restarted = new RoomManager(database);
    expect(restarted.snapshot(lead.code, "lead", lead.seatToken).status).toBe("unresumable");
    expect(database.getRoom(lead.code)!.terminalEvent).toBe("completed");
    database.close();
  });
});
