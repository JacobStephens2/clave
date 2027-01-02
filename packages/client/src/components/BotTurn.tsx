import { useEffect } from "react";
import type { PlayerSnapshot } from "@clave/engine";
import { cocoAskLine, type CocoAsk } from "../coco-notes.js";
import { useAppStore } from "../store.js";
import { useLatestAskLine } from "./CocoNotes.js";
import { useRules } from "./RulesDialog.js";

export function BotMark() {
  return (
    <svg className="bot-mark" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 8V5m-3-1 6-2M4 16H2v6h2m24-6h2v6h-2" />
      <rect x="5" y="8" width="22" height="20" rx="7" />
      <path d="M11 15v2m10-2v2m-9 5q4 4 8 0" />
    </svg>
  );
}

/** Coco's 8-count with no Move in it, and what that cost the couple under this game's rules. */
function quietLine(view: PlayerSnapshot, last: PlayerSnapshot["danceHistory"][number]): string {
  if (last.rung === "break") return "I stumbled. Fresh floor, your turn!";
  if (last.callOutcome === "covered") return "I covered your call. Your turn next!";
  const did =
    last.hold === "taken"
      ? "I only took the hold"
      : last.hold === "adjusted"
        ? "I only adjusted the hold"
        : "I danced the basic";
  const { awkwardConnectionCost: cost, awkwardFreeWhenHoldTaken } = view.rules;
  const spared = awkwardFreeWhenHoldTaken && last.hold === "taken";
  return cost && !spared ? `${did}. No Move, so −${cost} Connection.` : `${did}. Your turn next!`;
}

// Everything Coco says is public, even while the bot is still playing.
export function narration(view: PlayerSnapshot, ask: CocoAsk | null = null) {
  if (view.status === "setup") return "Checking my opening hand…";
  if (view.phase === "lesson") {
    const last = view.danceHistory.at(-1);
    const lesson = view.log.at(-1);
    if (lesson?.kind === "lesson") return lesson.message;
    if (view.songIndex + 1 === view.rules.songLength)
      return "That’s our last beat. Let’s see our score!";
    if (last?.callMade) {
      const call = `I call “${last.callMade.name}”!`;
      return ask ? `${call} ${cocoAskLine(ask)}` : `Your turn next. ${call}`;
    }
    if (last?.callOutcome === "dropped" && last.rung !== "break")
      return "I missed that call. Let’s rebuild Connection.";
    if (last?.callOutcome === "answered") return `We did it! +${last.styleGained} Style together.`;
    if (last?.move) return `+${last.styleGained} Style. You’re up next!`;
    return last ? quietLine(view, last) : "Your turn next!";
  }
  if (view.call?.met) return "Got your call!";
  if (view.turn.callCovered) return "I covered your call with a Recovery.";
  if (view.turn.flourished) return `A little flair with ${view.table.flourish?.card.name}!`;
  if (view.turn.changedPosition || view.turn.hold)
    return `Taking us to ${view.table.position?.card.name}.`;
  if (view.turn.moveCardId) return `Dancing ${view.table.move?.card.name}.`;
  if (view.call) return `Let me try “${view.call.name}”…`;
  return "Finding my next step…";
}

export function BotTurn({ view, paused }: { view: PlayerSnapshot; paused: boolean }) {
  const advance = useAppStore((s) => s.advanceBot);
  const { rulesOpen } = useRules();
  const note = useLatestAskLine(view, 1);
  const ask = useAppStore((s) => (s.notesOn ? s.notes.coco : null));
  useEffect(() => {
    if (paused || rulesOpen) return;
    const delay = view.status === "setup" ? 480 : view.phase === "lesson" ? 920 : 680;
    const timer = window.setTimeout(() => advance(view), delay);
    return () => window.clearTimeout(timer);
  }, [view, advance, paused, rulesOpen]);

  return (
    <section className="turn-actions bot-turn" aria-label="Coco’s turn">
      <BotMark />
      <div>
        <small>Coco · Bot {view.partner.role === "lead" ? "Lead" : "Follow"}</small>
        <strong role="status">
          {narration(view, ask?.songIndex === view.songIndex ? ask : null)}
        </strong>
      </div>
      <button type="button" className="button outline" onClick={() => advance(view, true)}>
        Skip ahead
      </button>
      {note && (
        <p className="coco-note" role="status">
          {note}
        </p>
      )}
    </section>
  );
}
