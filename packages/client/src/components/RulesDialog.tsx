import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { contentForLevel, parseContentBytes, type ContentSet } from "@clave/content";
import type { PlayerSnapshot, ResumeEnvelope, Role } from "@clave/engine";
import { alternatives } from "../phrasing.js";
import { knownLevel } from "../preferences.js";
import { RUNGS } from "../rungs.js";
import { useAppStore } from "../store.js";

/** The section a control may open the rulebook at. */
export const CALL_SECTION = "rules-call";

interface RulesContextValue {
  rulesOpen: boolean;
  openRules: (section?: string) => void;
}

const RulesContext = createContext<RulesContextValue | null>(null);

/**
 * The whole content a dance on screen is played with, for what a snapshot leaves out: from its
 * own save, or from this app when a room plays the same content. Null when neither can say.
 */
function contentOnScreen(view: PlayerSnapshot, envelope: ResumeEnvelope | null): ContentSet | null {
  if (envelope) return parseContentBytes(envelope.contentBytes);
  const bundled = contentForLevel(knownLevel(view.rules.level?.id));
  return bundled.contentHash === view.contentHash ? bundled.content : null;
}

/** "2 Open Position, Closed Position, …": one starter deck, in the order its content lists it. */
function deckWords(book: ContentSet, role: Role): string {
  const { starter, starterFollow } = book.decks;
  return (role === "follow" ? (starterFollow ?? starter) : starter)
    .map(({ cardId, count }) => {
      const name = book.cards.find((card) => card.id === cardId)?.name ?? cardId;
      return count > 1 ? `${count} × ${name}` : name;
    })
    .join(", ");
}

