import { useEffect, useRef, useState } from "react";
import {
  applyEnvelopeAction,
  createEnvelope,
  envelopeSnapshot,
  type GameAction,
  type ResumeEnvelope,
} from "@clave/engine";
import { NO_INTENT, readDanceStep } from "../turn-intent.js";
import { RUNGS } from "../rungs.js";
import { useAppStore } from "../store.js";
import { MusicButton, usePracticeMusic } from "./MusicPlayer.js";
import { SoundEffectsButton, useSoundEffects, type SoundEffect } from "./SoundEffects.js";
import { RulesButton } from "./RulesDialog.js";
import "./first-dance.css";

// A rehearsal has no seat, persistence or completion event. Only the two hands are
// prearranged. The actual plays, song trade and answer run through the regular engine.
function advance(game: ResumeEnvelope, action: GameAction) {
  const result = applyEnvelopeAction(game, action);
  if (!result.ok) throw new Error(result.error.message);
  return result.envelope;
}

function deal(level: string | undefined) {
  const game = createEnvelope({
    seed: "49".padStart(64, "0"),
    gameId: "first-dance",
    ...(level ? { level } : {}),
  });
  const lead = advance(game, { type: "CONFIRM_HAND", role: "lead" });
  return advance(lead, { type: "CONFIRM_HAND", role: "follow" });
}

