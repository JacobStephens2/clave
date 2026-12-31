import { moveMatches, type PlayerSnapshot } from "@clave/engine";
import { useState } from "react";
import { bestScore, type ScorePartner } from "../best-score.js";
import { RUNGS } from "../rungs.js";

// Use the same match as the engine's mulligan check. The Follow sees an example,
// not a promise about which Position the Lead will leave.
export function DealGuide({ view, onWatch }: { view: PlayerSnapshot; onWatch: () => void }) {
  const { hand } = view.self;
  const lead = view.viewerRole === "lead";
  const waiting = view.setupRole !== view.viewerRole;
  const redraw = view.legalActions.some((action) => action.type === "MULLIGAN");
  const pair = hand.flatMap(({ card: position }) => {
    if (position.type !== "position") return [];
    const move = hand.find(
      ({ card }) => card.type === "move" && moveMatches(card, position.position),
    );
    return move ? [{ position, move: move.card }] : [];
  })[0];
  return (
    <section className="deal-guide">
      <div>
        <small>
          {lead ? "Lead · You open the floor" : "Follow · You dance second"}
          {view.rules.level && ` · ${view.rules.level.name}`}
        </small>
        <h2>
          {waiting
            ? "Get ready to dance"
            : pair
              ? "You have a match"
              : redraw
                ? "Try a fresh hand"
                : "Work with the floor"}
        </h2>
        <p>
          {waiting ? (
            "Both partners check their hands before the first turn. Match the Position on the floor to play a Move and earn Style."
          ) : pair ? (
            <>
              <b>{pair.move.name}</b> works from <b>{pair.position.name}</b>.{" "}
              {lead
                ? "Keep these cards, then stage the Position when it’s your turn."
                : "Look for a Move that fits the Position your partner leaves."}
            </>
          ) : redraw ? (
            "None of your Moves match a Position in this hand. A mulligan lets you redraw once."
          ) : (
            "No matching pair this time. You can still dance the basic or play from a Position your partner leaves."
          )}
        </p>
        <button type="button" className="watch-dancers" onClick={onWatch}>
          Watch dancers
        </button>
      </div>
      {!waiting && pair && (
        <div className="deal-example" aria-hidden="true">
          {[pair.position, pair.move].map((card) => (
            <img alt="" key={card.id} src={`/card-art/${card.id}.webp`} />
          ))}
        </div>
      )}
    </section>
  );
}

export function Landing({ view }: { view: PlayerSnapshot }) {
  const last = view.danceHistory.at(-1);
  if (!last) return null;
  const rung = RUNGS[last.rung];
  return (
    <div className="landing" data-rung={last.rung} role="status">
      <b>
        {rung.glyph} {rung.word} · +{last.styleGained} Style
      </b>
      {view.phrase.count < view.rules.phraseLength && last.endingPosition && (
        <span>Leaving {last.endingPosition} for your partner</span>
      )}
    </div>
  );
}

export function PhraseGoals({ view, partner }: { view: PlayerSnapshot; partner: ScorePartner }) {
  const { phrase, rules, shared } = view;
  const [best] = useState(() => bestScore(view.contentHash, partner));
  const bonus = rules.phraseBonuses;
  const score = shared.connection + shared.style;
  const next = [...rules.ratings]
    .sort((a, b) => a.minimum - b.minimum)
    .find((r) => r.minimum > score);
  const flair = phrase.flourishedBy;
  const clean = !phrase.droppedCall && !phrase.stumbled;
  const goals = [
    {
      name: "Stay clean",
      note: clean ? "Avoid stumbles and dropped calls" : "Missed this phrase",
      value: bonus.clean,
      missed: !clean,
    },
    {
      name: "Mix positions",
      note: phrase.positionsDancedFrom.length
        ? `Danced from ${phrase.positionsDancedFrom.join(", ")}`
        : "Dance from different Positions",
      value: bonus.varietyPerExtraPosition,
      each: true,
    },
    {
      name: "Shared flair",
      note:
        flair.lead && flair.follow
          ? "Both partners flourished"
          : flair.lead
            ? "Follow needs a Flourish"
            : flair.follow
              ? "Lead needs a Flourish"
              : "Each partner adds a Flourish",
      value: bonus.sharedFlair,
      done: flair.lead && flair.follow,
    },
    {
      name: "Finish with a Pose",
      note: `Play a Pose on turn ${rules.phraseLength} of the phrase`,
      value: bonus.poseFinish,
    },
  ];
  return (
    <section className="goals" aria-label="Shared goals">
      <header>
        <span className="record" aria-hidden="true" />
        <div>
          <small>Style + Connection</small>
          <h2>{score} points</h2>
        </div>
      </header>
      {next ? (
        <>
          <progress aria-label={`Points toward ${next.name}`} value={score} max={next.minimum} />
          <p>
            {next.name} at <b>{next.minimum}</b>
          </p>
        </>
      ) : (
        <p>Top rating in reach. Keep your Connection!</p>
      )}
      {best !== null && (
        <p className="score-record">
          ✦ {partner ? "Best with Coco" : "Best on this device"} · {best}
        </p>
      )}
      <h3>
        Phrase {phrase.number} bonuses <span>Style</span>
      </h3>
      <ul>
        {goals.map((goal) => (
          <li key={goal.name} className={goal.done ? "earned" : goal.missed ? "missed" : ""}>
            <div>
              <strong>{goal.name}</strong>
              <small>{goal.note}</small>
            </div>
            <b>
              {goal.missed ? "×" : goal.done ? "✓ " : ""}
              {!goal.missed && `+${goal.value}${goal.each ? " / extra" : ""}`}
            </b>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AnswerHint({ view }: { view: PlayerSnapshot }) {
  if (!view.answerHint) return null;
  const path = view.answerHint.map((id) => view.self.hand.find((c) => c.instanceId === id)?.card);
  const hold = path[0]?.type === "position" && !view.turn.moveCardId;
  return (
    <details className="answer-hint">
      <summary>How can I answer?</summary>
      <p>
        {path.length
          ? `Play ${path.map((c) => c?.name).join(" → ")}.${hold ? " Adjusting the hold gives up the song bonus." : ""}`
          : view.legalActions.some((a) => a.type === "COVER_CALL")
            ? "No answer from here. Cover with a Recovery to protect Connection."
            : "No answer from here. Check the cost before finishing."}
      </p>
    </details>
  );
}
