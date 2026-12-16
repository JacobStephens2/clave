import { moveMatches } from "./game.js";
import type { GameAction } from "./schemas.js";
import type { PlayerSnapshot } from "./snapshot.js";

// Ties keep the deal's order. This partner has the same choices and information
// as a person, even when the host is holding both hands in one local save.
function best<T>(actions: T[], value: (action: T) => number): T | undefined {
  return actions.sort((a, b) => value(b) - value(a))[0];
}

function lesson(view: PlayerSnapshot) {
  const actions = view.legalActions;
  const finish = actions.find((a) => a.type === "END_LESSON");
  // There must be another turn for this seat to use what it learns.
  if (view.songIndex + 2 >= view.rules.songLength) return finish;
  const value = ({ cardId }: { cardId: string }) => {
    const card = view.cardCatalog.find((c) => c.id === cardId);
    return card?.type === "move" ? card.style : 0;
  };
  const learn = best(
    actions.filter((a) => a.type === "LEARN_FROM_PARTNER"),
    value,
  );
  if (learn) return learn;
  // Save for a private lesson. Let the other player take it if they can
  // already afford one this round and we are leading.
  if (view.viewerRole === "lead" && view.partner.money >= view.rules.lessonCosts.intermediate)
    return finish;
  const privateLessons = actions
    .filter((a) => a.type === "BUY_LESSON")
    .filter((a) => a.source !== "beginner");
  if (view.rules.call && view.shared.connection <= view.rules.call.missConnectionCost) {
    const recovery = privateLessons.find((a) =>
      view.cardCatalog.some((c) => c.id === a.cardId && c.type === "recovery"),
    );
    if (recovery) return recovery;
  }
  const buy = best(privateLessons, value);
  return buy && value(buy) > 0 ? buy : finish;
}

function finishDance(view: PlayerSnapshot) {
  const endings = view.legalActions.filter((a) => a.type === "END_DANCE");
  const song = endings.find((a) => a.callId === null);
  const rules = view.rules.call;
  const floor = view.table.position?.card;
  // Leave enough Connection to survive a miss and another drop. Never
  // compound a missed call or trade away an earned song bonus.
  if (
    !rules ||
    floor?.type !== "position" ||
    view.turn.songBonus ||
    !view.turn.moveCardId ||
    (view.call && !view.call.met) ||
    view.shared.connection <= rules.missConnectionCost * 2
  )
    return song;
  // Give the partner an ask that the floor already supports. A starred
  // invitation takes priority when it fits.
  const asks = rules.options.filter(
    ({ condition }) =>
      (condition.op === "moveFrom" && condition.positions.includes(floor.position)) ||
      (condition.op === "moveStyleAtLeast" && condition.value === 0),
  );
  const choice =
    asks.find((a) => a.id === view.currentSong?.favouredCall) ??
    asks.find((a) => a.condition.op === "moveFrom") ??
    asks[0];
  return endings.find((a) => a.callId === choice?.id) ?? song;
}

/** Take a single step. Calling this on the waiting seat or after the song is a no-op. */
export function chooseBotAction(view: PlayerSnapshot): GameAction | undefined {
  const actions = view.legalActions;
  if (view.status === "setup") {
    return (
      actions.find((a) => a.type === "MULLIGAN") ?? actions.find((a) => a.type === "CONFIRM_HAND")
    );
  }
  if (view.status !== "playing" || view.viewerRole !== view.activeRole) return;
  if (view.phase === "lesson") return lesson(view);

  // Follow the same private hint a person can open. It updates after each
  // card, so a saved game needs no separate plan or search state.
  if (view.call && !view.call.met) {
    const id = view.answerHint?.[0];
    const answer =
      id &&
      actions.find(
        (a) =>
          (a.type === "PLAY_MOVE" && a.moveInstanceId === id) ||
          ((a.type === "ADJUST" || a.type === "TRANSITION") && a.positionInstanceId === id) ||
          (a.type === "PLAY_FLOURISH" && a.flourishInstanceId === id),
      );
    const cover = actions.find((a) => a.type === "COVER_CALL");
    if (answer || cover) return answer || cover;
  }

  const card = (id: string) => view.self.hand.find((c) => c.instanceId === id)?.card;
  const move = best(
    actions.filter((a) => a.type === "PLAY_MOVE" || a.type === "PLAY_OPEN"),
    (a) => {
      const m = card(a.moveInstanceId);
      return m?.type === "move" ? m.style : 0;
    },
  );
  if (move) return move;
  if (!view.turn.moveCardId) {
    // A hold is worthwhile if it unlocks a Move, or opens an empty floor.
    const holds = actions.filter((a) => a.type === "ADJUST");
    const match = holds.find((a) => {
      const p = card(a.positionInstanceId);
      return (
        p?.type === "position" &&
        view.self.hand.some((c) => c.card.type === "move" && moveMatches(c.card, p.position))
      );
    });
    const lastChance =
      view.call &&
      !view.call.met &&
      view.turn.songBonus?.connection &&
      view.shared.connection <= (view.rules.call?.missConnectionCost ?? 0);
    if (match && !lastChance) return match;
    if (!view.table.position && holds.length && !view.turn.songBonus) return holds[0];
  }
  if (!view.turn.songBonus && !view.turn.hold) {
    const transition = actions.find((a) => {
      if (a.type !== "TRANSITION") return false;
      const p = card(a.positionInstanceId);
      return (
        p?.type === "position" &&
        view.currentSong?.bonuses.some(
          ({ condition }) =>
            (condition.op === "positionChanged" &&
              view.table.position?.card.type === "position" &&
              view.table.position.card.position !== p.position) ||
            (condition.op === "endsInPosition" && condition.position === p.position),
        )
      );
    });
    if (transition) return transition;
  }
  const flourish = best(
    actions.filter((a) => a.type === "PLAY_FLOURISH"),
    (a) => {
      const f = card(a.flourishInstanceId);
      if (f?.type !== "flourish") return 0;
      const finish = f.pose && view.phrase.count === view.rules.phraseLength;
      return f.style + (finish ? view.rules.phraseBonuses.poseFinish : 0);
    },
  );
  return flourish ?? finishDance(view);
}
