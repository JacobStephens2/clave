import {
  canonicalStringify,
  content,
  contentBytes,
  sha256Hex,
  type ContentSet,
} from "@clave/content";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import storedV6Games from "../fixtures/stored-v6-envelopes.json" with { type: "json" };
import storedV7Games from "../fixtures/stored-v7-envelopes.json" with { type: "json" };
import { testSeed } from "./helpers.js";
import {
  ENGINE_VERSION,
  ResumeEnvelopeSchema,
  applyEnvelopeAction,
  createEnvelope,
  createGame,
  envelopeSnapshot,
  rehydrateEnvelope,
  type DanceComboHistoryEntry,
  type GameAction,
  type ResumeEnvelope,
  type Role,
} from "../src/index.js";

const roles: Role[] = ["lead", "follow"];
const INVALID = "Stored resume envelope is invalid.";
const CONTENT_MISMATCH = "Stored content does not match its hash.";
const UNREADABLE = "Stored state cannot be read by this release.";

// What a store hands back: the envelope as JSON, read again.
function stored(envelope: unknown): unknown {
  return JSON.parse(JSON.stringify(envelope));
}

// `steps` more actions on a game: both hands kept, then basic dances and finished lessons. Class
// Night by default, where a basic is free and so any number of them can be danced.
function played(
  steps: number,
  envelope: ResumeEnvelope = createEnvelope({
    seed: testSeed(11),
    gameId: "ROOM11",
    level: "lvl_001",
  }),
): ResumeEnvelope {
  for (let step = 0; step < steps; step += 1) {
    const { state } = envelope;
    const role = state.status === "setup" ? state.setupRole : state.activeRole;
    envelope = applied(
      envelope,
      state.status === "setup"
        ? { type: "CONFIRM_HAND", role }
        : state.phase === "dance"
          ? { type: "END_DANCE", role, callId: null }
          : { type: "END_LESSON", role },
    );
  }
  return envelope;
}

// The envelope as an older release would have stored it.
function storedByEngine(engineVersion: number, envelope: ResumeEnvelope): ResumeEnvelope {
  return { ...envelope, engineVersion, state: { ...envelope.state, engineVersion } };
}

// An engine 1 game: its log holds FRESHEN, which engine 3 removed.
function freshenedEngineOneGame(): ResumeEnvelope {
  const old = storedByEngine(1, played(6));
  (old.actions as unknown[]).splice(4, 0, {
    type: "FRESHEN",
    role: "lead",
    discardInstanceIds: [],
  });
  return old;
}

// The bundled content with some rules changed, as bytes and hash a stored envelope could carry.
function ownContent(rules: Partial<ContentSet["rules"]>) {
  const set: ContentSet = { ...content, rules: { ...content.rules, ...rules } };
  const contentBytes = canonicalStringify(set);
  return { set, contentBytes, contentHash: sha256Hex(contentBytes) };
}

function applied(envelope: ResumeEnvelope, ...actions: GameAction[]): ResumeEnvelope {
  for (const action of actions) {
    const result = applyEnvelopeAction(envelope, action);
    if (!result.ok) throw new Error(result.error.message);
    envelope = result.envelope;
  }
  return envelope;
}

