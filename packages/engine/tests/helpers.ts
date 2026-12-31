import { content, contentForLevel, type ContentSet } from "@clave/content";
import {
  applyAction,
  createGame,
  type GameAction,
  type GameState,
  type Role,
} from "../src/index.js";

/** A fixed shuffle-stream seed for a label: the label, zero-padded to 32 bytes of hex. */
export function testSeed(label: number): string {
  return label.toString(16).padStart(64, "0");
}

const defaultSeed = testSeed(42);

export function applyOk(
  state: GameState,
  action: GameAction,
  contentSet: ContentSet = content,
): GameState {
  const result = applyAction(state, action, contentSet);
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.state;
}

export function readyGame(seed = defaultSeed, contentSet: ContentSet = content): GameState {
  let state = createGame({ seed, content: contentSet });
  state = applyOk(state, { type: "CONFIRM_HAND", role: "lead" }, contentSet);
  state = applyOk(state, { type: "CONFIRM_HAND", role: "follow" }, contentSet);
  return state;
}

export function finishTurn(
  state: GameState,
  danceAction: GameAction = { type: "END_DANCE", role: state.activeRole, callId: null },
): GameState {
  const role = state.activeRole;
  state = applyOk(state, danceAction);
  if (state.status !== "playing") return state;
  return applyOk(state, { type: "END_LESSON", role });
}

/** The level a song danced entirely on the basic survives: there, an 8-count with no Move is free. */
export const classNight = contentForLevel("lvl_001").content;

/** A whole Class Night song, danced on the basic. */
export function playBasicGame(seed = defaultSeed): { state: GameState; actions: GameAction[] } {
  const actions: GameAction[] = [
    { type: "CONFIRM_HAND", role: "lead" },
    { type: "CONFIRM_HAND", role: "follow" },
  ];
  let state = createGame({ seed, content: classNight });
  for (const action of actions) state = applyOk(state, action, classNight);
  while (state.status === "playing") {
    const role: Role = state.activeRole;
    const turn: GameAction[] = [
      { type: "END_DANCE", role, callId: null },
      { type: "END_LESSON", role },
    ];
    for (const action of turn) {
      state = applyOk(state, action, classNight);
      actions.push(action);
      if (state.status !== "playing") break;
    }
  }
  return { state, actions };
}

export function setHand(state: GameState, role: Role, cardIds: string[]): void {
  state.players[role].hand = cardIds.map((cardId, index) => ({
    instanceId: `test-${role}-${index}-${cardId}`,
    cardId,
    owner: role,
  }));
}
