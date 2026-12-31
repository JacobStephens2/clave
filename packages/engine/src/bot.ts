import { cocoModelFor } from "@clave/content";
import {
  callPays,
  weighLessons,
  weighPlans,
  type Lesson,
  type Plan,
  type Weighed,
} from "./judgement.js";
import type { GameAction } from "./schemas.js";
import type { PlayerSnapshot } from "./snapshot.js";

/** How well Coco dances. Every skill reads the same snapshot a person in that seat would. */
export const BOT_SKILLS = ["learning", "social", "expert"] as const;
export type BotSkill = (typeof BOT_SKILLS)[number];

/** How far, in points, a choice of each kind may be misjudged. Lessons are the closer calls. */
const MISJUDGES: Record<BotSkill, { dance: number; lesson: number }> = {
  learning: { dance: 4.5, lesson: 1 },
  social: { dance: 1.8, lesson: 0.4 },
  expert: { dance: 0, lesson: 0 },
};

/**
 * A misjudgement that belongs to one choice on one 8-count of one song, so a turn taken card by
 * card keeps to the plan it began with and a saved song plays on the same way.
 */
function misjudge(view: PlayerSnapshot, part: string, choice: number): number {
  let hash = 2166136261;
  for (const letter of `${view.gameId}|${view.songIndex}|${part}|${choice}`)
    hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  const chance = (((hash ^ (hash >>> 16)) >>> 0) + 0.5) / 4294967296;
  return -Math.log(-Math.log(chance));
}

/** The first of the best: ties keep the order the choices were laid out in. */
function best<T>(choices: Weighed<T>[], doubt: (option: T) => number): T | undefined {
  let top: T | undefined;
  let most = -Infinity;
  for (const { option, value } of choices) {
    const weighed = value + doubt(option);
    if (weighed > most) {
      most = weighed;
      top = option;
    }
  }
  return top;
}

function parts(choice: object): [string, number][] {
  return Object.entries(choice).filter(
    (entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] >= 0,
  );
}

function doubter(view: PlayerSnapshot, skill: BotSkill) {
  const size = MISJUDGES[skill][view.phase === "lesson" ? "lesson" : "dance"];
  if (!size) return () => 0;
  return (option: object) =>
    parts(option).reduce((sum, [part, choice]) => sum + size * misjudge(view, part, choice), 0);
}

function lessonStep(view: PlayerSnapshot, skill: BotSkill): GameAction | undefined {
  const actions = view.legalActions;
  const finish = actions.find((action) => action.type === "END_LESSON");
  // There must be another turn for this seat to use what it learns.
  if (view.songIndex + 2 >= view.rules.songLength) return finish;
  const lesson = best<Lesson>(
    weighLessons(view, cocoModelFor(view.rules.level?.id)).lessons,
    doubter(view, skill),
  );
  if (!lesson) return finish;
  const id = (index: number) => view.cardCatalog[index]?.id;
  if (lesson.learn >= 0)
    return actions.find(
      (action) => action.type === "LEARN_FROM_PARTNER" && action.cardId === id(lesson.learn),
    );
  if (lesson.buy >= 0)
    return actions.find(
      (action) =>
        action.type === "BUY_LESSON" &&
        action.source === lesson.source &&
        action.cardId === id(lesson.buy),
    );
  return finish;
}

/** The first card of a plan still to be played, or the end of the 8-count when none is left. */
function danceStep(view: PlayerSnapshot, plan: Plan): GameAction | undefined {
  const holds = (instanceId: string, index: number) =>
    view.self.hand.find((card) => card.instanceId === instanceId)?.cardId ===
    view.cardCatalog[index]?.id;
  const call = plan.call >= 0 ? view.rules.call?.options[plan.call]?.id : null;
  return view.legalActions.find((action) => {
    switch (action.type) {
      case "STUMBLE":
        return (
          plan.stumble &&
          (action.recoveryInstanceId === null
            ? plan.recovery < 0
            : holds(action.recoveryInstanceId, plan.recovery))
        );
      case "COVER_CALL":
        return plan.cover >= 0 && holds(action.recoveryInstanceId, plan.cover);
      case "ADJUST":
        return plan.cover < 0 && plan.hold >= 0 && holds(action.positionInstanceId, plan.hold);
      case "PLAY_OPEN":
        return (
          plan.cover < 0 &&
          plan.open >= 0 &&
          holds(action.positionInstanceId, plan.open) &&
          holds(action.moveInstanceId, plan.move)
        );
      case "PLAY_MOVE":
        return (
          plan.cover < 0 &&
          plan.hold < 0 &&
          plan.open < 0 &&
          plan.move >= 0 &&
          holds(action.moveInstanceId, plan.move)
        );
      case "TRANSITION":
        return (
          plan.move < 0 && plan.transition >= 0 && holds(action.positionInstanceId, plan.transition)
        );
      case "PLAY_FLOURISH":
        return (
          plan.move < 0 &&
          plan.transition < 0 &&
          plan.flourish >= 0 &&
          holds(action.flourishInstanceId, plan.flourish)
        );
      case "END_DANCE":
        return (
          !plan.stumble &&
          [plan.cover, plan.hold, plan.open, plan.move, plan.transition, plan.flourish].every(
            (index) => index < 0,
          ) &&
          action.callId === call
        );
      default:
        return false;
    }
  });
}

/** Take a single step. Calling this on the waiting seat or after the song is a no-op. */
export function chooseBotAction(
  view: PlayerSnapshot,
  skill: BotSkill = "expert",
): GameAction | undefined {
  const actions = view.legalActions;
  if (view.status === "setup")
    return (
      actions.find((action) => action.type === "MULLIGAN") ??
      actions.find((action) => action.type === "CONFIRM_HAND")
    );
  if (view.status !== "playing" || view.viewerRole !== view.activeRole) return;
  if (view.phase === "lesson") return lessonStep(view, skill);
  const plan = best(
    weighPlans(view, cocoModelFor(view.rules.level?.id)).plans,
    doubter(view, skill),
  );
  return plan && danceStep(view, plan);
}

export interface CallAdvice {
  /** The call's ID, or null for taking the song and asking nothing. */
  callId: string | null;
  /** How often the partner could answer, over every hand their public deck allows. */
  chance: number;
  /** What an answer would pay, afinque and pocket included. */
  pays: number;
  /** Points this ending is expected to cost against the best one. */
  behind: number;
}

/**
 * How Coco would weigh every way the active player could end this 8-count now, best first. It
 * reads that player's own snapshot, so it can neither know nor give away the partner's hand.
 */
export function adviseCall(view: PlayerSnapshot): CallAdvice[] {
  const options = view.rules.call?.options;
  if (!options || view.status !== "playing" || view.phase !== "dance") return [];
  if (view.viewerRole !== view.activeRole) return [];
  const { plans, table, oddsFor } = weighPlans(view, cocoModelFor(view.rules.level?.id));
  const endings = plans.filter(
    ({ option }) => !option.stumble && parts(option).every(([part]) => part === "call"),
  );
  const most = Math.max(...endings.map(({ value }) => value));
  return endings
    .map(({ option, value }) => {
      const asked = option.call >= 0;
      const links = view.call?.met ? view.shared.afinque + 1 : view.call ? 0 : view.shared.afinque;
      return {
        callId: asked ? table.calls[option.call]!.id : null,
        chance: asked ? (oddsFor(option)?.answer[option.call] ?? 0) : 0,
        pays: asked ? callPays(view, option.call, view.turn.moveCardId ? links : 0) : 0,
        behind: most - value,
      };
    })
    .sort((a, b) => a.behind - b.behind);
}
