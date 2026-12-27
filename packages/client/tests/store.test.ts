// @vitest-environment happy-dom
import { ENGINE_VERSION, applyEnvelopeAction, createEnvelope } from "@clave/engine";
import { afterEach, describe, expect, it, vi } from "vitest";
import storedV6Raw from "../../engine/fixtures/stored-v6-envelopes.json" with { type: "json" };
import type { OnlineSeat, RoomTransport } from "../src/room.js";
import { createAppStore, useAppStore } from "../src/store.js";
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

class TestSocket extends EventTarget {
  readyState: WebSocket["readyState"] = WebSocket.CONNECTING;
  sent: unknown[] = [];

  open() {
    this.readyState = WebSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  send(frame: string) {
    this.sent.push(JSON.parse(frame));
  }

  receive(message: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }

  close(code = 1006, reason = "") {
    this.readyState = WebSocket.CLOSED;
    this.dispatchEvent(new CloseEvent("close", { code, reason }));
  }
}

const seatKey = "clave.onlineSeat.v1";
const lead = { code: "ROOM", role: "lead", seatToken: "test-seat" } as const;
const follow = { code: "LATE", role: "follow", seatToken: "late-seat" } as const;

function roomGame() {
  const storage = installLocalStorage();
  const sockets: TestSocket[] = [];
  const requests: {
    resolve: (seat: Partial<OnlineSeat>) => void;
    reject: (error: Error) => void;
  }[] = [];
  const transport: RoomTransport = {
    request: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
    connect: () => {
      const socket = new TestSocket();
      sockets.push(socket);
      return socket;
    },
  };
  const store = createAppStore(transport).getState;
  return { store, requests, sockets, storage, transport };
}

function resumeRoom() {
  const game = roomGame();
  game.storage.setItem(seatKey, JSON.stringify(lead));
  game.store().resumeOnline();
  const socket = game.sockets[0]!;
  socket.open();
  return { ...game, socket };
}

describe("the online room store", () => {
  const action = { type: "CONFIRM_HAND", role: "lead" } as const;
  const authentication = { type: "authenticate", ...lead, engineVersion: ENGINE_VERSION };
  it.each(["create first", "join first"] as const)(
    "saves and connects only the newer Join when responses arrive %s",
    async (order) => {
      const { store, storage, requests, sockets } = roomGame();
      const create = store().createOnline("lead");
      const join = store().joinOnline("LATE", "follow");
      const extra = { ...follow, label: "Ignore me" };
      if (order === "create first") {
        requests[0]!.resolve(lead);
        await create;
        expect(store().screen).toBe("home");
        expect(sockets).toHaveLength(0);
        expect(storage.getItem(seatKey)).toBeNull();
      }
      requests[1]!.resolve(extra);
      await join;
      if (order === "join first") {
        requests[0]!.resolve(lead);
        await create;
      }
      expect(store()).toMatchObject({ mode: "online", viewerRole: "follow", error: null });
      expect(JSON.parse(storage.getItem(seatKey)!)).toEqual(follow);
      expect(sockets).toHaveLength(1);
      sockets[0]!.open();
      expect(sockets[0]!.sent).toEqual([
        { type: "authenticate", ...follow, engineVersion: ENGINE_VERSION },
      ]);
    },
  );

  it.each([
    { code: "LATE", role: "follow" },
    { ...follow, seatToken: "" },
    { ...follow, code: "   " },
  ] as const)("keeps the saved seat when Join returns unusable credentials %j", async (invalid) => {
    const { store, storage, sockets, requests } = roomGame();
    storage.setItem(seatKey, JSON.stringify(lead));
    const pending = store().joinOnline("LATE", "follow");
    requests[0]!.resolve(invalid);
    await pending;
    expect(store().error).toBe("Could not join that room.");
    expect(storage.getItem(seatKey)).toBe(JSON.stringify(lead));
    expect(sockets).toHaveLength(0);
  });

  it("closes the replacement socket if the new seat cannot be saved", async () => {
    const { store, storage, requests, sockets, socket } = resumeRoom();
    vi.spyOn(storage, "setItem").mockImplementationOnce(() => {
      throw new Error("Storage full");
    });
    const pending = store().createOnline("follow");
    requests[0]!.resolve(follow);
    await pending;
    expect(store()).toMatchObject({ onlineSeat: { code: "ROOM" }, error: "Storage full" });
    expect(storage.getItem(seatKey)).toBe(JSON.stringify(lead));
    expect(socket.readyState).toBe(WebSocket.OPEN);
    expect(sockets[1]!.readyState).toBe(WebSocket.CLOSED);
  });

  it("keeps the recap and seat if a replacement socket cannot be created", async () => {
    const { store, storage, requests, socket, transport } = resumeRoom();
    const recap = { sequence: 21, status: "completed" };
    socket.receive({ type: "snapshot", snapshot: recap });
    transport.connect = () => {
      throw new DOMException("Connection blocked", "SecurityError");
    };
    const pending = store().joinOnline("NEXT", "follow");
    requests[0]!.resolve({ ...follow, code: "NEXT" });
    await pending;
    expect(store()).toMatchObject({
      snapshot: recap,
      error: "Connection blocked",
      connection: "connected",
    });
    expect(storage.getItem(seatKey)).toBe(JSON.stringify(lead));
    expect(socket.readyState).toBe(WebSocket.OPEN);
  });

  it("keeps the previous seat and latest error when both requests fail", async () => {
    const { store, storage, requests, sockets } = roomGame();
    storage.setItem(seatKey, JSON.stringify(lead));
    store().hydrate();
    const join = store().joinOnline("LATE", "follow");
    const create = store().createOnline("lead");
    requests[1]!.reject(new Error("The dance floor is full."));
    await create;
    requests[0]!.reject(new Error("Too late."));
    await join;
    expect(store()).toMatchObject({
      screen: "home",
      error: "The dance floor is full.",
      hasOnlineResume: true,
    });
    expect(storage.getItem(seatKey)).toBe(JSON.stringify(lead));
    expect(sockets).toHaveLength(0);
  });

  it("reclaims the saved role even when a join is still pending", async () => {
    const { store, storage, requests, sockets } = roomGame();
    storage.setItem(seatKey, JSON.stringify(lead));
    const join = store().joinOnline("LATE", "follow");
    store().resumeOnline();
    requests[0]!.resolve(follow);
    await join;
    expect(store()).toMatchObject({ viewerRole: "lead", mode: "online", error: null });
    expect(storage.getItem(seatKey)).toBe(JSON.stringify(lead));
    expect(sockets).toHaveLength(1);
    sockets[0]!.open();
    expect(sockets[0]!.sent).toEqual([
      { type: "authenticate", ...lead, engineVersion: ENGINE_VERSION },
    ]);
  });

  it("keeps the resumed Hot-seat game when a late join succeeds", async () => {
    const { store, storage, requests, sockets } = roomGame();
    store().newHotseat();
    store().leaveGame();
    const pending = store().joinOnline("LATE", "follow");
    store().resumeHotseat();
    const view = structuredClone(store().snapshot);
    requests[0]!.resolve(follow);
    await pending;

    expect(store().mode).toBe("hotseat");
    expect(store().snapshot).toEqual(view);
    expect(storage.getItem(seatKey)).toBeNull();
    expect(sockets).toHaveLength(0);
  });

  it("sends only the saved seat credentials in the authentication message", () => {
    const { store, storage, sockets } = roomGame();
    storage.setItem(
      seatKey,
      JSON.stringify({ ...lead, type: "seat-hint", cachedLabel: "My room" }),
    );
    store().resumeOnline();
    const socket = sockets[0]!;
    store().dispatch(action);
    socket.open();
    store().dispatch(action);
    expect(socket.sent).toEqual([authentication]);

    socket.receive({ type: "snapshot", snapshot: { sequence: 2 } });
    socket.receive({ type: "snapshot", snapshot: { sequence: 4 } });
    store().dispatch(action);
    expect(socket.sent).toEqual([authentication, { type: "action", sequence: 4, action }]);
  });

  it.each([
    "newSolo",
    "resumeSolo",
    "newHotseat",
    "resumeHotseat",
    "leaveGame",
    "forgetOnline",
  ] as const)("ignores pending requests, late frames and retries after %s", async (exit) => {
    vi.useFakeTimers();
    const { store, storage, sockets, requests } = roomGame();
    store().newHotseat();
    store().newSolo("lead");
    store().leaveGame();
    storage.setItem(seatKey, JSON.stringify(lead));
    store().resumeOnline();
    const socket = sockets[0]!;
    socket.open();
    socket.receive({ type: "snapshot", snapshot: { sequence: 7 } });
    socket.close(4408);
    const pending = store().joinOnline("LATE", "follow");
    if (exit === "newSolo") store().newSolo("follow");
    else store()[exit]();
    const { screen, mode, snapshot, connection, partnerPresence, onlineSeat, error } = store();
    const chosen = structuredClone({
      screen,
      mode,
      snapshot,
      connection,
      partnerPresence,
      onlineSeat,
      error,
    });
    requests[0]!.resolve(follow);
    await pending;
    socket.open();
    socket.receive({ type: "snapshot", snapshot: { sequence: 8 } });
    socket.receive({ type: "error", message: "stale" });
    socket.close(4401, "stale");
    vi.advanceTimersByTime(60_000);

    expect(store()).toMatchObject(chosen);
    expect(sockets).toHaveLength(1);
    expect(storage.getItem(seatKey)).toBe(exit === "forgetOnline" ? null : JSON.stringify(lead));
  });

  it("detaches the live Room before Hot-seat Resume closes its socket", () => {
    vi.useFakeTimers();
    const { store, storage, sockets } = roomGame();
    store().newHotseat();
    store().leaveGame();
    storage.setItem(seatKey, JSON.stringify(lead));
    store().resumeOnline();
    const socket = sockets[0]!;
    socket.open();
    socket.receive({ type: "presence", partner: "connected" });
    store().resumeHotseat();
    const view = structuredClone(store().snapshot);
    expect(socket.readyState).toBe(WebSocket.CLOSED);
    socket.receive({ type: "snapshot", snapshot: { sequence: 42 } });
    socket.receive({ type: "presence", partner: "away" });
    socket.close(4401, "Expired");
    vi.advanceTimersByTime(20_000);
    expect(store()).toMatchObject({
      mode: "hotseat",
      onlineSeat: null,
      connection: "offline",
      partnerPresence: null,
      error: null,
    });
    expect(store().snapshot).toEqual(view);
    expect(sockets).toHaveLength(1);
  });

  it("keeps the recap through a failed rematch and clears it when a new seat connects", async () => {
    const { store, storage, sockets, requests, socket } = resumeRoom();
    const recap = { sequence: 90, status: "completed" };
    socket.receive({ type: "snapshot", snapshot: recap });
    socket.receive({ type: "presence", partner: "connected" });
    const first = store().createOnline("lead");
    requests[0]!.reject(new Error("Full"));
    await first;
    expect(store()).toMatchObject({ snapshot: recap, partnerPresence: "connected", error: "Full" });
    expect(storage.getItem(seatKey)).toBe(JSON.stringify(lead));
    expect(socket.readyState).toBe(WebSocket.OPEN);

    const second = store().createOnline("lead");
    const next = { ...lead, code: "NEXT", seatToken: "next-seat" };
    requests[1]!.resolve(next);
    await second;
    socket.receive({ type: "snapshot", snapshot: recap });
    socket.receive({ type: "presence", partner: "away" });
    expect(socket.readyState).toBe(WebSocket.CLOSED);
    expect(store()).toMatchObject({
      snapshot: null,
      partnerPresence: null,
      connection: "connecting",
      error: null,
      onlineSeat: { code: "NEXT" },
    });
    expect(storage.getItem(seatKey)).toBe(JSON.stringify(next));
    expect(sockets).toHaveLength(2);
  });

  it.each(["completed", "lost", "unresumable"])("retires a %s seat on Leave", (status) => {
    const { store, storage, socket } = resumeRoom();
    socket.receive({ type: "snapshot", snapshot: { sequence: 21, status } });
    store().leaveGame();
    expect(storage.getItem(seatKey)).toBeNull();
    expect(store()).toMatchObject({ screen: "home", hasOnlineResume: false, onlineSeat: null });
  });

  it("resumes an unfinished seat without inheriting its queued retry or Snapshot", () => {
    vi.useFakeTimers();
    const { store, sockets, socket, storage } = resumeRoom();
    socket.receive({ type: "snapshot", snapshot: { status: "playing", sequence: 31 } });
    socket.close(4408);
    store().leaveGame();
    expect(store()).toMatchObject({ hasOnlineResume: true, snapshot: null, screen: "home" });
    expect(storage.getItem(seatKey)).toBe(JSON.stringify(lead));
    store().resumeOnline();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(2);
    sockets[1]!.open();
    store().dispatch(action);
    expect(sockets[1]!.sent).toEqual([authentication]);
    expect(store()).toMatchObject({ snapshot: null, connection: "connecting" });
  });

  it("backs off through missed authentication and resets only on a new Snapshot", () => {
    vi.useFakeTimers();
    const { store, sockets, socket } = resumeRoom();
    socket.receive({ type: "snapshot", snapshot: { sequence: 5 } });
    socket.receive({ type: "presence", partner: "connected" });
    socket.close(1012);
    expect(store()).toMatchObject({
      connection: "reconnecting",
      partnerPresence: null,
      snapshot: { sequence: 5 },
    });
    store().dispatch(action);
    expect(store().error).toBe("Reconnect before taking an action.");
    expect(socket.sent).toEqual([authentication]);

    for (const delay of [1000, 2000, 4000, 8000, 10000, 10000]) {
      const count = sockets.length;
      vi.advanceTimersByTime(delay - 1);
      expect(sockets).toHaveLength(count);
      vi.advanceTimersByTime(1);
      expect(sockets).toHaveLength(count + 1);
      const retry = sockets[count]!;
      retry.open();
      socket.receive({ type: "snapshot", snapshot: { sequence: 99 } });
      expect(store().snapshot?.sequence).toBe(5);
      retry.receive({ type: "presence", partner: "connected" });
      store().dispatch(action);
      expect(store().error).toBe("Reconnect before taking an action.");
      expect(retry.sent).toEqual([authentication]);
      retry.close(4408);
    }
    vi.advanceTimersByTime(10_000);
    const recovered = sockets.at(-1)!;
    recovered.open();
    recovered.receive({ type: "snapshot", snapshot: { sequence: 8 } });
    expect(store()).toMatchObject({ connection: "connected", error: null });
    store().dispatch(action);
    expect(recovered.sent).toEqual([authentication, { type: "action", sequence: 8, action }]);
    recovered.close();
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(9);
  });

  it.each([4401, 4409])("stops on %i and surfaces the server's reason", (code) => {
    vi.useFakeTimers();
    const { store, sockets, socket } = resumeRoom();
    socket.receive({ type: "presence", partner: "connected" });
    socket.close(code, "Seat unavailable");
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(store()).toMatchObject({
      connection: "offline",
      partnerPresence: null,
      error: "Seat unavailable",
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