describe("resume envelope", () => {
  it("resumes a new envelope round-tripped through JSON unchanged", () => {
    const envelope: ResumeEnvelope = createEnvelope({ seed: testSeed(7), gameId: "ROOM7" });
    expect(rehydrateEnvelope(stored(envelope))).toEqual({
      kind: "resumed",
      envelope,
      detail: null,
    });
  });

  describe("a game identifier carrying a seed", () => {
    const seed = "ab".repeat(32);
    const lowerId = `room-${seed}-id`;
    const mixedId = `room-${"aB".repeat(32)}-id`;
    const originWithSeed = (envelope: ResumeEnvelope) => ({
      state: { ...envelope.state, gameId: mixedId },
      retiredLogs: [],
    });
    const cases: [string, (envelope: ResumeEnvelope) => unknown][] = [
      [
        "stored state",
        (envelope) => ({ ...envelope, state: { ...envelope.state, gameId: lowerId } }),
      ],
      [
        "stored state and replay origin",
        (envelope) => {
          const state = { ...envelope.state, gameId: mixedId };
          return { ...envelope, state, origin: { state, retiredLogs: [] } };
        },
      ],
      [
        "a copy in the stored dance log",
        (envelope) => ({
          ...envelope,
          state: {
            ...envelope.state,
            gameId: mixedId,
            log: [{ sequence: 0, role: null, kind: "system", message: `Game ${mixedId}` }],
          },
        }),
      ],
      ["replay origin only", (envelope) => ({ ...envelope, origin: originWithSeed(envelope) })],
      [
        "older version with a readable state",
        (envelope) =>
          storedByEngine(3, { ...envelope, state: { ...envelope.state, gameId: mixedId } }),
      ],
      [
        "replay origin from an older version",
        (envelope) => storedByEngine(3, { ...envelope, origin: originWithSeed(envelope) }),
      ],
      [
        "replay origin with a divergent envelope seed",
        (envelope) => ({ ...envelope, seed: "cd".repeat(32), origin: originWithSeed(envelope) }),
      ],
      [
        "replay origin with an unreadable action log",
        (envelope) => ({
          ...envelope,
          actions: [{ type: "UNKNOWN" }],
          origin: originWithSeed(envelope),
        }),
      ],
      [
        "live identifier carrying the replay origin seed, with divergent live seeds",
        (envelope) => ({
          ...envelope,
          seed: "cd".repeat(32),
          state: { ...envelope.state, seed: "cd".repeat(32), gameId: lowerId },
          origin: { state: { ...envelope.state, gameId: "ORIGIN" }, retiredLogs: [] },
        }),
      ],
      [
        "live identifier carrying the replay origin seed, with unreadable retired logs",
        (envelope) => ({
          ...envelope,
          seed: "cd".repeat(32),
          state: { ...envelope.state, seed: "cd".repeat(32), gameId: lowerId },
          origin: {
            state: { ...envelope.state, gameId: "ORIGIN" },
            retiredLogs: [{ engineVersion: "current", reason: "replay-mismatch", actions: [] }],
          },
        }),
      ],
      [
        "a copy of the replay origin seed in the stored dance log, with divergent live seeds",
        (envelope) => ({
          ...envelope,
          seed: "cd".repeat(32),
          state: {
            ...envelope.state,
            seed: "cd".repeat(32),
            gameId: lowerId,
            log: [{ sequence: 0, role: null, kind: "system", message: `Game ${lowerId}` }],
          },
          origin: { state: { ...envelope.state, gameId: "ORIGIN" }, retiredLogs: [] },
        }),
      ],
      [
        "unreadable content with the replay origin seed in the live identifier",
        (envelope) => ({
          ...envelope,
          contentBytes: "{}",
          seed: "cd".repeat(32),
          state: { ...envelope.state, seed: "cd".repeat(32), gameId: lowerId },
          origin: { state: { ...envelope.state, gameId: "ORIGIN" }, retiredLogs: [] },
        }),
      ],
      [
        "invalid frame with readable state",
        (envelope) => ({
          ...envelope,
          engineVersion: undefined,
          state: { ...envelope.state, gameId: mixedId },
        }),
      ],
      [
        "unreadable content with uppercase identifier",
        (envelope) => ({
          ...envelope,
          contentBytes: "{}",
          state: { ...envelope.state, gameId: `room-${seed.toUpperCase()}-id` },
        }),
      ],
    ];

    it.each(cases)("ends the game safely for %s", (_, fixture) => {
      const envelope = createEnvelope({ seed, gameId: "ROOM7" });
      const result = rehydrateEnvelope(stored(fixture(envelope)));
      const { state, origin } = result.envelope;
      expect(
        state.gameId.toLowerCase().includes(seed),
        "stored state identifier contains the seed",
      ).toBe(false);
      expect(
        origin?.state.gameId.toLowerCase().includes(seed),
        "replay origin identifier contains the seed",
      ).toBe(false);
      for (const role of roles) {
        const snapshot = envelopeSnapshot(result.envelope, role);
        expect(
          JSON.stringify(snapshot).toLowerCase().includes(seed),
          `${role} Snapshot contains the seed`,
        ).toBe(false);
        expect(snapshot.status).toBe("unresumable");
      }
      expect(result.kind).toBe("unresumable");
      expect(rehydrateEnvelope(stored(result.envelope))).toEqual({
        kind: "resumed",
        envelope: result.envelope,
        detail: null,
      });
    });

    // The live seed fields name a different seed than the one that dealt the hidden hand.
    // The dealt seed sits only in the live game id and on the replay origin.
    it("does not publish the shuffle seed that dealt the hidden hand", () => {
      const liveSeed = "cd".repeat(32);
      const dealt = createEnvelope({ seed, gameId: "ROOM7" });
      const hiddenHand = dealt.state.players.follow.hand.map((card) => card.instanceId);
      const value = {
        ...dealt,
        seed: liveSeed,
        state: { ...dealt.state, seed: liveSeed, gameId: lowerId },
        origin: { state: { ...dealt.state, gameId: "ORIGIN" }, retiredLogs: [] },
      };

      const result = rehydrateEnvelope(stored(value));
      const published = JSON.stringify(envelopeSnapshot(result.envelope, "lead")).toLowerCase();

      expect(
        createGame({ seed, gameId: "ROOM7" }).players.follow.hand.map((card) => card.instanceId),
      ).toEqual(hiddenHand);
      for (const instanceId of hiddenHand) expect(published).not.toContain(instanceId);
      expect(published.includes(seed)).toBe(false);
      for (const role of roles)
        expect(JSON.stringify(envelopeSnapshot(result.envelope, role)).toLowerCase()).not.toContain(
          seed,
        );
    });
  });

  it("plays and shows a stored game by its own content, not the bundled content", () => {
    const own = ownContent({ incomePerTurn: 5 });
    const state = createGame({ seed: testSeed(3), content: own.set, contentHash: own.contentHash });
    const resumed = rehydrateEnvelope(
      stored({
        engineVersion: ENGINE_VERSION,
        contentHash: own.contentHash,
        contentBytes: own.contentBytes,
        seed: state.seed,
        actions: [],
        state,
      }),
    );
    expect(resumed.kind).toBe("resumed");
    const started = applied(
      resumed.envelope,
      { type: "CONFIRM_HAND", role: "lead" },
      { type: "CONFIRM_HAND", role: "follow" },
    );
    expect(envelopeSnapshot(started, "lead").self.money).toBe(5);
  });

  it("resumes an envelope stored before replay origins, replaying its log from the seed", () => {
    const envelope = played(6);
    expect(envelope).not.toHaveProperty("origin");
    expect(rehydrateEnvelope(stored(envelope))).toEqual({
      kind: "resumed",
      envelope,
      detail: null,
    });
  });

  describe("a same-version log that does not verify the stored state", () => {
    const corruptions: [string, (envelope: ResumeEnvelope) => void][] = [
      ["drift in the stored state", (envelope) => (envelope.state.shared.style += 3)],
      [
        "a log action the reducer rejects",
        (envelope) => (envelope.actions[2] = { type: "END_DANCE", role: "follow", callId: null }),
      ],
      [
        "a log that does not parse",
        (envelope) =>
          ((envelope.actions as unknown[])[3] = {
            type: "FRESHEN",
            role: "lead",
            discardInstanceIds: [],
          }),
      ],
    ];

    it.each(corruptions)("%s is a replay mismatch that keeps the stored state", (_, corrupt) => {
      const envelope = played(6);
      corrupt(envelope);
      const result = rehydrateEnvelope(stored(envelope));
      expect(result.kind).toBe("replay-mismatch");
      expect(result.detail).toEqual(expect.any(String));
      expect(result.envelope.state).toEqual(envelope.state);
      expect(result.envelope.actions).toEqual([]);
      expect(result.envelope.origin).toEqual({
        state: envelope.state,
        retiredLogs: [
          { engineVersion: ENGINE_VERSION, reason: "replay-mismatch", actions: envelope.actions },
        ],
      });
      expect(rehydrateEnvelope(stored(result.envelope)).kind).toBe("resumed");
    });

    it("does not resume an origin-bearing envelope whose stored seed differs from its state seed", () => {
      const drifted = played(6);
      drifted.state.shared.style += 3;
      const withOrigin = rehydrateEnvelope(stored(drifted)).envelope;
      expect(withOrigin.origin).toBeDefined();
      expect(withOrigin.seed).toBe(withOrigin.state.seed);
      const result = rehydrateEnvelope(stored({ ...withOrigin, seed: "ff".repeat(32) }));
      expect(result.kind).toBe("replay-mismatch");
      expect(result.envelope.seed).toBe(result.envelope.state.seed);
      expect(rehydrateEnvelope(stored(result.envelope)).kind).toBe("resumed");
    });

    it("preserves a safe identifier when an unreadable replay origin carries an unrelated seed", () => {
      const unrelatedSeed = "cd".repeat(32);
      const envelope = createEnvelope({ seed: testSeed(7), gameId: `room-${unrelatedSeed}` });
      const result = rehydrateEnvelope(
        stored({ ...envelope, origin: { state: { seed: unrelatedSeed } } }),
      );
      expect(result.kind).toBe("replay-mismatch");
      expect(result.envelope.state).toEqual(envelope.state);
      expect(rehydrateEnvelope(stored(result.envelope)).kind).toBe("resumed");
    });

    it("is a replay mismatch when its content cannot build the game its log replays from", () => {
      const own = ownContent({ startingPosition: "Half-Open" });
      const envelope = {
        ...played(6),
        contentHash: own.contentHash,
        contentBytes: own.contentBytes,
      };
      const result = rehydrateEnvelope(stored(envelope));
      expect(result.kind).toBe("replay-mismatch");
      expect(result.envelope.state).toEqual(envelope.state);
      expect(rehydrateEnvelope(stored(result.envelope)).kind).toBe("resumed");
    });
  });

  describe("an envelope stored by another engine version", () => {
    it("upgrades: the stored state becomes the replay origin and its log retires pre-upgrade", () => {
      const old = storedByEngine(3, played(6));
      const result = rehydrateEnvelope(stored(old));
      const upgradedState = { ...old.state, engineVersion: ENGINE_VERSION };
      expect(result.kind).toBe("upgraded");
      expect(result.detail).toEqual(expect.any(String));
      expect(result.envelope).toEqual({
        engineVersion: ENGINE_VERSION,
        contentHash: old.contentHash,
        contentBytes: old.contentBytes,
        seed: old.seed,
        actions: [],
        state: upgradedState,
        origin: {
          state: upgradedState,
          retiredLogs: [{ engineVersion: 3, reason: "pre-upgrade", actions: old.actions }],
        },
      });
    });

    it("resumes the actions played after an upgrade", () => {
      const upgraded = rehydrateEnvelope(stored(storedByEngine(3, played(6)))).envelope;
      const continued = applied(
        upgraded,
        { type: "END_DANCE", role: "lead", callId: null },
        { type: "END_LESSON", role: "lead" },
      );
      expect(rehydrateEnvelope(stored(continued))).toEqual({
        kind: "resumed",
        envelope: continued,
        detail: null,
      });
    });

    it("reads the rung of an 8-count danced before the ladder from its own outcome", () => {
      const old = storedByEngine(5, played(6));
      old.state.danceHistory[0]!.outcome = "stumble";
      for (const entry of old.state.danceHistory)
        for (const key of [
          "rung",
          "styleGained",
          "afinqueAfter",
          "callMade",
          "callOutcome",
          "songBonus",
          "hold",
        ] as const)
          delete (entry as Partial<DanceComboHistoryEntry>)[key];
      const result = rehydrateEnvelope(stored(old));
      expect(result.kind).toBe("upgraded");
      expect(
        envelopeSnapshot(result.envelope, "lead").danceHistory.map(({ outcome, rung }) => ({
          outcome,
          rung,
        })),
      ).toEqual([
        { outcome: "stumble", rung: "break" },
        { outcome: "basic", rung: "awkward" },
      ]);
      // Nothing is invented for an 8-count danced before the call: it made none and met none.
      expect(envelopeSnapshot(result.envelope, "lead").danceHistory).toEqual([
        expect.objectContaining({ callMade: null, callOutcome: null, songBonus: null, hold: null }),
        expect.objectContaining({ callMade: null, callOutcome: null, songBonus: null, hold: null }),
      ]);
    });

    it("upgrades an old log holding an action type this release does not know", () => {
      const old = freshenedEngineOneGame();
      const result = rehydrateEnvelope(stored(old));
      expect(result.kind).toBe("upgraded");
      expect(result.envelope.origin?.retiredLogs).toEqual([
        { engineVersion: 1, reason: "pre-upgrade", actions: old.actions },
      ]);
    });
  });

  it("reports a log stamped by the old upgrade path once, then resumes clean", () => {
    // The old upgrade path stamped the running version over a log that ran under engine 1,
    // kept no origin, and appended later actions to that same log.
    const old = freshenedEngineOneGame();
    const stamped = applied(
      storedByEngine(ENGINE_VERSION, old),
      { type: "END_DANCE", role: "lead", callId: null },
      { type: "END_LESSON", role: "lead" },
    );
    const first = rehydrateEnvelope(stored(stamped));
    expect(first.kind).toBe("replay-mismatch");
    expect(first.envelope.state).toEqual(stamped.state);
    const second = rehydrateEnvelope(stored(first.envelope));
    expect(second.kind).toBe("resumed");
    const continued = applied(second.envelope, { type: "END_DANCE", role: "follow", callId: null });
    expect(rehydrateEnvelope(stored(continued)).kind).toBe("resumed");
  });

  describe("an envelope stored by engine 7", () => {
    // Genuine engine 7 envelopes: no `justLearned`, and neither newer field on the turn.
    it.each(storedV7Games.map((game): [string, unknown] => [game.id, game.envelope]))(
      "%s resumes on its own state and plays on",
      (_id, envelope) => {
        const old = envelope as ResumeEnvelope;
        expect(old.engineVersion).toBe(7);
        expect(old.state).not.toHaveProperty("justLearned");
        const result = rehydrateEnvelope(stored(old));
        expect(result.kind).toBe("upgraded");
        expect(result.envelope.state).toMatchObject({
          ...old.state,
          engineVersion: ENGINE_VERSION,
          justLearned: { lead: null, follow: null },
        });
        for (const role of roles)
          expect(envelopeSnapshot(result.envelope, role)).toMatchObject({
            status: "playing",
            justLearned: { lead: null, follow: null },
            rules: { awkwardConnectionCost: null, level: null },
          });
        const undone = applied(result.envelope, {
          type: "UNDO_TURN",
          role: old.state.activeRole,
        });
        const continued = played(6, undone);
        expect(rehydrateEnvelope(stored(continued))).toEqual({
          kind: "resumed",
          envelope: continued,
          detail: null,
        });
      },
    );
  });

  describe("an envelope stored by engine 6", () => {
    // Genuine engine 6 envelopes: numeric seed, numeric shuffle state, engineVersion 6.
    it.each(storedV6Games.map((game): [string, unknown] => [game.id, game.envelope]))(
      "%s ends as Unresumable and rehydrates cleanly thereafter",
      (_id, envelope) => {
        const result = rehydrateEnvelope(stored(envelope));
        expect(result.kind).toBe("unresumable");
        expect(result.detail).toBe(UNREADABLE);
        expect(ResumeEnvelopeSchema.safeParse(result.envelope).success).toBe(true);
        for (const role of roles)
          expect(envelopeSnapshot(result.envelope, role)).toMatchObject({
            status: "unresumable",
            terminalReason: UNREADABLE,
          });
        expect(rehydrateEnvelope(stored(result.envelope)).kind).toBe("resumed");
      },
    );
  });

  describe("an envelope this release cannot safely resume", () => {
    const tamperedBytes = contentBytes.replace('"initialConnection":4', '"initialConnection":9');
    const cases: [string, () => unknown, string][] = [
      ["a value that is not an envelope", () => "not an envelope", INVALID],
      [
        "a same-version state that does not read",
        () => ({ ...played(6), state: { ...played(6).state, phase: "freshen" } }),
        INVALID,
      ],
      [
        "tampered content bytes under the bundled content's hash",
        () => ({ ...played(6), contentBytes: tamperedBytes }),
        CONTENT_MISMATCH,
      ],
      [
        "another engine version's state that does not read",
        () => {
          const old = storedByEngine(1, played(6));
          return { ...old, state: { ...old.state, phase: "freshen" } };
        },
        UNREADABLE,
      ],
    ];

    it.each(cases)("%s is unresumable with its reason on view", (_, value, reason) => {
      expect(tamperedBytes).not.toBe(contentBytes);
      const result = rehydrateEnvelope(stored(value()));
      expect(result.kind).toBe("unresumable");
      expect(result.detail).toBe(reason);
      for (const role of roles)
        expect(envelopeSnapshot(result.envelope, role)).toMatchObject({
          status: "unresumable",
          terminalReason: reason,
        });
      expect(rehydrateEnvelope(stored(result.envelope)).kind).toBe("resumed");
    });

    it("keeps a readable stored state, marked unresumable, inside an invalid envelope", () => {
      const envelope = played(6);
      const result = rehydrateEnvelope(stored({ ...envelope, engineVersion: undefined }));
      expect(result.kind).toBe("unresumable");
      expect(result.envelope.state).toEqual({
        ...envelope.state,
        status: "unresumable",
        phase: "terminal",
        terminalReason: INVALID,
      });
    });

    it("retires the live log of an unresumable envelope whose envelope engineVersion does not parse", () => {
      const envelope = played(6);
      const result = rehydrateEnvelope(stored({ ...envelope, engineVersion: undefined }));
      expect(result.kind).toBe("unresumable");
      expect(result.envelope.origin?.retiredLogs).toContainEqual(
        expect.objectContaining({
          engineVersion: envelope.state.engineVersion,
          reason: "unresumable",
          actions: envelope.actions,
        }),
      );
    });

    it("does not build a replacement game from a numeric seed", () => {
      const unreadable = (seed: number) => {
        const value = stored(played(0)) as {
          seed: unknown;
          state: { seed: unknown; phase: string };
        };
        value.seed = seed;
        value.state.seed = seed;
        value.state.phase = "freshen";
        return value;
      };
      const eleven = rehydrateEnvelope(unreadable(11));
      const twelve = rehydrateEnvelope(unreadable(12));
      expect(eleven.kind).toBe("unresumable");
      expect(twelve.kind).toBe("unresumable");
      expect(eleven.envelope.seed).toBe(twelve.envelope.seed);
      expect(eleven.envelope.state.seed).toBe(eleven.envelope.seed);
      expect(eleven.envelope.seed).toMatch(/^(?:[0-9a-f]{2}){32,}$/);
    });

    it("ends a readable game whose stored seed is a number as Unresumable on that same deal", () => {
      const envelope = played(4);
      const roundTripped = stored(envelope) as {
        seed: unknown;
        state: ResumeEnvelope["state"];
      };
      roundTripped.seed = 424242;
      const result = rehydrateEnvelope(roundTripped);
      expect(result.kind).toBe("unresumable");
      expect(result.envelope.seed).toBe(envelope.seed);
      expect(result.envelope.state).toEqual({
        ...roundTripped.state,
        status: "unresumable",
        phase: "terminal",
        terminalReason: INVALID,
      });
      for (const role of roles) {
        const snapshot = envelopeSnapshot(result.envelope, role);
        const json = JSON.stringify(snapshot);
        expect(snapshot).not.toHaveProperty("seed");
        expect(snapshot).not.toHaveProperty("shuffleState");
        expect(json).not.toContain(envelope.seed);
        expect(json).not.toContain("shuffleState");
        expect(json).not.toContain("counters");
      }
    });

    it("does not resume an uppercase stored seed by lowercasing it", () => {
      const envelope = played(2);
      const roundTripped = stored(envelope) as ResumeEnvelope;
      roundTripped.seed = roundTripped.seed.toUpperCase();
      const result = rehydrateEnvelope(roundTripped);
      expect(result.kind).toBe("unresumable");
      expect(result.envelope.seed).toBe(envelope.seed);
      expect(result.envelope.state.players).toEqual(envelope.state.players);
    });

    it("ends a stored game whose identifier carries its seed as unresumable instead of throwing", () => {
      const envelope = createEnvelope({ seed: testSeed(7), gameId: "ROOM7" });
      const value = stored(envelope) as ResumeEnvelope;
      const seed = "aa".repeat(32);
      value.seed = seed;
      value.state.gameId = `hot-${seed}`;
      value.contentBytes = tamperedBytes;
      const result = rehydrateEnvelope(stored(value));
      expect(result.kind).toBe("unresumable");
      expect(result.detail).toBe(CONTENT_MISMATCH);
      expect(result.envelope.state.gameId).not.toContain(seed);
      expect(rehydrateEnvelope(stored(result.envelope)).kind).toBe("resumed");
    });

    it("ends a stored state holding a card its content lacks as unresumable, and shows it", () => {
      const envelope = played(6);
      envelope.state.players.lead.hand.push({
        instanceId: "lead-99",
        cardId: "mov_999",
        owner: "lead",
      });
      const result = rehydrateEnvelope(stored(envelope));
      expect(result.kind).toBe("unresumable");
      expect(result.detail).toBe(INVALID);
      for (const role of roles)
        expect(envelopeSnapshot(result.envelope, role)).toMatchObject({
          status: "unresumable",
          terminalReason: INVALID,
        });
    });
  });
});

