// Matched deals for the teaching notes. Both partners follow the same policy,
// using only the active player's snapshot, with no mulligans or signals.
import assert from "node:assert/strict";
import {
  applyEnvelopeAction,
  createEnvelope,
  envelopeSnapshot,
  type GameAction,
} from "@clave/engine";

const policies = ["basic", "play", "learn", "call", "hint", "cautious"] as const;
const deals = 200;

function run(label: number, policy: (typeof policies)[number]) {
  const seed = label.toString(16).padStart(64, "0");
  let game = createEnvelope({ seed, gameId: "playtest" });
  const view = () => envelopeSnapshot(game, game.state.activeRole);
  const play = (a: GameAction) => {
    const result = applyEnvelopeAction(game, a);
    if (!result.ok) throw new Error(result.error.message);
    game = result.envelope;
  };
  for (const role of ["lead", "follow"] as const) play({ type: "CONFIRM_HAND", role });
  while (game.state.status === "playing") {
    const start = view();
    const hint = policy === "hint" || policy === "cautious" ? start.answerHint : undefined;
    if (hint?.length) {
      for (const id of hint) {
        const action = view().legalActions.find(
          (a) =>
            (a.type === "PLAY_MOVE" && a.moveInstanceId === id) ||
            ((a.type === "TRANSITION" || a.type === "ADJUST") && a.positionInstanceId === id) ||
            (a.type === "PLAY_FLOURISH" && a.flourishInstanceId === id),
        );
        assert(action, `Unplayable hint on deal ${label}`);
        play(action);
      }
      assert(view().call?.met, `Hint did not answer on deal ${label}`);
    } else if (policy !== "basic") {
      const move =
        start.legalActions.find((a) => a.type === "PLAY_MOVE" || a.type === "PLAY_OPEN") ??
        start.legalActions.find((a) => a.type === "ADJUST");
      if (move) play(move);
    }
    const flourish = view().legalActions.find((a) => a.type === "PLAY_FLOURISH");
    if (policy !== "basic" && flourish) play(flourish);
    const end = view();
    const call =
      policy === "call" ||
      policy === "hint" ||
      (policy === "cautious" && end.shared.connection > 2);
    const favoured = call && end.calls.find((c) => c.favoured);
    const chosen =
      favoured && end.legalActions.find((a) => a.type === "END_DANCE" && a.callId === favoured.id);
    play(chosen || { type: "END_DANCE", role: end.viewerRole, callId: null });
    if (game.state.status !== "playing") break;
    if (policy !== "basic" && policy !== "play") {
      const buy = view().legalActions.find(
        (a) => a.type === "BUY_LESSON" && a.source !== "beginner" && a.cardId.startsWith("mov_"),
      );
      if (buy) play(buy);
    }
    play({ type: "END_LESSON", role: end.viewerRole });
  }
  return {
    score: game.state.status === "completed" ? game.state.finalScore : null,
    perfect: view().danceHistory.filter((d) => d.rung === "perfect").length,
  };
}

for (const policy of policies) {
  const games = Array.from({ length: deals }, (_, i) => run(i + 1, policy));
  const finished = games.filter((g) => g.score !== null);
  console.log({
    policy,
    finished: finished.length,
    mean: finished.length
      ? finished.reduce((sum, g) => sum + (g.score ?? 0), 0) / finished.length
      : null,
    perfect: games.reduce((sum, g) => sum + g.perfect, 0),
  });
}