function RulesDialog({ onClose, section }: { onClose: () => void; section: string | null }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // A dance on screen shows the numbers that game is being played with; the home screen shows
  // the numbers of the level chosen there for the next one.
  const view = useAppStore((state) => state.snapshot);
  const envelope = useAppStore((state) => state.envelope);
  const nextLevel = useAppStore((state) => state.nextLevel);
  const book = useMemo(
    () => (view ? contentOnScreen(view, envelope) : contentForLevel(knownLevel(nextLevel)).content),
    [view, envelope, nextLevel],
  );
  const liveRules = view?.rules ?? null;
  const content = book ?? contentForLevel(knownLevel(nextLevel)).content;
  const rules = content.rules;
  const levelId = view ? view.rules.level?.id : content.level;
  const level = content.levels?.find(({ id }) => id === levelId) ?? null;
  const phraseBonuses = liveRules?.phraseBonuses ?? rules.phraseBonuses;
  const ratings = liveRules?.ratings ?? rules.ratings;
  const lessonCosts = liveRules?.lessonCosts ?? rules.lessonCosts;
  const stumble = liveRules?.stumble ?? rules.stumble;
  const startingConnection = liveRules?.initialConnection ?? rules.initialConnection;
  // Null where an 8-count with no Move is free: Class Night, and every game stored before it cost.
  const awkwardCost = liveRules
    ? liveRules.awkwardConnectionCost
    : (rules.awkwardConnectionCost ?? null);
  const takenHoldFree = (liveRules ?? rules).awkwardFreeWhenHoldTaken === true;
  const handSize = liveRules?.handSize ?? rules.handSize;
  const styledPositions = (view?.cardCatalog ?? content.cards).filter(
    (card) => card.type === "position" && card.moveStyle !== undefined,
  );
  const songLength = liveRules?.songLength ?? content.song.cards.length;
  const phraseLength = liveRules?.phraseLength ?? songLength / 2;
  // Null in a game stored before the call existed: that dance simply has no calls in it.
  const call = liveRules ? liveRules.call : (rules.call ?? null);
  const callOptions = call ? [...call.options].sort((left, right) => left.style - right.style) : [];
  const starterSize = book?.decks.starter.reduce((total, entry) => total + entry.count, 0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    closeRef.current?.focus();
    if (section)
      dialog.querySelector<HTMLElement>(`#${section}`)?.scrollIntoView({ block: "start" });
    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
    };
  }, [section]);

  const noMoveSpared = [
    ...(takenHoldFree ? ["took the hold on an empty floor"] : []),
    ...(call ? ["dropped a call", "covered one with a Recovery"] : []),
  ];
  const noMoveCosts =
    awkwardCost === null
      ? ""
      : ` An 8-count with no Move costs ${awkwardCost} Connection${noMoveSpared.length > 0 ? `, unless it ${alternatives(noMoveSpared)}` : ""}.`;
  // The five rungs in the order the rulebook prints them; `checkedAt` is the order the engine
  // tests them in, which is what the precedence line below reads out.
  const ladder: { rung: string; checkedAt: number; meaning: string }[] = [
    ...(call
      ? [
          {
            rung: RUNGS.perfect.word,
            checkedAt: 3,
            meaning: "A call stood over you and you answered it with a Move. Afinque gains a link.",
          },
        ]
      : []),
    {
      rung: RUNGS.clean.word,
      checkedAt: 5,
      meaning: call
        ? "You danced a Move with no call standing over you. Nothing breaks."
        : "You danced a Move this 8-count.",
    },
    {
      rung: RUNGS.awkward.word,
      checkedAt: 4,
      meaning: call
        ? `You danced no Move—the basic, or a hold alone—or the call over you dropped. Afinque breaks, and a dropped call costs ${call.missConnectionCost} Connection.${noMoveCosts}`
        : `You danced no Move: the basic, or a hold alone.${noMoveCosts}`,
    },
    ...(call
      ? [
          {
            rung: RUNGS.recovered.word,
            checkedAt: 2,
            meaning:
              "You covered the call over you with a Recovery card. No Connection lost; afinque breaks.",
          },
        ]
      : []),
    {
      rung: RUNGS.break.word,
      checkedAt: 1,
      meaning:
        "You stumbled. The floor clears and Connection drops, unless a Recovery card softens it.",
    },
  ];
  const precedence = [...ladder].sort((left, right) => left.checkedAt - right.checkedAt);
  // Null on a live snapshot means that game sends every lesson to the discard pile, which is
  // how every game stored before the call plays — so the live value wins even when it is null.
  const toTop = liveRules ? liveRules.lessonToDrawTop : (rules.lessonToDrawTop ?? null);
  const privateLessonsToTop = Boolean(toTop?.intermediate || toTop?.advanced);

  const sections: { id: string; label: string; heading: string; body: ReactNode }[] = [
    {
      id: "rules-goal",
      label: "Goal",
      heading: "Win together",
      body: (
        <p>
          Style and Connection belong to both players. Finish the song with the strongest combined
          score you can. If Connection ever reaches 0, the dance ends immediately in a loss.
        </p>
      ),
    },
    {
      id: "rules-setup",
      label: "Setup",
      heading: "Choose your opening Position",
      body: (
        <>
          <ol>
            <li>Choose Lead and Follow. The Lead takes the first turn.</li>
            <li>
              {book ? (
                <>
                  Each player begins with a {starterSize}-card starter deck
                  {book.decks.starterFollow ? " of their own" : ""}. <strong>Lead:</strong>{" "}
                  {deckWords(book, "lead")}. <strong>Follow:</strong> {deckWords(book, "follow")}.
                </>
              ) : (
                "Each player begins with a starter deck."
              )}
            </li>
            <li>
              Each player shuffles their full starter deck and draws {handSize} cards. The floor
              starts empty; the Lead chooses the first Position from their hand.
            </li>
            <li>
              If your hand has no matching Position and Move, you may mulligan your entire hand
              once.
            </li>
          </ol>
          <p>
            Start at {startingConnection} Connection,{" "}
            {liveRules?.initialStyle ?? rules.initialStyle} Style, and $
            {liveRules?.startingMoney ?? rules.startingMoney} each.
          </p>
        </>
      ),
    },
    {
      id: "rules-turn",
      label: "Your turn",
      heading: "Your turn is one 8-count",
      body: (
        <>
          <ol className="rules-turn-list">
            <li>
              <strong>Hear the music.</strong> Gain $
              {liveRules?.incomePerTurn ?? rules.incomePerTurn} and reveal the next song moment. Its
              condition can award a bonus this turn.
            </li>
            <li>
              <strong>Dance.</strong> Play a Move matching the current Position. You may then play
              one Position as its destination and one matching Flourish. If you use all three,
              follow the floor order: Move → Position → Flourish.
            </li>
            {call ? (
              <li>
                <strong>Finish your dance step.</strong> When your Move meets the song card’s goal,
                choose <strong>Claim song bonus</strong> to collect the reward for both of you. This
                ends the 8-count without a new call. Choose <strong>Make a call</strong> to give up
                the bonus and ask your partner for a Move on their next 8-count.
              </li>
            ) : null}
            <li>
              <strong>Take a lesson.</strong>{" "}
              {privateLessonsToTop
                ? "Optionally buy one card. A group class goes to your discard pile; a private lesson goes on top of your draw pile."
                : "Optionally buy one card; it goes to your discard pile, not directly to your hand."}
            </li>
            <li>
              <strong>Clean up.</strong> Discard every card remaining in your hand, then draw a new
              hand of {handSize}. You cannot keep cards between turns.
            </li>
          </ol>
          <aside>
            <strong>If the floor is empty</strong>
            <p>
              At the start of the song, after a stumble, or at the start of phrase two, open with a
              Position and a matching Move together. In the app, stage the Position first, then play
              its matching Move by dragging or using its card action.
            </p>
          </aside>
          <p>
            You may instead <strong>dance the basic</strong> and play nothing
            {awkwardCost === null
              ? ""
              : `, though an 8-count with no Move costs ${awkwardCost} Connection`}
            . Or stumble: lose {stumble.defaultConnectionCost} Connection and clear the floor unless
            a Recovery card reduces the cost. A surviving stumble still continues to lessons and
            mandatory cleanup.
          </p>
        </>
      ),
    },
    {
      id: "rules-cards",
      label: "Cards",
      heading: "Read the cards",
      body: (
        <dl className="rules-card-types">
          <div>
            <dt>Position</dt>
            <dd>
              Where the couple is—Open, Closed, Half-Open, or Half-Closed. Positions score no Style
              by themselves and may change only immediately after your Move, or as the hold.
              {styledPositions.map((card) =>
                card.type === "position"
                  ? ` A Move danced from ${card.position} earns ${card.moveStyle} more Style.`
                  : null,
              )}
            </dd>
          </div>
          <div>
            <dt>Move</dt>
            <dd>
              The figure you dance. Its top edge lists every Position it accepts and the Style it
              earns. A Move must match the Position already on the floor.
            </dd>
          </div>
          <div>
            <dt>Flourish</dt>
            <dd>
              Extra Style on the Move you played this turn. It must match the Position from which
              that Move began.
            </dd>
          </div>
          <div>
            <dt>Recovery</dt>
            <dd>
              Reduces the Connection lost when you choose to stumble
              {call ? ", and covers a call you cannot answer" : ""}.
            </dd>
          </div>
        </dl>
      ),
    },
    {
      id: "rules-hold",
      label: "The hold",
      heading: "Take the hold",
      body: (
        <>
          <p>
            Before you have played anything this 8-count, you may play one Position card. On an
            empty floor you <strong>take the hold</strong>—the couple connects there. On an
            established floor you <strong>adjust the hold</strong>—your Position replaces it, and it
            must be a different one.
          </p>
          <p>
            Either way the hold gives up this 8-count’s song bonus, and the card counts toward your
            two Positions. You may still dance a Move from the new position, transition, and
            flourish{call ? ", and you may still make a call" : ""}.
          </p>
          <aside>
            <strong>Nothing in hand matches?</strong>
            <p>
              The hold is the way out: set a room you can dance in instead of stumbling. Opening
              with a Position and a matching Move together is still the stronger play
              {awkwardCost === null
                ? ""
                : takenHoldFree
                  ? `, but taking the hold on an empty floor costs no Connection, even with no Move after it. Adjusting the hold and dancing no Move costs ${awkwardCost} Connection`
                  : `: a hold with no Move after it costs ${awkwardCost} Connection`}
              .
            </p>
          </aside>
        </>
      ),
    },
    ...(call
      ? [
          {
            id: CALL_SECTION,
            label: "The call",
            heading: "Call and answer",
            body: (
              <>
                <p>
                  Making a call gives up this 8-count’s song bonus. Your partner has their next
                  8-count to answer it. If you haven’t earned a bonus, you can still call. You can’t
                  make a call when you stumble.
                </p>
                <p>
                  Each call asks your partner for one thing, and every call needs a Move: the basic
                  never answers one.
                </p>
                <dl className="rules-call-list">
                  {callOptions.map((option) => (
                    <div key={option.id}>
                      <dt>
                        {option.name}
                        <span>{option.style} Style</span>
                      </dt>
                      <dd>{option.ask}</dd>
                    </div>
                  ))}
                </dl>
                <p>
                  An answer scores the call’s Style, the afinque bonus, and{" "}
                  <strong>+{call.inPocketStyle} Style in the pocket</strong> if you called the one
                  the song moment marks with a star <span aria-hidden="true">★</span>—you asked for
                  exactly what the music was asking for.
                </p>
                <aside>
                  <strong>When you may call</strong>
                  <p>
                    Someone has to be on the floor when your 8-count ends, and no call crosses a
                    phrase ending—so nobody is ever called into 8-count 1 or {phraseLength + 1}.
                  </p>
                </aside>
                <p>
                  If the ask goes unmet the call <strong>drops</strong>: the couple loses{" "}
                  {call.missConnectionCost} Connection, afinque breaks, and the phrase is no longer
                  clean. You can always <strong>cover</strong> a call instead—discard a Recovery
                  card from your hand at any point in your dance step and the call is cleared with
                  no Connection lost.
                </p>
              </>
            ),
          },
          {
            id: "rules-afinque",
            label: "Afinque",
            heading: "Keep the afinque going",
            body: (
              <>
                <p>
                  Afinque is one shared number: the calls the two of you have answered in a row,
                  either player’s. Each answer adds a link, and the link pays extra Style on that
                  answer.
                </p>
                <div
                  className="rules-afinque-table"
                  role="list"
                  aria-label="Extra Style per afinque link"
                >
                  {call.afinqueBonus.map((bonus, index) => (
                    <span key={index} role="listitem">
                      <strong>
                        {index + 1} {index === 0 ? "link" : "links"}
                      </strong>
                      +{bonus} Style
                    </span>
                  ))}
                </div>
                <p>
                  {call.afinqueBonus.length} links is the most it holds. It breaks to zero on a
                  dropped call, a covered call, a stumble, or an 8-count with no Move in it
                  {call.resetAfinqueAtPhraseEnd ? ", and it resets at every phrase ending" : ""}.
                  Claiming a song bonus keeps your links if you danced a Move and answered any call
                  you received.
                </p>
              </>
            ),
          },
        ]
      : []),
    {
      id: "rules-ladder",
      label: "The ladder",
      heading: "Every 8-count lands somewhere",
      body: (
        <>
          <p>
            However it goes, your 8-count ends on one rung. Rungs score nothing by themselves—they
            are the record of how the dance is going, and the phrase strip and the recap are built
            from them.
          </p>
          <dl className="rules-ladder">
            {ladder.map((step) => (
              <div key={step.rung}>
                <dt>{step.rung}</dt>
                <dd>{step.meaning}</dd>
              </div>
            ))}
          </dl>
          <p className="rules-legend">
            Where more than one could fit, they are checked in this order:{" "}
            {precedence.map((step) => step.rung.toLowerCase()).join(", ")}. A Clean rung is about
            one 8-count; the Clean phrase bonus is a separate, phrase-wide test.
          </p>
        </>
      ),
    },
    {
      id: "rules-song",
      label: "Song",
      heading: "Follow the song",
      body: (
        <>
          <p>
            Llorarás is two phrases of {phraseLength} 8-counts: the Cuerpo, then the Montuno. Each
            song moment has a visible condition such as changing Position or playing a Flourish
            {call ? ", and a starred call the music is already asking for" : ""}.
          </p>
          <p>At the end of each phrase, clear the floor and score:</p>
          <ul>
            <li>
              {call ? "No stumbles and no dropped call" : "No stumbles"}: +{phraseBonuses.clean}{" "}
              Style
            </li>
            <li>
              Variety: +{phraseBonuses.varietyPerExtraPosition} Style for each Position danced from
              beyond the first
            </li>
            <li>Both partners flourished: +{phraseBonuses.sharedFlair} Style</li>
            <li>Pose on the final 8-count: +{phraseBonuses.poseFinish} Style</li>
          </ul>
        </>
      ),
    },
    {
      id: "rules-lessons",
      label: "Lessons",
      heading: "Grow your decks",
      body: (
        <>
          <div className="rules-costs" aria-label="Lesson costs">
            <span>
              Beginner <strong>${lessonCosts.beginner}</strong>
            </span>
            <span>
              Intermediate <strong>${lessonCosts.intermediate}</strong>
            </span>
            <span>
              Advanced <strong>${lessonCosts.advanced}</strong>
            </span>
          </div>
          <p>
            Beginner cards are always available. Intermediate cards come from a face-up market.
            Advanced lessons open when the Montuno begins. Only one Intermediate or Advanced private
            lesson may be bought per Lead-and-Follow round; Beginner group lessons are unlimited.
          </p>
          {privateLessonsToTop ? (
            <p>
              A private lesson lands on top of your draw pile—you just learned it, so you dance it
              next. Beginner group classes and anything you learn from your partner go to your
              discard pile.
            </p>
          ) : null}
          <p>
            Once per phrase, you may also learn a free copy of a Move your partner played earlier in
            that phrase.
            {privateLessonsToTop ? "" : " Every learned card enters your discard pile."}
          </p>
        </>
      ),
    },
    {
      id: "rules-partner",
      label: "Partner",
      heading: "Dance, don’t quarterback",
      body: (
        <>
          <p>
            Hands are private. Do not name, describe, or count your cards. You may talk about
            general intent—“let’s get to Closed”—and reveal one card from your hand as a signal on
            your turn.
            {call ? " A call is public: both of you can see what was asked for." : ""}
          </p>
          <p>
            <strong>Playing with Coco?</strong> Your bot partner has a private hand and plays
            automatically. Use calls to coordinate. Card signals are for games with another person.
            Skip ahead finishes Coco’s turn immediately.
          </p>
          <p>
            The digital <strong>Reset turn</strong> control restores the current turn to its
            beginning before it is handed to your partner.
          </p>
        </>
      ),
    },
    {
      id: "rules-scoring",
      label: "Finish",
      heading: "Finish the dance",
      body: (
        <>
          <p className="rules-equation">Final score = Style + remaining Connection</p>
          <div className="rules-ratings" aria-label="Performance ratings">
            {[...ratings]
              .sort((left, right) => left.minimum - right.minimum)
              .map((rating, index, sorted) => {
                const next = sorted[index + 1];
                return (
                  <span key={rating.name}>
                    <strong>
                      {rating.minimum}
                      {next ? `–${next.minimum - 1}` : "+"}
                    </strong>
                    {rating.name}
                  </span>
                );
              })}
          </div>
        </>
      ),
    },
  ];

  return (
    <dialog
      ref={dialogRef}
      className="rules-dialog"
      aria-labelledby="rules-title"
      aria-describedby="rules-introduction"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <article className="rules-sheet">
        <header className="rules-header">
          <div>
            <small>Clave rulebook</small>
            <h2 id="rules-title">How to dance the song</h2>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close game rules">
            ×
          </button>
        </header>

        <div className="rules-body">
          <p className="rules-introduction" id="rules-introduction">
            Two players—Lead and Follow—cooperate through one salsa song. Build Style, protect your
            shared Connection, and finish all {songLength} 8-counts together.
          </p>

          <div className="rules-at-a-glance" aria-label="Game at a glance">
            <span>
              <strong>{songLength}</strong>
              8-counts
            </span>
            <span>
              <strong>{startingConnection}</strong>
              starting Connection
            </span>
            <span>
              <strong>{handSize}</strong>
              cards in hand
            </span>
            <span>
              <strong>Move → Position → Flourish</strong>
              normal play order
            </span>
          </div>

          {level && (
            <p className="rules-level">
              <strong>
                {view ? "This dance" : "Your next dance"} · {level.name}
              </strong>{" "}
              {level.description}
            </p>
          )}

          <nav className="rules-nav" aria-label="Rulebook sections">
            {sections.map((entry) => (
              <button
                type="button"
                key={entry.id}
                onClick={() =>
                  dialogRef.current?.querySelector<HTMLElement>(`#${entry.id}`)?.scrollIntoView({
                    block: "start",
                  })
                }
              >
                {entry.label}
              </button>
            ))}
          </nav>

          {sections.map((entry, index) => (
            <section id={entry.id} key={entry.id}>
              <span className="rules-section-number">{String(index + 1).padStart(2, "0")}</span>
              <div>
                <h3>{entry.heading}</h3>
                {entry.body}
              </div>
            </section>
          ))}
        </div>

        <footer className="rules-footer">
          <span>Ready?</span>
          <button type="button" className="button gold" onClick={onClose}>
            Return to the dance
          </button>
        </footer>
      </article>
    </dialog>
  );
}

export function RulesProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ section: string | null } | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const openRules = useCallback((section?: string) => {
    returnFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen({ section: section ?? null });
  }, []);

  const closeRules = useCallback(() => {
    setOpen(null);
    window.requestAnimationFrame(() => returnFocus.current?.focus());
  }, []);

  const value = useMemo(() => ({ openRules, rulesOpen: Boolean(open) }), [openRules, open]);
  return (
    <RulesContext.Provider value={value}>
      {children}
      {open && <RulesDialog onClose={closeRules} section={open.section} />}
    </RulesContext.Provider>
  );
}

/** Opens the rulebook, optionally at one section. Throws outside the provider. */
export function useRules(): RulesContextValue {
  const rules = useContext(RulesContext);
  if (!rules) throw new Error("useRules must be used inside RulesProvider.");
  return rules;
}

export function RulesButton({ compact = false }: { compact?: boolean }) {
  const { openRules } = useRules();
  return (
    <button
      type="button"
      className={`rules-button ${compact ? "compact" : ""}`}
      onClick={() => openRules()}
      aria-haspopup="dialog"
      aria-label="How to play"
    >
      <span aria-hidden="true">?</span>
      <span>How to play</span>
    </button>
  );
}
