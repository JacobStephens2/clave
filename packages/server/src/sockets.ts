import type { Server } from "node:http";
import {
  ENGINE_VERSION,
  GameActionSchema,
  RoleSchema,
  type PlayerSnapshot,
  type Role,
} from "@clave/engine";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { z } from "zod";
import type { RoomManager, SeatCredentials } from "./rooms.js";

// Compact JSON for one action. PLAY_OPEN is the longest: two engine instance
// ids (`follow-` plus a safe integer) and a safe-integer sequence. `ws` closes
// a larger frame with 1009 before it emits `message`.
const largestInstanceId = `follow-${Number.MAX_SAFE_INTEGER}`;
export const ACTION_FRAME_MAX_BYTES = Buffer.byteLength(
  JSON.stringify({
    type: "action",
    sequence: Number.MAX_SAFE_INTEGER,
    action: {
      type: "PLAY_OPEN",
      role: "follow",
      positionInstanceId: largestInstanceId,
      moveInstanceId: largestInstanceId,
    },
  }),
);

const AUTH_TIMEOUT_MS = 3_000;
// Fifty rooms can have a hundred seated players. Leave room for overlapping reconnects.
const MAX_CONNECTIONS = 200;
const RELOAD_ROOM = "This game has updated. Reload the page, then reconnect to your room.";

const AuthenticateMessageSchema = z.object({
  type: z.literal("authenticate"),
  code: z.string().trim().min(1).toUpperCase(),
  role: RoleSchema,
  seatToken: z.string().min(1),
  engineVersion: z.number().int(),
});

const ActionMessageSchema = z.object({
  type: z.literal("action"),
  sequence: z.number().int().nonnegative(),
  action: GameActionSchema,
});

function parseFrame(raw: RawData): unknown {
  try {
    return JSON.parse(raw.toString());
  } catch {
    // JSON syntax errors can quote the original message, including a seat token.
    return undefined;
  }
}

export function attachGameSockets(server: Server, rooms: RoomManager): WebSocketServer {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: ACTION_FRAME_MAX_BYTES,
    verifyClient: (_info, done) => {
      // ws tracks every upgraded connection, including those awaiting authentication.
      done(sockets.clients.size < MAX_CONNECTIONS, 503);
    },
  });
  const authenticatedSeats = new Map<WebSocket, SeatCredentials>();

  function send(socket: WebSocket, payload: unknown): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
  }

  function broadcast(code: string): void {
    const snapshots = rooms.snapshotsForRoom(code);
    for (const [socket, client] of authenticatedSeats) {
      if (client.code === code)
        send(socket, { type: "snapshot", snapshot: snapshots[client.role] });
    }
  }

  /** Whether a seat's partner has yet to claim their seat, is connected now, or has dropped away. */
  function partnerPresence(code: string, role: Role): "absent" | "connected" | "away" {
    const partner: Role = role === "lead" ? "follow" : "lead";
    for (const client of authenticatedSeats.values())
      if (client.code === code && client.role === partner) return "connected";
    try {
      return rooms.availableRole(code) === partner ? "absent" : "away";
    } catch {
      return "absent";
    }
  }

  function broadcastPresence(code: string): void {
    for (const [socket, client] of authenticatedSeats) {
      if (client.code === code)
        send(socket, { type: "presence", partner: partnerPresence(code, client.role) });
    }
  }

  server.on("upgrade", (request, socket, head) => {
    if (request.url?.split("?", 1)[0] !== "/ws") {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (websocket) => {
      sockets.emit("connection", websocket, request);
    });
  });

  sockets.on("connection", (socket, request) => {
    let client: SeatCredentials | undefined;
    const authTimer = setTimeout(
      () => socket.close(4408, "Seat credentials timed out."),
      AUTH_TIMEOUT_MS,
    );
    function dropClient(): void {
      clearTimeout(authTimer);
      if (client && authenticatedSeats.delete(socket)) broadcastPresence(client.code);
    }
    // Every connection gets an `error` listener, seated or not: an
    // unhandled `error` throws, and with no uncaughtException handler one
    // bad socket would take down every room. Never throw from it either.
    // `ws` starts closing the socket before it emits `error` for bad
    // frames (1009 over maxPayload, 1007 on invalid UTF-8, and so on),
    // but that close can wait on the peer, so drop the client entry here
    // rather than in `close` and end the connection when `ws` has not
    // already started ending it. Length closes are the cap working as
    // intended; report the rest.
    socket.on("error", (error: Error) => {
      if (!(
        "code" in error &&
        (error.code === "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH" ||
          error.code === "WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH")
      ))
        console.error(
          client
            ? `[clave] seat socket error in room ${client.code}`
            : "[clave] seat socket error before authentication",
        );
      dropClient();
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
        socket.terminate();
    });
    socket.on("close", dropClient);

    // Old tabs can read a WebSocket close reason but cannot read an HTTP upgrade error.
    if (request.url?.includes("?")) {
      clearTimeout(authTimer);
      socket.close(4409, RELOAD_ROOM);
      return;
    }

    socket.on("message", (raw, isBinary) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (!client) {
        clearTimeout(authTimer);
        const credentials = AuthenticateMessageSchema.safeParse(
          isBinary ? undefined : parseFrame(raw),
        );
        if (!credentials.success) return socket.close(4401, "Seat credentials are required.");
        if (credentials.data.engineVersion !== ENGINE_VERSION)
          return socket.close(4409, RELOAD_ROOM);

        const { code, role, seatToken } = credentials.data;
        let snapshot: PlayerSnapshot;
        try {
          snapshot = rooms.snapshot(code, role, seatToken);
        } catch {
          return socket.close(4401, "This device could not reconnect to that seat.");
        }
        client = { code, role, seatToken };
        authenticatedSeats.set(socket, client);
        send(socket, { type: "snapshot", snapshot });
        broadcastPresence(code);
        return;
      }

      const message = ActionMessageSchema.safeParse(parseFrame(raw));
      if (!message.success) {
        send(socket, { type: "error", message: "Invalid room action." });
        return;
      }
      try {
        rooms.action(
          client.code,
          client.role,
          client.seatToken,
          message.data.sequence,
          message.data.action,
        );
        broadcast(client.code);
      } catch (error) {
        send(socket, {
          type: "error",
          message: error instanceof Error ? error.message : "Action rejected.",
        });
      }
    });
  });

  return sockets;
}
