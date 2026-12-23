// @vitest-environment happy-dom
import { ENGINE_VERSION, applyEnvelopeAction, createEnvelope } from "@clave/engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import storedV6Raw from "../../engine/fixtures/stored-v6-envelopes.json" with { type: "json" };
import { useAppStore } from "../src/store.js";
import { installLocalStorage } from "./fake-audio.js";
import { testSeed } from "./test-seed.js";

/** Genuine previous-engine Resume envelopes, shared with the engine's own envelope tests. */
const storedV6Games = storedV6Raw as unknown as {
  id: string;
  envelope: { engineVersion: number; actions: unknown[]; state: { gameId: string } };
}[];

/** The genuine engine-6 Hot-seat game among them. */
const storedV6Hotseat = storedV6Games.find((game) =>
  game.envelope.state.gameId.startsWith("hot-"),
)!;

afterEach(() => {
  useAppStore.getState().leaveGame();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the online room store", () => {
  it("sends only the saved seat credentials in the authentication message", () => {
    const storage = installLocalStorage();
    const seat = { code: "ROOM", role: "lead", seatToken: "test-seat" };
    storage.setItem(
      "clave.onlineSeat.v1",
      JSON.stringify({ ...seat, type: "seat-hint", cachedLabel: "My room" }),
    );
    const send = vi.fn<(message: string) => void>();
    const socket = Object.assign(new EventTarget(), { send, close: vi.fn() });
    vi.stubGlobal("WebSocket", function FakeWebSocket() {
      return socket;
    });

    useAppStore.getState().resumeOnline();
    socket.dispatchEvent(new Event("open"));

    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(send.mock.calls[0]![0])).toEqual({
      type: "authenticate",
      ...seat,
      engineVersion: ENGINE_VERSION,
    });
  });
});

