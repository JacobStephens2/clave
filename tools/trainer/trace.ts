/**
 * Coco playing Coco on the real engine, written down for the trainer to check itself against:
 *
 *   npx tsx tools/trainer/trace.ts <songs> <level> <out.jsonl>
 *
 * Beside the trace it writes the content of every level, `lvl_001.json` and so on, which is what
 * the trainer reads. With 0 songs that is all it does. Build the packages first
 * (`npm run build:test-deps`). parity.rs reads each line, so the short names here are its too.
 */
import { cocoModelFor, contentForLevel, type Position } from "@clave/content";
import {
  applyAction,
  chooseBotAction,
  createGame,
  snapshotFor,
  type CardInstance,
  type GameAction,
  type GameState,
  type Role,
} from "@clave/engine";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { weighLessons, weighPlans } from "../../packages/engine/src/judgement.js";

const [songs = "20", level = "lvl_002", out = "tmp/trainer/trace.jsonl"] = process.argv.slice(2);
const { content, contentHash } = contentForLevel(level);
const model = cocoModelFor(level);

const ROLES: Role[] = ["lead", "follow"];
const POSITIONS: Position[] = ["Open", "Closed", "Half-Open", "Half-Closed"];
const TIERS = ["beginner", "intermediate", "advanced"];
const PROGRESS = ["playing", "completed", "lost"];
const calls = content.rules.call?.options.map((call) => call.id as string) ?? [];

/** Cards, positions and calls are written as their place in the content; -1 is none. */
const cardIndex = new Map(content.cards.map((card, index) => [card.id as string, index]));
const at = (cardId: string | null | undefined) => (cardId ? cardIndex.get(cardId)! : -1);
const ids = (cards: readonly string[]) => cards.map(at);
const pile = (cards: readonly CardInstance[]) => cards.map((card) => at(card.cardId));
const both = <T>(of: (role: Role) => T) => ROLES.map(of);
const mask = (bits: number[]) => bits.reduce((all, bit) => all | (1 << bit), 0);
const roles = (did: Record<Role, boolean>) => mask([0, 1].filter((role) => did[ROLES[role]!]));

/** The whole state of a song, hidden cards included. */
function write(state: GameState) {
  const { table, phrase, shared, market, call } = state;
  const owner = (card: CardInstance | null | undefined) => (card?.owner === "follow" ? 1 : 0);
  const moves = (role: Role, phraseOnly: boolean) =>
    mask(
      state.moveHistory
        .filter((move) => move.role === role && (!phraseOnly || move.phrase === phrase.number))
        .map((move) => at(move.cardId)),
    );
  const standing = call?.forSongIndex === state.songIndex ? call : null;
  return {
    i: state.songIndex,
    over: PROGRESS.indexOf(state.status),
    hand: both((role) => pile(state.players[role].hand)),
    draw: both((role) => pile(state.players[role].drawPile)),
    disc: both((role) => pile(state.players[role].discardPile)),
    money: both((role) => state.players[role].money),
    // The cards on the table, and whose they are.
    tp: at(table.position?.cardId),
    tpo: owner(table.position),
    tm: at(table.move?.card.cardId),
    tmo: owner(table.move?.card),
    tf: at(table.flourish?.cardId),
    tfo: owner(table.flourish),
    conn: shared.connection,
    style: shared.style,
    af: shared.afinque,
    // The phrase so far.
    stum: phrase.stumbled,
    drop: phrase.droppedCall,
    pm: mask(phrase.positionsDancedFrom.map((position) => POSITIONS.indexOf(position))),
    fl: roles(phrase.flourishedBy),
    learned: roles(phrase.learnedBy),
    pose: phrase.poseOnFinalCount,
    taken: phrase.privateLessonTakenThisRound,
    // The Moves each role has danced this phrase and this song.
    hp: both((role) => moves(role, true)),
    hg: both((role) => moves(role, false)),
    prev: POSITIONS.indexOf(state.moveHistory.at(-1)?.fromPosition as Position),
    call: standing ? calls.indexOf(standing.callId) : -1,
    pocket: call?.inPocket ?? false,
    idisp: ids(market.intermediateDisplay),
    ideck: ids(market.intermediateDeck),
    adisp: ids(market.advancedDisplay),
    adeck: ids(market.advancedDeck),
    sure: both((role) => at(state.justLearned[role])),
  };
}