export function FirstDance({ onExit }: { onExit: () => void }) {
  // The rehearsal costs what the level chosen at home will, as its rulebook says.
  const level = useAppStore((state) => state.nextLevel);
  const [game, setGame] = useState(() => deal(level));
  const [following, setFollowing] = useState(false);
  const [intent, setIntent] = useState(NO_INTENT);
  const [hint, setHint] = useState("");
  const [previous, setPrevious] = useState<string>();
  const { play } = useSoundEffects();
  const view = envelopeSnapshot(game, following ? "follow" : "lead");
  usePracticeMusic(view);
  const { self, table, shared, turn, phase, call, danceHistory } = view;
  const { telling, offers, stagedPosition } = readDanceStep(view, intent);
  const position = stagedPosition ?? table.position;
  const finished = following && phase === "lesson";
  const last = danceHistory.at(-1);
  const movePlayed = !!turn.moveCardId;
  function currentStep() {
    if (finished) return "recap";
    if (following) return movePlayed ? "flourish" : "answer";
    if (phase === "lesson") return "pass";
    if (movePlayed) return "call";
    return stagedPosition ? "move" : "position";
  }
  const step = currentStep();
  const focus = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    focus.current?.focus({ preventScroll: true });
  }, [step, turn.flourished]);
  const commit = (action: GameAction, sound: SoundEffect) => {
    play(sound);
    setHint("");
    setIntent(NO_INTENT);
    setGame(advance(game, action));
    if (action.type === "END_LESSON") setFollowing(true);
  };
  const end =
    telling?.controls.kind === "row"
      ? telling.controls.controls.find((c) => c.kind === "end")
      : null;
  const favoured = telling?.picker?.options.find((c) => c.favoured);
  const finishTurn = view.legalActions.find((a) => a.type === "END_LESSON");
  const cards = self.hand.filter(({ card }, i, hand) => {
    if (hand.findIndex((c) => c.card.id === card.id) !== i) return false;
    if (step === "position") return card.type === "position";
    if (step === "move" || step === "answer") return card.type === "move";
    return step === "flourish" && card.type === "flourish" && !turn.flourished;
  });
  const opener = self.hand.find(({ card }) => card.type === "move")?.card;
  const target = opener?.type === "move" ? opener.positions.join(" or ") : "";
  const summary = `${shared.style} Style · ${shared.connection} Connection · ${view.afinque.links} afinque`;
  const directions = {
    position: [
      "Find your starting Position",
      `Play both sides of a duet. As Lead, you have ${opener?.name}. It starts from ${target}. Which Position fits?`,
    ],
    move: [
      "Match your Move",
      `${position?.card.name} is staged. Play a Move that starts there to put both cards on the floor and score Style.`,
    ],
    call: [
      "Claim the bonus or make a call?",
      `You met the goal for “${view.currentSong?.title}”. Claim the song bonus to end this 8-count with no new call, or trade it for a chance at extra Style. A dropped call costs ${view.rules.call?.missConnectionCost} Connection.`,
    ],
    pass: [
      last?.callMade ? `You called “${last.callMade.name}”` : "Song bonus claimed",
      `You leave ${position?.card.name} for the Follow. In a full game you can spend practice money on a lesson to grow your deck. Save it this time and switch roles.`,
    ],
    answer: [
      "Step into the Follow’s shoes",
      `The Lead left you in ${position?.card.name}. ${call ? `To answer “${call.name}”, ${call.ask}.` : "Match the Position on the floor to earn Style."} Which Move works?`,
    ],
    flourish: [
      turn.flourished
        ? "You added a Flourish"
        : call?.met
          ? "That answers the call!"
          : "Your Move fits!",
      `${view.currentSong?.description}. ${turn.flourished ? "Claim the song bonus to finish this 8-count." : "Add a Flourish for extra Style, or claim the song bonus now to finish."}`,
    ],
    recap: [
      last?.rung === "perfect"
        ? "Perfect answer!"
        : last?.rung === "awkward"
          ? "The call dropped"
          : "You danced together!",
      last?.rung === "perfect"
        ? "Your first answer started your afinque. Answer more calls in a row for extra Style."
        : last?.rung === "awkward"
          ? "The basic skipped your Move, so the call cost you Connection. Try answering with a matching Move."
          : "You kept the first song bonus and built Connection. Try making a call next time to start your afinque.",
    ],
  } as const;
  const [title, body] = directions[step];
  const steps = Object.keys(directions);
  return (
    <main className="practice">
      <header className="cover-toolbar">
        <button type="button" className="mini-brand" onClick={onExit} aria-label="Exit first dance">
          ← Clave
        </button>
        <MusicButton />
        <SoundEffectsButton />
        <RulesButton />
      </header>
      <section className="rehearsal">
        <div className="rehearsal-score">
          <span className="practice-label">First dance</span>
          <span>
            Connection <b>{shared.connection}</b>
          </span>
          <span>
            Style <b>{shared.style}</b>
          </span>
        </div>
        <div className="rehearsal-progress" aria-hidden="true">
          {steps.map((name, i) => (
            <i key={name} className={i <= steps.indexOf(step) ? "lit" : ""} />
          ))}
        </div>
        <div className="rehearsal-stage">
          <div className="rehearsal-copy">
            <span className="practice-label">
              {finished ? "Duet complete" : following ? "02 · Follow" : "01 · Lead"}
            </span>
            <h1 ref={focus} tabIndex={-1}>
              {title}
            </h1>
            <p>{body}</p>
          </div>
          <div className="rehearsal-art">
            {(finished
              ? danceHistory.map((entry) => entry.move)
              : [position?.card, movePlayed ? table.move?.card : null, table.flourish?.card]
            ).map(
              (card, i) =>
                card && <img key={card.id + i} alt={card.name} src={`/card-art/${card.id}.webp`} />,
            )}
          </div>
        </div>
        <p role="status">{hint}</p>
        <div className="rehearsal-choices">
          {cards.map(({ card, instanceId }) => {
            const offer = offers.find((o) => o.instanceId === instanceId)!;
            return (
              <button
                type="button"
                key={instanceId}
                onClick={() => {
                  const drop = offer.drop;
                  if (drop.kind === "stage") {
                    play("card-position");
                    setIntent(drop.intent);
                    setHint("");
                  } else if (drop.kind === "dispatch" && drop.action.type !== "ADJUST")
                    commit(drop.action, card.type === "flourish" ? "card-flourish" : "card-move");
                  else {
                    play("card-select");
                    setHint(
                      step === "position"
                        ? `${card.name} alone takes the hold. To dance your Move, try ${target} instead.`
                        : (offer.sentence ?? "Try the Move that matches the floor."),
                    );
                  }
                }}
              >
                <img alt="" src={`/card-art/${card.id}.webp`} />
                <span>
                  <small>
                    {card.type === "move" ? `From ${card.positions.join(" / ")}` : card.type}
                  </small>
                  <strong>{card.name}</strong>
                  {"style" in card && <em>+{card.style} Style</em>}
                </span>
              </button>
            );
          })}
          {step === "call" && favoured && (
            <button type="button" onClick={() => commit(favoured.action, "call")}>
              <span>
                <small>Make a call · ★ favoured</small>
                <strong>{favoured.name}</strong>Ask your partner to {favoured.ask}.
                <em>+{favoured.style + favoured.inPocket + favoured.afinque} Style if answered</em>
              </span>
            </button>
          )}
          {end && (step === "call" || step === "flourish" || (step === "answer" && call)) && (
            <button
              type="button"
              className={step === "answer" ? "skip-move" : ""}
              onClick={() =>
                commit(end.action, step === "answer" ? "drop" : call?.met ? "perfect" : "success")
              }
            >
              <span>
                <small>{step === "answer" ? "Skip the Move" : view.currentSong?.title}</small>
                <strong>{end.label}</strong>
                {step === "call" && "The Follow starts with no call to answer."}
              </span>
            </button>
          )}
          {step === "pass" && finishTurn && (
            <button type="button" onClick={() => commit(finishTurn, "turn")}>
              <span>
                <small>Finish turn · discard hand</small>
                <strong>Play as the Follow →</strong>
              </span>
            </button>
          )}
          {finished &&
            danceHistory.map((entry) => (
              <div className="practice-result" key={entry.sequence}>
                <small>
                  {entry.role} · {RUNGS[entry.rung].word}
                </small>
                <strong>{entry.move?.name ?? "Basic"}</strong>
                <em>+{entry.styleGained} Style</em>
              </div>
            ))}
        </div>

        {finished && (
          <div className="practice-finish">
            <strong>{summary}</strong>
            {previous && <p>Last try · {previous}</p>}
            <p>
              In a full song, finish all {view.rules.songLength} turns with Connection above zero.
              Your final score is Style plus Connection.
            </p>
            <button className="button gold" type="button" onClick={onExit}>
              Choose a game →
            </button>
          </div>
        )}
        <button
          className="text-button"
          type="button"
          onClick={() => {
            if (finished) setPrevious(summary);
            setGame(deal(level));
            setFollowing(false);
            setIntent(NO_INTENT);
            setHint("");
            play("undo");
          }}
        >
          {finished ? "Try a different ending" : "Restart first dance"}
        </button>
      </section>
    </main>
  );
}