type JsonPath = (string | number)[];

// Every path into a JSON value, the value itself first.
function pathsOf(value: unknown, path: JsonPath = []): JsonPath[] {
  if (typeof value !== "object" || value === null) return [path];
  const entries: [string | number, unknown][] = Array.isArray(value)
    ? value.map((entry, index) => [index, entry])
    : Object.entries(value);
  return [path, ...entries.flatMap(([key, entry]) => pathsOf(entry, [...path, key]))];
}

// A copy of `base` with the value at each path replaced, or removed when `value` is undefined.
function corrupted(base: unknown, corruptions: { path: JsonPath; value: unknown }[]): unknown {
  let root = structuredClone(base);
  for (const { path, value } of corruptions) {
    if (path.length === 0) {
      root = value;
      continue;
    }
    const parent = path
      .slice(0, -1)
      .reduce<unknown>((node, key) => (node as Record<string | number, unknown>)?.[key], root);
    if (typeof parent !== "object" || parent === null) continue;
    const key = path.at(-1)!;
    if (value !== undefined) (parent as Record<string | number, unknown>)[key] = value;
    else if (Array.isArray(parent)) parent.splice(Number(key), 1);
    else delete (parent as Record<string | number, unknown>)[key];
  }
  return root;
}

describe("rehydrating any stored value", () => {
  // A game stored before replay origins, and an upgraded one with an origin and a retired log.
  const realEnvelopes = [
    stored(played(9)),
    stored(played(3, rehydrateEnvelope(stored(storedByEngine(3, played(9)))).envelope)),
  ];
  const replacement = fc.option(fc.oneof(fc.jsonValue(), fc.integer({ min: -1, max: 12 })), {
    nil: undefined,
  });
  // Half of them stored by another engine version, so upgrades are corrupted too.
  const storedBy = fc.oneof(
    fc.constant([]),
    fc
      .integer({ min: 1, max: 9 })
      .map((engineVersion) => [{ path: ["engineVersion"], value: engineVersion }]),
  );
  const corruptedEnvelope = fc.constantFrom(...realEnvelopes).chain((base) =>
    fc
      .tuple(
        storedBy,
        fc.array(fc.record({ path: fc.constantFrom(...pathsOf(base)), value: replacement }), {
          maxLength: 3,
        }),
      )
      .map(([version, corruptions]) => corrupted(base, [...version, ...corruptions])),
  );

  it("never throws, shows both roles, and resumes clean the second time", () => {
    fc.assert(
      fc.property(fc.oneof(fc.jsonValue(), corruptedEnvelope), (value) => {
        const first = rehydrateEnvelope(value);
        expect(first.detail === null).toBe(first.kind === "resumed");
        for (const role of roles)
          expect(envelopeSnapshot(first.envelope, role).viewerRole).toBe(role);
        expect(rehydrateEnvelope(stored(first.envelope)).kind).toBe("resumed");
      }),
      { numRuns: 400 },
    );
  }, 60_000);
});
