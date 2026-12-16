// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import storedV6Raw from "../../engine/fixtures/stored-v6-envelopes.json" with { type: "json" };
import { useAppStore } from "../src/store.js";
import { installLocalStorage } from "./fake-audio.js";

/** Genuine previous-engine saves, shared with the engine's own envelope tests. */
const storedV6Games = storedV6Raw as unknown as {
  id: string;
  envelope: { state: { gameId: string } };
}[];

describe("the hot-seat store", () => {
  afterEach(() => vi.unstubAllGlobals());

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
    vi.stubGlobal("crypto", {
      getRandomValues: (values: Uint8Array | Uint32Array) => {
        values.fill(7);
        return values;
      },
    });
    useAppStore.getState().newHotseat();
    const { envelope } = useAppStore.getState();
    expect(envelope).not.toBeNull();
    // The 32 bytes drawn, hex-encoded - not a 32-bit draw expanded into the encoding.
    expect(envelope!.state.seed).toBe("07".repeat(32));
    expect(envelope!.seed).toBe("07".repeat(32));
    const saved = JSON.parse(localStorage.getItem("clave.hotseat.v1")!) as {
      seed: string;
      state: { seed: string };
    };
    expect(saved.seed).toBe("07".repeat(32));
    expect(saved.state.seed).toBe("07".repeat(32));
  });

  it("does not offer a saved previous-version hot-seat game for resume", () => {
    installLocalStorage();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const previous = storedV6Games.find((game) => game.envelope.state.gameId.startsWith("hot-"));
    expect(previous).toBeDefined();
    localStorage.setItem("clave.hotseat.v1", JSON.stringify(previous!.envelope));
    useAppStore.setState({ screen: "home", mode: null, envelope: null, snapshot: null });
    useAppStore.getState().hydrate();
    expect(useAppStore.getState().hasHotseatResume).toBe(false);
    const saved = JSON.parse(localStorage.getItem("clave.hotseat.v1")!) as {
      state: { status: string; terminalReason: string | null };
    };
    expect(saved.state.status).toBe("unresumable");
    expect(saved.state.terminalReason).toBe("Stored state cannot be read by this release.");
    useAppStore.getState().resumeHotseat();
    expect(useAppStore.getState().screen).toBe("home");
    expect(useAppStore.getState().hasHotseatResume).toBe(false);
  });
});

describe("solo dances", () => {
  afterEach(() => {
    useAppStore.getState().leaveGame();
    vi.unstubAllGlobals();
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

  it("ignores an invalid saved role", () => {
    const storage = installLocalStorage();
    storage.setItem("clave.solo.v1", JSON.stringify({ role: "third" }));
    useAppStore.getState().hydrate();
    expect(useAppStore.getState().savedSoloRole).toBeNull();
  });
});