describe("the hot-seat store", () => {
  it("gives a new game an identifier that carries no seed", () => {
    installLocalStorage();
    // Every random draw is 7s, as in the e2e seeded deal.
    vi.stubGlobal("crypto", {
      getRandomValues: (values: Uint8Array | Uint32Array) => {
        values.fill(7);
        return values;
      },
    });
    useAppStore.getState().newHotseat();
    const { envelope, snapshot } = useAppStore.getState();
    expect(envelope).not.toBeNull();
    expect(envelope!.state.gameId).not.toBe("hot-7");
    expect(envelope!.state.gameId).not.toContain(envelope!.state.seed);
    expect(JSON.stringify(snapshot)).not.toContain(envelope!.state.seed);
    const saved = JSON.parse(localStorage.getItem("clave.hotseat.v1")!) as {
      state: { gameId: string };
    };
    expect(saved.state.gameId).toBe(envelope!.state.gameId);
  });

  it("mints a new game's seed from a full 256 bits of Web Crypto", () => {
    installLocalStorage();
    const draws: Uint8Array[] = [];
    vi.stubGlobal("crypto", {
      getRandomValues: (values: Uint8Array) => {
        // A distinct value per byte, so the seed must carry every byte drawn, in order.
        // Bytes past 9 exercise the a-f letters an uppercase encoding would break.
        for (let i = 0; i < values.length; i++) values[i] = i;
        draws.push(Uint8Array.from(values));
        return values;
      },
    });
    useAppStore.getState().newHotseat();
    const { envelope } = useAppStore.getState();
    expect(envelope).not.toBeNull();
    // The seed is this literal, the lowercase hex of one 32-byte Web Crypto draw.
    // Which draw is the seed does not matter: the game-id draw is a different width.
    // A shorter draw expanded to width, or one drawn byte repeated, cannot be this.
    const drawnSeed = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
    expect(envelope!.state.seed).toBe(drawnSeed);
    expect(envelope!.seed).toBe(drawnSeed);
    const seedDraw = draws.find(
      (bytes) =>
        [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("") === drawnSeed,
    );
    expect(seedDraw?.byteLength).toBe(32);
    const saved = JSON.parse(localStorage.getItem("clave.hotseat.v1")!) as {
      seed: string;
      state: { seed: string };
    };
    expect(saved.seed).toBe(drawnSeed);
    expect(saved.state.seed).toBe(drawnSeed);
  });

  it("upgrades a readable prior version on direct Hot-seat Resume", () => {
    const storage = installLocalStorage();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = useAppStore.getState;
    const envelope = createEnvelope({ seed: testSeed(151), gameId: "hot-upgrade" });
    const engineVersion = envelope.engineVersion - 1;
    const actions = [{ type: "OLDER_CONFIRM", role: "lead" }];
    const key = "clave.hotseat.v1";
    storage.setItem(
      key,
      JSON.stringify({
        ...envelope,
        engineVersion,
        actions,
        state: { ...envelope.state, engineVersion },
      }),
    );

    store().resumeHotseat();
    expect(store().snapshot).toMatchObject({ viewerRole: "lead", status: "setup" });
    expect(store().passTo).toBe("lead");
    const upgraded = storage.getItem(key)!;
    expect(JSON.parse(upgraded)).toEqual({
      ...envelope,
      origin: {
        state: envelope.state,
        retiredLogs: [{ engineVersion, reason: "pre-upgrade", actions }],
      },
    });
    expect(warn.mock.calls).toEqual([
      [
        `[clave] hot-seat Resume envelope upgraded: Engine version ${engineVersion} state resumed under engine version ${envelope.engineVersion}.`,
      ],
    ]);

    store().leaveGame();
    store().hydrate();
    expect(store().hasHotseatResume).toBe(true);
    expect(storage.getItem(key)).toBe(upgraded);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("ends an engine-6 Hot-seat game as Unresumable on direct Resume and stops offering it", () => {
    const storage = installLocalStorage();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = useAppStore.getState;
    const previous = storedV6Hotseat;
    const key = "clave.hotseat.v1";
    storage.setItem(key, JSON.stringify(previous.envelope));

    // No hydrate first: the Resume click itself meets the engine-6 Resume envelope.
    store().resumeHotseat();
    expect(store()).toMatchObject({ screen: "home", hasHotseatResume: false, snapshot: null });
    const ended = JSON.parse(storage.getItem(key)!) as {
      state: { gameId: string; status: string; terminalReason: string };
    };
    expect(ended.state).toMatchObject({
      gameId: previous.envelope.state.gameId,
      status: "unresumable",
      terminalReason: "Stored state cannot be read by this release.",
    });

    store().hydrate();
    expect(store().hasHotseatResume).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("ignores malformed Hot-seat JSON and can read again after a storage exception", () => {
    const storage = installLocalStorage();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = useAppStore.getState;
    const key = "clave.hotseat.v1";
    storage.setItem(key, "{");
    store().hydrate();
    expect(store().hasHotseatResume).toBe(false);
    store().resumeHotseat();
    expect(store()).toMatchObject({ screen: "home", hasHotseatResume: false, snapshot: null });
    expect(storage.getItem(key)).toBe("{");

    const envelope = createEnvelope({ seed: testSeed(151), gameId: "hot-read-retry" });
    const original = JSON.stringify(envelope, null, 2);
    storage.setItem(key, original);
    vi.spyOn(storage, "getItem").mockImplementationOnce(() => {
      throw new DOMException("Storage is blocked", "SecurityError");
    });
    store().resumeHotseat();
    expect(store()).toMatchObject({ screen: "home", hasHotseatResume: false, snapshot: null });
    store().resumeHotseat();
    expect(store().snapshot).toMatchObject({ viewerRole: "lead", status: "setup" });
    expect(storage.getItem(key)).toBe(original);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("solo dances", () => {
  it("repairs a Solo replay mismatch on Home before the human resumes", () => {
    const storage = installLocalStorage();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = useAppStore.getState;
    const envelope = createEnvelope({ seed: testSeed(151), gameId: "solo-replay-mismatch" });
    const actions = [{ type: "CONFIRM_HAND", role: "lead" }];
    const key = "clave.solo.v1";
    storage.setItem(key, JSON.stringify({ role: "follow", envelope: { ...envelope, actions } }));

    store().hydrate();
    expect(store().savedSoloRole).toBe("follow");
    expect(store().snapshot).toBeNull();
    const repaired = storage.getItem(key)!;
    expect(JSON.parse(repaired)).toEqual({
      role: "follow",
      envelope: {
        ...envelope,
        origin: {
          state: envelope.state,
          retiredLogs: [
            { engineVersion: envelope.engineVersion, reason: "replay-mismatch", actions },
          ],
        },
      },
    });
    expect(warn.mock.calls).toEqual([
      [
        "[clave] solo Resume envelope replay-mismatch: Replaying the stored action log gives a different state.",
      ],
    ]);

    store().hydrate();
    store().resumeSolo();
    expect(store().snapshot).toMatchObject({ viewerRole: "follow", status: "setup" });
    expect(store().passTo).toBeNull();
    expect(storage.getItem(key)).toBe(repaired);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("leaves a Solo Resume unavailable when its repair cannot be written and retries on Home", () => {
    const storage = installLocalStorage();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = useAppStore.getState;
    const envelope = createEnvelope({ seed: testSeed(151), gameId: "solo-repair-retry" });
    const key = "clave.solo.v1";
    const original = JSON.stringify({ role: "lead", envelope: { ...envelope, actions: [null] } });
    storage.setItem(key, original);
    const write = vi.spyOn(storage, "setItem").mockImplementationOnce(() => {
      throw new DOMException("Storage is full", "QuotaExceededError");
    });

    store().resumeSolo();
    expect(store()).toMatchObject({ screen: "home", savedSoloRole: null, snapshot: null });
    expect(storage.getItem(key)).toBe(original);
    expect(warn).not.toHaveBeenCalled();

    store().hydrate();
    expect(store().savedSoloRole).toBe("lead");
    const repaired = storage.getItem(key)!;
    expect(repaired).not.toBe(original);
    write.mockClear();
    store().resumeSolo();
    expect(store().snapshot).toMatchObject({ viewerRole: "lead", status: "setup" });
    expect(storage.getItem(key)).toBe(repaired);
    expect(write).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("keeps the human's view and save through a bot turn, skip, exit and reload", () => {
    const storage = installLocalStorage();
    const store = useAppStore.getState;
    const beacon = vi.fn();
    vi.stubGlobal("navigator", { sendBeacon: beacon });
    storage.setItem("clave.hotseat.v1", "couch");
    storage.setItem("clave.onlineSeat.v1", "room");
    store().newSolo("follow");
    const initial = store().snapshot!;
    expect(initial.viewerRole).toBe("follow");
    store().dispatch({ type: "CONFIRM_HAND", role: "lead" });
    expect(store().snapshot).toBe(initial);
    store().advanceBot(initial, true);
    const mine = store().snapshot!;
    expect(mine.setupRole).toBe("follow");
    store().advanceBot(initial, true);
    expect(store().snapshot).toBe(mine);
    store().dispatch({ type: "CONFIRM_HAND", role: "follow" });
    const before = store().snapshot!;
    store().advanceBot(before);
    const mid = store().snapshot!;
    expect(mid.viewerRole).toBe("follow");
    expect(mid.sequence).toBe(before.sequence + 1);
    expect(store().passTo).toBeNull();
    store().leaveGame();
    store().advanceBot(mid);
    expect(store().screen).toBe("home");
    store().hydrate();
    expect(store().savedSoloRole).toBe("follow");
    store().resumeSolo();
    expect(store().snapshot).toEqual(mid);
    store().advanceBot(mid, true);
    expect(store().snapshot!.sequence).toBe(mid.sequence);
    store().advanceBot(store().snapshot!, true);
    expect(store().snapshot!.activeRole).toBe("follow");
    expect(store().snapshot!.songIndex).toBe(1);
    expect(storage.getItem("clave.hotseat.v1")).toBe("couch");
    expect(storage.getItem("clave.onlineSeat.v1")).toBe("room");
    expect(beacon).not.toHaveBeenCalled();
  });

  it.each([
    ["missing storage", null],
    ["malformed JSON", "{"],
    ["a missing wrapper", "null"],
    ["a missing envelope field", '{"role":"lead"}'],
    ["an invalid role", '{"role":"Lead","envelope":null}'],
  ])("leaves Solo Resume unavailable for %s", (_case, raw) => {
    const storage = installLocalStorage();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = useAppStore.getState;
    const key = "clave.solo.v1";
    if (raw !== null) storage.setItem(key, raw);
    store().hydrate();
    expect(store().savedSoloRole).toBeNull();
    store().resumeSolo();
    expect(store()).toMatchObject({ screen: "home", savedSoloRole: null, snapshot: null });
    expect(storage.getItem(key)).toBe(raw);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("browser Resume envelopes", () => {
  it.each([
    {
      mode: "hot-seat",
      key: "clave.hotseat.v1",
      wrap: (envelope: object) => envelope,
      resume: "resumeHotseat",
    },
    {
      mode: "solo",
      key: "clave.solo.v1",
      wrap: (envelope: object) => ({ role: "follow", envelope }),
      resume: "resumeSolo",
    },
  ] as const)("durably ends an Unresumable $mode envelope", ({ mode, key, wrap, resume }) => {
    const storage = installLocalStorage();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = useAppStore.getState;
    const previous = storedV6Hotseat;
    storage.setItem(key, JSON.stringify(wrap(previous.envelope)));

    store().hydrate();
    expect(store()).toMatchObject({ hasHotseatResume: false, savedSoloRole: null });
    const ended = storage.getItem(key)!;
    const state = expect.objectContaining({
      gameId: previous.envelope.state.gameId,
      status: "unresumable",
      terminalReason: "Stored state cannot be read by this release.",
    });
    expect(JSON.parse(ended)).toMatchObject(
      wrap({
        state,
        actions: [],
        origin: {
          state,
          retiredLogs: [
            {
              engineVersion: previous.envelope.engineVersion,
              reason: "unresumable",
              actions: previous.envelope.actions,
            },
          ],
        },
      }),
    );

    store().hydrate();
    store()[resume]();
    expect(store()).toMatchObject({
      screen: "home",
      hasHotseatResume: false,
      savedSoloRole: null,
      snapshot: null,
    });
    expect(storage.getItem(key)).toBe(ended);
    expect(warn.mock.calls).toEqual([
      [`[clave] ${mode} Resume envelope unresumable: Stored state cannot be read by this release.`],
    ]);
  });

  it("preserves newer Solo play when a repair starts from stale storage bytes", () => {
    const storage = installLocalStorage();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = useAppStore.getState;
    const key = "clave.solo.v1";
    const old = createEnvelope({ seed: testSeed(151), gameId: "solo-stale" });
    const newer = createEnvelope({ seed: testSeed(152), gameId: "solo-current" });
    const played = applyEnvelopeAction(newer, { type: "CONFIRM_HAND", role: "lead" });
    if (!played.ok) throw new Error(played.error.message);
    const current = JSON.stringify({ role: "follow", envelope: played.envelope });
    const stale = JSON.stringify({ role: "lead", envelope: { ...old, actions: [null] } });

    // Another tab commits a different dance after this tab has observed the old bytes.
    storage.setItem(key, stale);
    const getItem = storage.getItem;
    vi.spyOn(storage, "getItem").mockImplementation((item) => {
      const observed = getItem(item);
      if (item === key && observed === stale) storage.setItem(key, current);
      return observed;
    });

    store().hydrate();
    expect(JSON.parse(storage.getItem(key)!).envelope.state.gameId).toBe("solo-current");
    expect(storage.getItem(key)).toBe(current);
    expect(store().savedSoloRole).toBeNull();
    expect(warn).not.toHaveBeenCalled();

    store().hydrate();
    expect(store().savedSoloRole).toBe("follow");
    store().resumeSolo();
    expect(store().snapshot).toMatchObject({ viewerRole: "follow", setupRole: "follow" });
    expect(storage.getItem(key)).toBe(current);
  });

  it("isolates creation, accepted actions and discard across the two browser entries", () => {
    const storage = installLocalStorage();
    const store = useAppStore.getState;
    const hotseat = "clave.hotseat.v1";
    const solo = "clave.solo.v1";
    const room = "clave.onlineSeat.v1";
    storage.setItem(room, "room-seat");
    store().newHotseat();
    const firstHotseat = storage.getItem(hotseat);
    store().newSolo("lead");
    const firstSolo = storage.getItem(solo);
    expect(storage.getItem(hotseat)).toBe(firstHotseat);

    store().dispatch({ type: "CONFIRM_HAND", role: "lead" });
    const playedSolo = storage.getItem(solo);
    expect(playedSolo).not.toBe(firstSolo);
    expect(storage.getItem(hotseat)).toBe(firstHotseat);
    store().newHotseat();
    const nextHotseat = storage.getItem(hotseat);
    expect(storage.getItem(solo)).toBe(playedSolo);

    store().acceptPass();
    store().dispatch({ type: "CONFIRM_HAND", role: "lead" });
    expect(store().passTo).toBe("follow");
    const playedHotseat = storage.getItem(hotseat);
    expect(playedHotseat).not.toBe(nextHotseat);
    expect(storage.getItem(solo)).toBe(playedSolo);

    store().leaveGame();
    store().discardSolo();
    expect(storage.getItem(solo)).toBeNull();
    expect(storage.getItem(hotseat)).toBe(playedHotseat);
    store().newSolo("follow");
    const lastSolo = storage.getItem(solo);
    store().leaveGame();
    store().discardHotseat();
    expect(storage.getItem(hotseat)).toBeNull();
    expect(storage.getItem(solo)).toBe(lastSolo);
    expect(storage.getItem(room)).toBe("room-seat");
  });
});
