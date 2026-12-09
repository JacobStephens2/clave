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
