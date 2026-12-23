import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENGINE_VERSION, GameActionSchema, type GameAction } from "@clave/engine";
import { WebSocket, type RawData } from "ws";
import { RoomDatabase } from "../src/database.js";
import { RoomManager, type SeatCredentials } from "../src/rooms.js";
import { ACTION_FRAME_MAX_BYTES, attachGameSockets } from "../src/sockets.js";

describe("seat socket action frames", () => {
  let database: RoomDatabase | undefined;
  let httpServer: Server | undefined;
  const openSockets: WebSocket[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const socket of openSockets) socket.terminate();
    openSockets.length = 0;
    if (httpServer) {
      const closing = httpServer;
      httpServer = undefined;
      await new Promise<void>((resolve, reject) => {
        closing.close((error) => (error ? reject(error) : resolve()));
      });
    }
    database?.close();
    database = undefined;
  });

  async function startRoom() {
    database = new RoomDatabase(":memory:");
    const rooms = new RoomManager(database);
    const lead = rooms.create("lead", true);
    const follow = rooms.join(lead.code, "follow");
    httpServer = createServer();
    const wss = attachGameSockets(httpServer, rooms);
    const serverSockets: WebSocket[] = [];
    wss.on("connection", (serverSocket) => serverSockets.push(serverSocket));
    await new Promise<void>((resolve) => {
      httpServer!.listen(0, "127.0.0.1", () => resolve());
    });
    const address = httpServer.address();
    if (address === null || typeof address === "string") throw new Error("expected a TCP port");
    return { rooms, lead, follow, url: `ws://127.0.0.1:${address.port}/ws`, serverSockets };
  }

  function openSocket(url: string) {
    const socket = new WebSocket(url);
    openSockets.push(socket);
    return { socket, incoming: messageQueue(socket) };
  }

  function authMessage(seat: SeatCredentials) {
    return JSON.stringify({ type: "authenticate", ...seat, engineVersion: ENGINE_VERSION });
  }

  async function seatedLead(codeSuffix = "") {
    const { rooms, lead, follow, url, serverSockets } = await startRoom();
    const { socket, incoming } = openSocket(url);
    await awaitOpen(socket);
    socket.send(authMessage({ ...lead, code: lead.code + codeSuffix }));
    return {
      rooms,
      socket,
      incoming,
      code: lead.code,
      seatToken: lead.seatToken,
      lead,
      follow,
      url,
      serverSockets,
    };
  }

  function awaitOpen(socket: WebSocket): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve());
      socket.once("error", (error) => reject(error));
    });
  }

  function awaitClose(socket: WebSocket): Promise<{ code: number; reason: string }> {
    return new Promise((resolve) => {
      socket.once("close", (code, reason) => resolve({ code, reason: String(reason) }));
    });
  }

  function messageQueue(socket: WebSocket): {
    nextMessage: () => Promise<unknown>;
    pending: () => unknown[];
  } {
    const queue: unknown[] = [];
    const waiters: Array<(message: unknown) => void> = [];
    socket.on("message", (data) => {
      const parsed: unknown = JSON.parse(text(data));
      const waiter = waiters.shift();
      if (waiter) waiter(parsed);
      else queue.push(parsed);
    });
    return {
      nextMessage() {
        const queued = queue.shift();
        if (queued !== undefined) return Promise.resolve(queued);
        return new Promise((resolve) => waiters.push(resolve));
      },
      pending: () => queue,
    };
  }

  function text(data: RawData): string {
    if (typeof data === "string") return data;
    if (Buffer.isBuffer(data)) return data.toString();
    if (Array.isArray(data)) return Buffer.concat(data).toString();
    return Buffer.from(data).toString();
  }

  const legalAction = JSON.stringify({
    type: "action",
    sequence: 0,
    action: { type: "CONFIRM_HAND", role: "lead" },
  });

  it("tells an old client to reload without sending its snapshot", async () => {
    const { lead, url } = await startRoom();
    const query = new URLSearchParams({
      code: lead.code,
      role: lead.role,
      token: lead.seatToken,
      engineVersion: String(ENGINE_VERSION),
    });
    const { socket, incoming } = openSocket(`${url}?${query}`);
    const firstEvent = await Promise.race([
      incoming.nextMessage().then((message) => ({ type: (message as { type: string }).type })),
      awaitClose(socket).then((closed) => ({ type: "close", ...closed })),
    ]);
    expect(firstEvent).toEqual({
      type: "close",
      code: 4409,
      reason: expect.stringMatching(/reload/i),
    });
    expect(incoming.pending()).toEqual([]);

    const reloaded = openSocket(url);
    await awaitOpen(reloaded.socket);
    reloaded.socket.send(authMessage(lead));
    expect(await reloaded.incoming.nextMessage()).toMatchObject({
      type: "snapshot",
      snapshot: { viewerRole: "lead", sequence: 0 },
    });
  });

  it.each([
    [
      "a wrong token",
      (lead: SeatCredentials) => authMessage({ ...lead, seatToken: "wrong-token" }),
      4401,
    ],
    ["malformed JSON", (lead: SeatCredentials) => lead.seatToken + "{", 4401],
    ["an action", () => legalAction, 4401],
    [
      "an oversized message",
      (lead: SeatCredentials) => authMessage(lead).padEnd(ACTION_FRAME_MAX_BYTES + 1),
      1009,
    ],
  ] as const)("rejects %s as the first message", async (_name, firstMessage, closeCode) => {
    const { rooms, lead, url } = await startRoom();
    const { socket, incoming } = openSocket(url);
    const closed = awaitClose(socket);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await awaitOpen(socket);
    socket.send(firstMessage(lead));
    socket.send(authMessage(lead));
    const result = await closed;
    expect(result.code).toBe(closeCode);
    expect(result.reason).not.toContain(lead.seatToken);
    expect(log).not.toHaveBeenCalled();
    expect(incoming.pending()).toEqual([]);
    expect(rooms.snapshot(lead.code, "lead", lead.seatToken).sequence).toBe(0);
  });

  it("closes a connection that never sends credentials", async () => {
    const { url } = await startRoom();
    const { socket, incoming } = openSocket(url);
    const closed = awaitClose(socket);
    await awaitOpen(socket);
    expect(await closed).toEqual({ code: 4401, reason: expect.stringMatching(/timed out/i) });
    expect(incoming.pending()).toEqual([]);
  });

  it("counts sockets waiting for credentials toward the connection limit", async () => {
    const { url, lead } = await startRoom();
    const pending = Array.from({ length: 200 }, () => openSocket(url).socket);
    await Promise.all(pending.map(awaitOpen));
    await expect(awaitOpen(openSocket(url).socket)).rejects.toThrow(
      "Unexpected server response: 503",
    );

    const first = pending[0]!;
    const closed = awaitClose(first);
    first.close();
    await closed;
    const admitted = openSocket(url);
    await awaitOpen(admitted.socket);
    admitted.socket.send(authMessage(lead));
    expect(await admitted.incoming.nextMessage()).toMatchObject({ type: "snapshot" });
  });

  it("applies a legal action from the seated player", async () => {
    const { rooms, socket, incoming, code, seatToken } = await seatedLead();
    expect(await incoming.nextMessage()).toMatchObject({
      type: "snapshot",
      snapshot: { sequence: 0 },
    });
    expect(await incoming.nextMessage()).toMatchObject({ type: "presence", partner: "away" });

    socket.send(legalAction);
    expect(await incoming.nextMessage()).toMatchObject({
      type: "snapshot",
      snapshot: { sequence: 1, setupRole: "follow" },
    });
    expect(rooms.snapshot(code, "lead", seatToken).sequence).toBe(1);
  });

  it("closes a larger frame before that action can apply", async () => {
    const { rooms, socket, incoming, code, seatToken } = await seatedLead();
    await incoming.nextMessage();
    await incoming.nextMessage();

    const overflow = ACTION_FRAME_MAX_BYTES + 1 - Buffer.byteLength(legalAction);
    expect(overflow).toBeGreaterThan(0);
    const oversized = legalAction + " ".repeat(overflow);
    expect(Buffer.byteLength(oversized)).toBe(ACTION_FRAME_MAX_BYTES + 1);

    const closed = new Promise<number>((resolve, reject) => {
      socket.once("close", (code) => resolve(code));
      socket.once("error", (error) => reject(error));
    });
    socket.send(oversized);

    expect(await closed).toBe(1009);
    expect(incoming.pending()).toEqual([]);
    expect(rooms.snapshot(code, "lead", seatToken).sequence).toBe(0);
  });

  it("closes only the offending socket on a non-length frame error", async () => {
    const { socket, incoming } = await seatedLead();
    await incoming.nextMessage();
    await incoming.nextMessage();

    const closed = new Promise<number>((resolve) => {
      socket.once("close", (code) => resolve(code));
    });
    const sender = (
      socket as unknown as {
        _sender: {
          send(
            data: Buffer,
            opts: { binary: boolean; compress: boolean; fin: boolean; mask: boolean },
            cb: () => void,
          ): void;
        };
      }
    )._sender;
    sender.send(
      Buffer.from([0xc3, 0x28]),
      { binary: false, compress: false, fin: true, mask: true },
      () => {},
    );

    expect(await closed).toBe(1007);
  });

  it("applies a legal action padded to exactly the cap", async () => {
    const { rooms, socket, incoming, code, seatToken } = await seatedLead();
    await incoming.nextMessage();
    await incoming.nextMessage();
    const atCap = legalAction + " ".repeat(ACTION_FRAME_MAX_BYTES - Buffer.byteLength(legalAction));
    expect(Buffer.byteLength(atCap)).toBe(ACTION_FRAME_MAX_BYTES);
    socket.send(atCap);
    expect(await incoming.nextMessage()).toMatchObject({
      type: "snapshot",
      snapshot: { sequence: 1 },
    });
    expect(rooms.snapshot(code, "lead", seatToken).sequence).toBe(1);
  });

  it("fits every action variant at its largest legal size within the cap", () => {
    // Exhaustive against GameActionSchema below: adding an action variant
    // without a maximal entry here fails this test, so the cap cannot
    // silently fall behind the longest legal action. Largest instance id
    // the engine can mint is `follow-` plus a safe integer; card ids are
    // 7 chars (`pos_999`), call ids are 8 chars (`call_999`).
    const largestInstanceId = `follow-${Number.MAX_SAFE_INTEGER}`;
    const largestByType = {
      MULLIGAN: { type: "MULLIGAN", role: "follow" },
      CONFIRM_HAND: { type: "CONFIRM_HAND", role: "follow" },
      PLAY_OPEN: {
        type: "PLAY_OPEN",
        role: "follow",
        positionInstanceId: largestInstanceId,
        moveInstanceId: largestInstanceId,
      },
      PLAY_MOVE: { type: "PLAY_MOVE", role: "follow", moveInstanceId: largestInstanceId },
      TRANSITION: { type: "TRANSITION", role: "follow", positionInstanceId: largestInstanceId },
      PLAY_FLOURISH: {
        type: "PLAY_FLOURISH",
        role: "follow",
        flourishInstanceId: largestInstanceId,
      },
      ADJUST: { type: "ADJUST", role: "follow", positionInstanceId: largestInstanceId },
      END_DANCE: { type: "END_DANCE", role: "follow", callId: "call_999" },
      COVER_CALL: {
        type: "COVER_CALL",
        role: "follow",
        recoveryInstanceId: largestInstanceId,
      },
      STUMBLE: { type: "STUMBLE", role: "follow", recoveryInstanceId: largestInstanceId },
      BUY_LESSON: {
        type: "BUY_LESSON",
        role: "follow",
        source: "intermediate",
        cardId: "pos_999",
      },
      LEARN_FROM_PARTNER: { type: "LEARN_FROM_PARTNER", role: "follow", cardId: "pos_999" },
      END_LESSON: { type: "END_LESSON", role: "follow" },
      SIGNAL_CARD: { type: "SIGNAL_CARD", role: "follow", instanceId: largestInstanceId },
      CLEAR_SIGNAL: { type: "CLEAR_SIGNAL", role: "follow" },
      UNDO_TURN: { type: "UNDO_TURN", role: "follow" },
    } satisfies Record<GameAction["type"], GameAction>;

    const schemaTypes = GameActionSchema.options.map((option) => option.shape.type.value);
    expect(Object.keys(largestByType).sort()).toEqual([...schemaTypes].sort());

    for (const action of Object.values(largestByType)) {
      expect(GameActionSchema.parse(action), action.type).toEqual(action);
      const frame = JSON.stringify({
        type: "action",
        sequence: Number.MAX_SAFE_INTEGER,
        action,
      });
      expect(Buffer.byteLength(frame), action.type).toBeLessThanOrEqual(ACTION_FRAME_MAX_BYTES);
    }
  });

  it("closes a frame declaring a length over 2^53 - 1 and keeps serving", async () => {
    const { rooms, socket, incoming, code, seatToken, url, lead } = await seatedLead();
    await incoming.nextMessage();
    await incoming.nextMessage();

    const closed = new Promise<number>((resolve) => {
      socket.once("close", (closeCode) => resolve(closeCode));
    });
    // Masked text frame header declaring a 2^64 - 1 payload length. `ws`
    // rejects this with WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH, a sibling
    // length error to the maxPayload one; it must not take down the server.
    const raw = Buffer.concat([
      Buffer.from([0x81, 0xff]),
      Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
      Buffer.from([0x00, 0x00, 0x00, 0x00]),
    ]);
    (socket as unknown as { _socket: { write: (b: Buffer) => void } })._socket.write(raw);

    expect(await closed).toBe(1009);
    expect(rooms.snapshot(code, "lead", seatToken).sequence).toBe(0);

    const second = openSocket(url);
    await awaitOpen(second.socket);
    second.socket.send(authMessage(lead));
    expect(await second.incoming.nextMessage()).toMatchObject({
      type: "snapshot",
      snapshot: { sequence: 0 },
    });
  });

  it("keeps a whitespace-padded room code out of the socket error log line", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    // authenticate() trims the code, so a seat holder can connect with a
    // newline padded onto their real code. The stored code must be the
    // trimmed canonical code, or that newline splits the error log line.
    const { socket, incoming, code } = await seatedLead("\n");
    await incoming.nextMessage();
    await incoming.nextMessage();

    const closed = new Promise<number>((resolve) => {
      socket.once("close", (closeCode) => resolve(closeCode));
    });
    const sender = (
      socket as unknown as {
        _sender: {
          send(
            data: Buffer,
            opts: { binary: boolean; compress: boolean; fin: boolean; mask: boolean },
            cb: () => void,
          ): void;
        };
      }
    )._sender;
    sender.send(
      Buffer.from([0xc3, 0x28]),
      { binary: false, compress: false, fin: true, mask: true },
      () => {},
    );

    expect(await closed).toBe(1007);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(`[clave] seat socket error in room ${code}`);
  });

  it("ends only the errored connection and removes its client entry", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { socket, incoming, code, seatToken, url, follow, serverSockets } = await seatedLead();
    await incoming.nextMessage();
    await incoming.nextMessage();

    const { socket: followSocket, incoming: followIncoming } = openSocket(url);
    await awaitOpen(followSocket);
    followSocket.send(authMessage(follow));
    await followIncoming.nextMessage();
    expect(await followIncoming.nextMessage()).toMatchObject({
      type: "presence",
      partner: "connected",
    });
    await incoming.nextMessage();

    socket.send(legalAction);
    expect(await incoming.nextMessage()).toMatchObject({
      type: "snapshot",
      snapshot: { sequence: 1 },
    });
    expect(await followIncoming.nextMessage()).toMatchObject({
      type: "snapshot",
      snapshot: { sequence: 1 },
    });

    // A per-connection error that `ws` has not already started closing:
    // the handler itself must end this connection and drop its client
    // entry, without disturbing the partner's connection or the server.
    const closed = new Promise<number>((resolve) => {
      socket.once("close", (closeCode) => resolve(closeCode));
    });
    serverSockets[0]!.emit("error", new Error(`socket error with sensitive data: ${seatToken}`));

    expect(await closed).toBe(1006);
    expect(errorSpy).toHaveBeenCalledWith(`[clave] seat socket error in room ${code}`);
    expect(await followIncoming.nextMessage()).toMatchObject({
      type: "presence",
      partner: "away",
    });

    followSocket.send(
      JSON.stringify({
        type: "action",
        sequence: 1,
        action: { type: "CONFIRM_HAND", role: "follow" },
      }),
    );
    expect(await followIncoming.nextMessage()).toMatchObject({
      type: "snapshot",
      snapshot: { sequence: 2 },
    });
  });
});