/** Let Coco take one action. */
function step(state: GameState): { action: GameAction; next: GameState } {
  const role = state.status === "setup" ? state.setupRole : state.activeRole;
  const action = chooseBotAction(snapshotFor(state, role, content), "expert");
  if (!action) throw new Error(`Coco has nothing to do on 8-count ${state.songIndex + 1}.`);
  const result = applyAction(state, action, content);
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return { action, next: result.state };
}

/** Note what a dance action adds to the plan for the 8-count. */
function addToPlan(plan: Record<string, number>, action: GameAction, hand: CardInstance[]) {
  const card = (instanceId: string | null) =>
    at(hand.find((held) => held.instanceId === instanceId)?.cardId);
  switch (action.type) {
    case "STUMBLE":
      return Object.assign(plan, { st: 1, rec: card(action.recoveryInstanceId) });
    case "COVER_CALL":
      return Object.assign(plan, { cover: card(action.recoveryInstanceId) });
    case "ADJUST":
      return Object.assign(plan, { hold: card(action.positionInstanceId) });
    case "PLAY_OPEN":
      return Object.assign(plan, {
        open: card(action.positionInstanceId),
        move: card(action.moveInstanceId),
      });
    case "PLAY_MOVE":
      return Object.assign(plan, { move: card(action.moveInstanceId) });
    case "TRANSITION":
      return Object.assign(plan, { tr: card(action.positionInstanceId) });
    case "PLAY_FLOURISH":
      return Object.assign(plan, { fl: card(action.flourishInstanceId) });
    case "END_DANCE":
      return Object.assign(plan, { call: action.callId ? calls.indexOf(action.callId) : -1 });
  }
}

const best = (weighed: { value: number }[]) => Math.max(...weighed.map(({ value }) => value));

/** One 8-count: the state before it, the dance, the state after, the lesson, the state after. */
function turn(start: GameState): { line: object; state: GameState } {
  let state = start;
  const role = state.activeRole;
  const during = (phase: GameState["phase"]) =>
    state.status === "playing" && state.phase === phase && state.activeRole === role;

  const v = best(weighPlans(snapshotFor(state, role, content), model).plans);
  const plan = {
    st: 0,
    rec: -1,
    cover: -1,
    hold: -1,
    open: -1,
    move: -1,
    tr: -1,
    fl: -1,
    call: -1,
  };
  while (during("dance")) {
    const { action, next } = step(state);
    addToPlan(plan, action, state.players[role].hand);
    state = next;
  }
  const danced = { pre: write(start), p: plan, v, mid: write(state) };
  if (state.status !== "playing") return { line: danced, state };

  const isLast = state.songIndex === content.song.cards.length - 1;
  const lv = isLast ? null : best(weighLessons(snapshotFor(state, role, content), model).lessons);
  const lesson = { b: -1, src: 0, l: -1 };
  while (during("lesson")) {
    const { action, next } = step(state);
    if (action.type === "BUY_LESSON")
      Object.assign(lesson, { b: at(action.cardId), src: TIERS.indexOf(action.source) });
    if (action.type === "LEARN_FROM_PARTNER") lesson.l = at(action.cardId);
    state = next;
  }
  return { line: { ...danced, l: lesson, lv, post: write(state), fin: state.finalScore }, state };
}

mkdirSync(dirname(out), { recursive: true });
for (const { id } of content.levels ?? [])
  writeFileSync(join(dirname(out), `${id}.json`), contentForLevel(id).contentBytes);

const lines: string[] = [];
const scores: number[] = [];
for (let song = 0; song < Number(songs); song++) {
  const seed = song.toString(16).padStart(64, "0");
  let state = createGame({ seed, content, contentHash, gameId: `song-${song}` });
  while (state.status === "setup") state = step(state).next;
  while (state.status === "playing") {
    const danced = turn(state);
    lines.push(JSON.stringify(danced.line));
    state = danced.state;
  }
  scores.push(state.status === "completed" ? (state.finalScore ?? 0) : 0);
}
if (scores.length) {
  writeFileSync(out, `${lines.join("\n")}\n`);
  const mean = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  console.log(`${scores.length} songs at ${level}: mean score ${mean.toFixed(1)}`);
}
