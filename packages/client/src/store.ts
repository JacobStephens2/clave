import {
  applyEnvelopeAction,
  chooseBotAction,
  createEnvelope,
  envelopeSnapshot,
  type GameAction,
  type PlayerSnapshot,
  type ResumeEnvelope,
  type Role,
} from "@clave/engine";
import { create, type StoreApi } from "zustand";
import { hotseatResume, soloResume } from "./browser-resume.js";
import { browserRooms, createRoom, type RoomTransport, type RoomView } from "./room.js";

export type { PartnerPresence } from "./room.js";

export type GameMode = "hotseat" | "online" | "solo";

interface AppStore extends RoomView {
  screen: "home" | "game";
  mode: GameMode | null;
  envelope: ResumeEnvelope | null;
  viewerRole: Role;
  passTo: Role | null;
  hasHotseatResume: boolean;
  savedSoloRole: Role | null;
  hydrate: () => void;
  newHotseat: () => void;
  newSolo: (role: Role) => void;
  resumeSolo: () => void;
  discardSolo: () => void;
  advanceBot: (expected: PlayerSnapshot, skip?: boolean) => void;
  resumeHotseat: () => void;
  discardHotseat: () => void;
  acceptPass: () => void;
  dispatch: (action: GameAction) => void;
  createOnline: (role: Role) => Promise<void>;
  joinOnline: (code: string, role: Role) => Promise<void>;
  resumeOnline: () => void;
  forgetOnline: () => void;
  leaveGame: () => void;
  clearError: () => void;
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A full-width shuffle seed: 256 bits from Web Crypto, hex-encoded (ADR 0002). */
function randomSeed(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

/** A local identifier drawn independently so it never carries the game's seed. */
function randomGameId(prefix = "hot"): string {
  return `${prefix}-${toHex(crypto.getRandomValues(new Uint8Array(8)))}`;
}

function desiredRole(envelope: ResumeEnvelope): Role {
  return envelope.state.status === "setup" ? envelope.state.setupRole : envelope.state.activeRole;
}

function completionBeacon(envelope: ResumeEnvelope): void {
  if (envelope.state.status !== "completed" && envelope.state.status !== "lost") return;
  const payload = JSON.stringify({ gameId: envelope.state.gameId, type: envelope.state.status });
  navigator.sendBeacon?.("/api/events/hotseat", new Blob([payload], { type: "application/json" }));
}

export function createAppStore(transport: RoomTransport) {
  return create<AppStore>((set, get) => initialState(set, get, transport));
}

export const useAppStore = createAppStore(browserRooms);

function initialState(
  set: StoreApi<AppStore>["setState"],
  get: () => AppStore,
  transport: RoomTransport,
): AppStore {
  const room = createRoom(transport, (update) => {
    if (update.onlineSeat) {
      set({
        ...update,
        screen: "game",
        mode: "online",
        viewerRole: update.onlineSeat.role,
        envelope: null,
        passTo: null,
      });
    } else {
      set(update);
    }
  });
  // Always publish the human's view. The bot receives its own snapshot only
  // inside advanceBot. Solo games never emit two-player completion beacons.
  const publishSolo = (envelope: ResumeEnvelope, role: Role) => {
    set({
      screen: "game",
      mode: "solo",
      envelope,
      viewerRole: role,
      savedSoloRole: role,
      snapshot: envelopeSnapshot(envelope, role),
      passTo: null,
      error: null,
    });
  };

  const saveAndPublishSolo = (envelope: ResumeEnvelope, role: Role): void => {
    soloResume.write({ role, envelope });
    publishSolo(envelope, role);
  };

  return {
    screen: "home",
    mode: null,
    envelope: null,
    snapshot: null,
    viewerRole: "lead",
    passTo: null,
    onlineSeat: null,
    connection: "offline",
    partnerPresence: null,
    error: null,
    hasHotseatResume: false,
    savedSoloRole: null,
    hasOnlineResume: false,

    hydrate: () => {
      set({
        hasHotseatResume: Boolean(hotseatResume.read()),
        hasOnlineResume: room.hasSavedSeat(),
        savedSoloRole: soloResume.read()?.role ?? null,
      });
    },

    newSolo: (role) => {
      room.leave(false);
      saveAndPublishSolo(
        createEnvelope({ seed: randomSeed(), gameId: randomGameId("solo") }),
        role,
      );
    },

    resumeSolo: () => {
      const saved = soloResume.read();
      if (!saved) {
        set({ error: "That solo dance can no longer be resumed.", savedSoloRole: null });
        return;
      }
      room.leave(false);
      publishSolo(saved.envelope, saved.role);
    },

    discardSolo: () => {
      soloResume.discard();
      set({ savedSoloRole: null });
    },

    advanceBot: (expected, skip = false) => {
      // A timeout scheduled before a reload, rematch or manual skip must be harmless.
      if (get().snapshot !== expected) return;
      do {
        const { mode, viewerRole, envelope } = get();
        if (mode !== "solo" || !envelope || desiredRole(envelope) === viewerRole) return;
        const action = chooseBotAction(envelopeSnapshot(envelope, desiredRole(envelope)));
        if (!action) return;
        const result = applyEnvelopeAction(envelope, action);
        if (!result.ok) {
          set({ error: result.error.message });
          return;
        }
        saveAndPublishSolo(result.envelope, viewerRole);
      } while (skip);
    },

    newHotseat: () => {
      room.leave(false);
      const seed = randomSeed();
      const envelope = createEnvelope({ seed, gameId: randomGameId() });
      hotseatResume.write(envelope);
      set({
        screen: "game",
        mode: "hotseat",
        envelope,
        viewerRole: "lead",
        snapshot: envelopeSnapshot(envelope, "lead"),
        passTo: "lead",
        error: null,
        hasHotseatResume: true,
      });
    },

    resumeHotseat: () => {
      const envelope = hotseatResume.read();
      if (!envelope) {
        set({ error: "That saved dance can no longer be resumed.", hasHotseatResume: false });
        return;
      }
      room.leave(false);
      const role = desiredRole(envelope);
      set({
        screen: "game",
        mode: "hotseat",
        envelope,
        viewerRole: role,
        snapshot: envelopeSnapshot(envelope, role),
        passTo: role,
        error: null,
      });
    },

    discardHotseat: () => {
      hotseatResume.discard();
      set({ hasHotseatResume: false, envelope: null });
    },

    acceptPass: () => {
      const envelope = get().envelope;
      const role = get().passTo;
      if (!envelope || !role) return;
      set({ viewerRole: role, snapshot: envelopeSnapshot(envelope, role), passTo: null });
    },

    dispatch: (action) => {
      if (get().mode === "online") {
        room.send(action);
        return;
      }
      const envelope = get().envelope;
      if (!envelope) return;
      if (get().mode === "solo" && action.role !== get().viewerRole) return;
      const beforeRole = desiredRole(envelope);
      const result = applyEnvelopeAction(envelope, action);
      if (!result.ok) {
        set({ error: result.error.message });
        return;
      }
      if (get().mode === "solo") {
        saveAndPublishSolo(result.envelope, get().viewerRole);
        return;
      }
      hotseatResume.write(result.envelope);
      const afterRole = desiredRole(result.envelope);
      const passTo =
        afterRole !== beforeRole &&
        result.envelope.state.status !== "completed" &&
        result.envelope.state.status !== "lost"
          ? afterRole
          : null;
      const viewer = passTo ? get().viewerRole : afterRole;
      const snapshot = envelopeSnapshot(result.envelope, viewer);
      set({ envelope: result.envelope, snapshot, passTo, error: null });
      completionBeacon(result.envelope);
    },

    createOnline: room.create,
    joinOnline: room.join,
    resumeOnline: room.resume,
    forgetOnline: room.forget,

    leaveGame: () => {
      // A finished room has nothing to return to, so its seat is not offered again.
      const status = get().snapshot?.status;
      const terminal = status === "completed" || status === "lost" || status === "unresumable";
      const finished = get().mode === "online" && terminal;
      if (get().mode === "solo" && terminal) get().discardSolo();
      room.leave(finished);
      set({
        screen: "home",
        mode: null,
        snapshot: null,
        envelope: null,
        passTo: null,
        error: null,
      });
    },

    clearError: () => set({ error: null }),
  };
}
