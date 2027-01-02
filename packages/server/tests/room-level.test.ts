import { contentForLevel, content } from "@clave/content";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { RoomDatabase } from "../src/database.js";
import { RoomCreateLimiter } from "../src/room-create-limit.js";
import { RoomManager, type SeatCredentials } from "../src/rooms.js";

describe("the level a room is created at", () => {
  let database: RoomDatabase;
  let rooms: RoomManager;

  beforeEach(() => {
    database = new RoomDatabase(":memory:");
    rooms = new RoomManager(database);
  });
  afterEach(() => database.close());

  const create = async (body: unknown): Promise<Response> =>
    createApp({ rooms, database, limiter: new RoomCreateLimiter() }).request(
      "http://127.0.0.1/api/rooms",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
      { incoming: { socket: { remoteAddress: "203.0.113.9" } } },
    );

  async function createdRules(body: unknown) {
    const response = await create(body);
    expect(response.status).toBe(201);
    const seat = (await response.json()) as SeatCredentials;
    return rooms.snapshot(seat.code, "lead", seat.seatToken);
  }

  it.each(content.levels!.map((level) => [level.name, level.id]))(
    "creates a room at %s",
    async (_name, id) => {
      const view = await createdRules({ role: "lead", test: true, level: id });
      expect(view.rules.level?.id).toBe(id);
      expect(view.contentHash).toBe(contentForLevel(id).contentHash);
    },
  );

  it("creates a room at the default level for a client that names none", async () => {
    const view = await createdRules({ role: "lead", test: true });
    expect(view.rules.level?.id).toBe(content.defaultLevel);
  });

  it.each(["lvl_999", "", 2, null, { initialConnection: 10 }])(
    "refuses %j as a level and creates nothing",
    async (level) => {
      const response = await create({ role: "lead", test: true, level });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Choose one of the levels on offer." });
      expect(database.countActiveRooms()).toBe(0);
    },
  );

  it("still asks for a role first", async () => {
    const response = await create({ level: "lvl_999" });
    expect(await response.json()).toEqual({ error: "Choose Lead or Follow." });
  });

  it("takes nothing else about the rules from a client", async () => {
    const view = await createdRules({
      role: "lead",
      test: true,
      level: "lvl_003",
      rules: { initialConnection: 10 },
      content: { version: 1 },
    });
    expect(view.contentHash).toBe(contentForLevel("lvl_003").contentHash);
  });
});
