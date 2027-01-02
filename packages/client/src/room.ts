import { ENGINE_VERSION, type GameAction, type PlayerSnapshot, type Role } from "@clave/engine";

const ONLINE_KEY = "clave.onlineSeat.v1";

export interface OnlineSeat {
  code: string;
  role: Role;
  seatToken: string;
}

/** The online partner: seat still unclaimed, connected now, or dropped away. */
export type PartnerPresence = "absent" | "connected" | "away";

export interface RoomView {
  onlineSeat: Pick<OnlineSeat, "code" | "role"> | null;
  connection: "offline" | "connecting" | "connected" | "reconnecting";
  partnerPresence: PartnerPresence | null;
  snapshot: PlayerSnapshot | null;
  error: string | null;
  hasOnlineResume: boolean;
}

type RoomSocket = Pick<WebSocket, "addEventListener" | "send" | "close" | "readyState">;

export interface RoomTransport {
  /** Joins the room with this code, or creates one at this level when there is no code. */
  request(role: Role, code?: string, level?: string): Promise<Partial<OnlineSeat>>;
  connect(): RoomSocket;
}

export const browserRooms: RoomTransport = {
  async request(role, code, level) {
    const path =
      code === undefined
        ? "/api/rooms"
        : `/api/rooms/${encodeURIComponent(code.replace(/\s+/g, ""))}/join`;
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role, level }),
    });
    const body = (await response.json()) as Partial<OnlineSeat> & { error?: string };
    if (!response.ok) throw new Error(body.error ?? requestFailure(code));
    return body;
  },
  connect() {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    return new WebSocket(`${protocol}//${location.host}/ws`);
  },
};

function requestFailure(code?: string) {
  return code === undefined ? "Could not create a room." : "Could not join that room.";
}

function seatFrom(value: Partial<OnlineSeat> | null): OnlineSeat | null {
  if (
    !value ||
    typeof value.code !== "string" ||
    !value.code.trim() ||
    (value.role !== "lead" && value.role !== "follow") ||
    typeof value.seatToken !== "string" ||
    !value.seatToken
  ) {
    return null;
  }
  return { code: value.code, role: value.role, seatToken: value.seatToken };
}

function readOnlineSeat(): OnlineSeat | null {
  try {
    return seatFrom(
      JSON.parse(localStorage.getItem(ONLINE_KEY) ?? "null") as Partial<OnlineSeat> | null,
    );
  } catch {
    // A damaged local hint is simply ignored; the server remains authoritative.
    return null;
  }
}

interface ActiveSeat {
  seat: OnlineSeat;
  socket: RoomSocket | null;
  sequence: number | null;
  retry: number | null;
  delay: number;
}

export function createRoom(transport: RoomTransport, publish: (update: Partial<RoomView>) => void) {
  // A pending replacement can fail while the current seat is still in play.
  let pending: symbol | null = null;
  let active: ActiveSeat | null = null;

  function detach() {
    pending = null;
    const previous = active;
    active = null;
    if (!previous) return;
    previous.socket?.close();
    if (previous.retry !== null) window.clearTimeout(previous.retry);
  }

  function connect(current: ActiveSeat, socket: RoomSocket) {
    current.socket = socket;
    const ownsSocket = () => active === current && current.socket === socket;
    socket.addEventListener("open", () => {
      if (!ownsSocket()) return;
      socket.send(
        JSON.stringify({
          type: "authenticate",
          ...current.seat,
          engineVersion: ENGINE_VERSION,
        }),
      );
    });
    socket.addEventListener("message", (event) => {
      if (!ownsSocket()) return;
      try {
        const message = JSON.parse(String(event.data)) as
          | { type: "snapshot"; snapshot: PlayerSnapshot }
          | { type: "presence"; partner: PartnerPresence }
          | { type: "error"; message: string };
        if (message.type === "snapshot") {
          const first = current.sequence === null;
          current.sequence = message.snapshot.sequence;
          current.delay = 1000;
          publish({
            snapshot: message.snapshot,
            connection: "connected",
            ...(first ? { error: null } : {}),
          });
        } else if (message.type === "presence") {
          publish({ partnerPresence: message.partner });
        } else {
          publish({ error: message.message });
        }
      } catch {
        publish({ error: "The room sent an unreadable update." });
      }
    });
    socket.addEventListener("close", (event) => {
      if (!ownsSocket()) return;
      current.socket = null;
      current.sequence = null;
      if (event.code === 4401 || event.code === 4409) {
        publish({
          partnerPresence: null,
          connection: "offline",
          error: event.reason || "This seat can no longer reconnect.",
        });
        return;
      }
      const delay = current.delay;
      current.delay = Math.min(10_000, delay * 2);
      current.retry = window.setTimeout(() => {
        if (active !== current) return;
        current.retry = null;
        try {
          connect(current, transport.connect());
        } catch (error) {
          publish({
            connection: "offline",
            error: error instanceof Error ? error.message : "Could not reconnect.",
          });
        }
      }, delay);
      publish({ partnerPresence: null, connection: "reconnecting" });
    });
  }

  function enter(seat: OnlineSeat, socket: RoomSocket) {
    detach();
    const current: ActiveSeat = { seat, socket: null, sequence: null, retry: null, delay: 1000 };
    active = current;
    connect(current, socket);
    publish({
      onlineSeat: { code: seat.code, role: seat.role },
      hasOnlineResume: true,
      connection: "connecting",
      snapshot: null,
      partnerPresence: null,
      error: null,
    });
  }

  async function request(role: Role, code?: string, level?: string) {
    const choice = Symbol();
    pending = choice;
    publish({ error: null });
    try {
      const response = await transport.request(role, code, level);
      if (pending !== choice) return;
      const seat = seatFrom(response);
      if (!seat) throw new Error(requestFailure(code));
      // Keep the current Room until the replacement can both connect and be saved.
      const socket = transport.connect();
      try {
        localStorage.setItem(ONLINE_KEY, JSON.stringify(seat));
      } catch (error) {
        socket.close();
        throw error;
      }
      enter(seat, socket);
    } catch (error) {
      if (pending !== choice) return;
      publish({ error: error instanceof Error ? error.message : requestFailure(code) });
    }
  }

  function leave(finished: boolean) {
    detach();
    if (finished) localStorage.removeItem(ONLINE_KEY);
    publish({
      onlineSeat: null,
      connection: "offline",
      partnerPresence: null,
      hasOnlineResume: Boolean(readOnlineSeat()),
    });
  }

  return {
    create: (role: Role, level?: string) => request(role, undefined, level),
    join: (code: string, role: Role) => request(role, code),
    hasSavedSeat: () => Boolean(readOnlineSeat()),
    resume() {
      pending = null;
      const seat = readOnlineSeat();
      if (!seat) {
        publish({ error: "No saved room seat was found.", hasOnlineResume: false });
        return;
      }
      try {
        enter(seat, transport.connect());
      } catch (error) {
        publish({ error: error instanceof Error ? error.message : "Could not reconnect." });
      }
    },
    send(action: GameAction) {
      if (!active || active.sequence === null || active.socket?.readyState !== WebSocket.OPEN) {
        publish({ error: "Reconnect before taking an action." });
        return;
      }
      active.socket.send(JSON.stringify({ type: "action", sequence: active.sequence, action }));
    },
    leave,
    forget: () => leave(true),
  };
}
