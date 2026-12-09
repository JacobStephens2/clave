// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAppStore } from "../src/store.js";
import { installLocalStorage } from "./fake-audio.js";

describe("the hot-seat store", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gives a new game an identifier that carries no seed", () => {
    installLocalStorage();
    // Every random draw is 7s, as in the e2e seeded deal: the game's numeric seed is 7.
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
});
