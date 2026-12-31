import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { DanceCard as DanceCardDefinition } from "@clave/content";
import type { CardView, GameAction, PlayerSnapshot, Role } from "@clave/engine";
import { rungLabel } from "../rungs.js";
import { eventsBetween, type SnapshotEvent } from "../snapshot-events.js";
import type { ScorePartner } from "../best-score.js";
import type { CocoNotes } from "../coco-notes.js";
import { BotTurn } from "./BotTurn.js";
import { useAppStore, type GameMode, type PartnerPresence } from "../store.js";
import {
  NO_INTENT,
  callHandoff,
  callMadeNote,
  positionStyle,
  readDanceStep,
  type CallStanding,
  type DanceTelling,
  type HandOffer,
  type TurnIntent,
} from "../turn-intent.js";
import { AnswerHint, DealGuide, Landing, PhraseGoals } from "./TableGuide.js";
import { AfinqueMeter } from "./AfinqueMeter.js";
import { CallBanner } from "./CallBanner.js";
import { CallPickerTrigger, CallSheet } from "./CallPicker.js";
import { LatestNotes, NotesButton } from "./CocoNotes.js";
import { DanceCard } from "./DanceCard.js";
import { DancerDemo } from "./DancerDemo.js";
import { MusicButton } from "./MusicPlayer.js";
import { PhraseHistory, comboSummary } from "./PhraseHistory.js";
import { RulesButton } from "./RulesDialog.js";
import { SnapshotCues } from "./SnapshotCues.js";
import { SongRecap } from "./SongRecap.js";
import { SoundEffectsButton, useSoundEffects, type SoundEffect } from "./SoundEffects.js";

const roleName = (role: Role) => (role === "lead" ? "Lead" : "Follow");
type InspectableCard = CardView | DanceCardDefinition;
type LessonBuyAction = Extract<GameAction, { type: "BUY_LESSON" }>;
type CleanupAction = Extract<GameAction, { type: "END_LESSON" }>;
type RoomCopyStatus = "idle" | "copied" | "failed";

interface CardInspectionOrigin {
  element: HTMLElement;
  rect: { left: number; top: number; width: number; height: number };
}

interface CardInspection {
  card: InspectableCard;
  origin: CardInspectionOrigin | null;
  /** The market row a lesson card was opened from, so the enlarged card can offer it. */
  lessonSource?: LessonBuyAction["source"] | undefined;
}

interface InspectorAction {
  label: string;
  primary: boolean;
  /** Receives the enlarged card element, the origin for any card flight. */
  run: (enlargedCard: HTMLElement | null) => void;
}

interface LessonFlight {
  key: number;
  card: DanceCardDefinition;
  source: LessonBuyAction["source"];
  startingSequence: number;
  from: { left: number; top: number; width: number; height: number };
  deltaX: number;
  deltaY: number;
  midpointX: number;
  midpointY: number;
  scale: number;
  flying: boolean;
}

interface CleanupFlightCard {
  card: CardView;
  from: { left: number; top: number; width: number; height: number };
  deltaX: number;
  deltaY: number;
  midpointX: number;
  midpointY: number;
  scale: number;
  delay: number;
}

interface CleanupFlight {
  key: number;
  startingSequence: number;
  cards: CleanupFlightCard[];
  flying: boolean;
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const previousFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.readOnly = true;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.pointerEvents = "none";
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  previousFocus?.focus();
  if (!copied) throw new Error("The browser did not copy the room code.");
}

/** What a screen reader hears when the turn or step changes. */
function turnAnnouncement(view: PlayerSnapshot): string {
  if (view.status !== "playing") return "";
  if (view.activeRole !== view.viewerRole) return `${roleName(view.activeRole)}’s 8-count.`;
  if (view.phase === "lesson") return "Your lesson step: learn a card, or finish your turn.";
  const song = view.currentSong;
  return song ? `Your 8-count: ${song.title}. ${song.description}.` : "Your 8-count.";
}

/** Whether the viewer is the one the game is waiting on. */
function viewersTurn(view: PlayerSnapshot | null): boolean {
  if (!view) return false;
  if (view.status === "setup") return view.setupRole === view.viewerRole;
  return view.status === "playing" && view.activeRole === view.viewerRole;
}

/**
 * The sound a tap makes on the device that taps it. Null where the moment it starts is one
 * the snapshot differ cues on both devices instead (SnapshotCues), so nothing plays twice.
 */
function soundForAction(action: GameAction): SoundEffect | null {
  switch (action.type) {
    case "MULLIGAN":
    case "END_LESSON":
      return "discard";
    case "PLAY_MOVE":
    case "PLAY_OPEN":
      return "card-move";
    // The hold is a Position landing on the floor, the same as a transition.
    case "TRANSITION":
    case "ADJUST":
      return "card-position";
    case "PLAY_FLOURISH":
      return "card-flourish";
    // The 8-count ending. Whatever it resolved — a call, an answer, a drop — the differ
    // lays over the top of it, so this stays the plain sound of a step closing.
    case "END_DANCE":
      return "turn";
    case "BUY_LESSON":
    case "LEARN_FROM_PARTNER":
      return "lesson";
    case "STUMBLE":
      return "stumble";
    case "CONFIRM_HAND":
      return "turn";
    case "SIGNAL_CARD":
      return "card-select";
    // The save, not the card: the differ plays "cover" for it on both devices.
    case "COVER_CALL":
      return null;
    case "CLEAR_SIGNAL":
    case "UNDO_TURN":
      return "undo";
  }
}

/** What moved on the scoreboard between two snapshots the same viewer saw. */
interface ScoreChange {
  key: number;
  connection: number;
  style: number;
  money: number;
  announcement: string;
}

/** One moment of a kind out of a step's events, narrowed. */
function momentOf<K extends SnapshotEvent["kind"]>(
  events: readonly SnapshotEvent[],
  kind: K,
): Extract<SnapshotEvent, { kind: K }> | null {
  return (
    events.find((event): event is Extract<SnapshotEvent, { kind: K }> => event.kind === kind) ??
    null
  );
}

/**
 * The HUD's reading of a step: the couple's shared score, the viewer's own practice money,
 * and the engine's own sentences for why. The differ already leaves a reset turn and a
 * resumed dance eventless, so the scoreboard never flashes at a rewind.
 */
function scoreChange(events: readonly SnapshotEvent[]): ScoreChange | null {
  const score = momentOf(events, "score");
  const money = momentOf(events, "practice-money");
  const at = score ?? money;
  if (!at) return null;
  const said = (label: string, value: number) =>
    value ? `${label} ${value > 0 ? "up" : "down"} ${Math.abs(value)}.` : "";
  return {
    key: at.sequence,
    connection: score?.connection ?? 0,
    style: score?.style ?? 0,
    money: money?.money ?? 0,
    announcement: [
      said("Style", score?.style ?? 0),
      said("Connection", score?.connection ?? 0),
      said("Your practice money", money?.money ?? 0),
      ...(score?.causes ?? []),
    ]
      .filter(Boolean)
      .join(" "),
  };
}

function HudDelta({ value, changeKey }: { value: number; changeKey: number }) {
  if (!value) return null;
  return (
    <b key={changeKey} className={`hud-delta ${value > 0 ? "up" : "down"}`} aria-hidden="true">
      {value > 0 ? `+${value}` : `−${Math.abs(value)}`}
    </b>
  );
}

function Hud({
  view,
  change,
  inert,
}: {
  view: PlayerSnapshot;
  change: ScoreChange | null;
  inert: boolean;
}) {
  return (
    <div className="hud" role="group" aria-label="Game score" inert={inert}>
      <div className="hud-stat connection">
        <small>Connection</small>
        <strong>{view.shared.connection}</strong>
        <span>/{view.rules.maximumConnection}</span>
        {change && <HudDelta value={change.connection} changeKey={change.key} />}
      </div>
      <div className="connection-meter" aria-hidden="true">
        {Array.from({ length: view.rules.maximumConnection }, (_, index) => (
          <i key={index} className={index < view.shared.connection ? "filled" : ""} />
        ))}
      </div>
      <div className="hud-stat">
        <small>Style</small>
        <strong>{view.shared.style}</strong>
        {change && <HudDelta value={change.style} changeKey={change.key} />}
      </div>
      <AfinqueMeter view={view} />
      <div className="hud-stat">
        <small>Your practice</small>
        <strong>${view.self.money}</strong>
        {change && <HudDelta value={change.money} changeKey={change.key} />}
      </div>
      <div className="hud-stat phrase">
        <small>Phrase {view.phrase.number}</small>
        <strong>
          {view.phrase.count}
          <span>/{view.rules.phraseLength}</span>
        </strong>
      </div>
      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {change?.announcement ?? ""}
      </p>
    </div>
  );
}

function SongMoment({ view }: { view: PlayerSnapshot }) {
  if (!view.currentSong)
    return (
      <div className="song-card waiting">
        <div>
          <small>Before the song</small>
          <h3>Opening hands</h3>
          <p>Look for a matching Position and Move.</p>
        </div>
        <div className="song-audio-controls" role="group" aria-label="Audio controls">
          <MusicButton compact />
          <SoundEffectsButton compact />
        </div>
      </div>
    );
  const bonusReady = view.phase === "dance" && view.turn.moveCardId && view.turn.songBonus;
  const landed =
    view.phase === "lesson"
      ? [
          view.turn.bonusStyle ? `+${view.turn.bonusStyle} Style` : null,
          view.turn.bonusConnection ? `+${view.turn.bonusConnection} Connection` : null,
        ].filter(Boolean)
      : [];
  return (
    <div className={`song-card ${view.currentSong.section.toLowerCase()}`}>
      <div className="song-count">
        <span>{String(view.currentSong.number).padStart(2, "0")}</span>
        <small>of {view.rules.songLength}</small>
      </div>
      <div>
        <small>
          {view.currentSong.section} · {view.currentSong.moment}
          {bonusReady && <b className="bonus-ready">✓ Bonus ready</b>}
        </small>
        <h3>{view.currentSong.title}</h3>
        <p>
          {landed.length > 0 && <b className="song-landed">Landed · {landed.join(" · ")}</b>}
          {view.currentSong.description}
        </p>
      </div>
      <div className="song-audio-controls" role="group" aria-label="Audio controls">
        <MusicButton compact />
        <SoundEffectsButton compact />
      </div>
    </div>
  );
}

function TableCard({
  label,
  children,
  staged = false,
}: {
  label: string;
  children: React.ReactNode;
  staged?: boolean;
}) {
  return (
    <div
      className={`table-slot ${staged ? "staged-slot" : ""}`}
      data-slot={label.toLowerCase().replaceAll(" ", "-")}
    >
      <span>{staged ? `${label} · staged` : label}</span>
      {children || <div className="empty-slot">—</div>}
      {staged && <small className="staged-note">Waiting for Move</small>}
    </div>
  );
}

function DanceTable({
  view,
  onInspect,
  stagedPosition,
  floorHint,
  acceptsDrop,
  dragOver,
  onDragOverChange,
  onCardDrop,
  onOpenDancerDemo,
}: {
  view: PlayerSnapshot;
  onInspect: (card: InspectableCard) => void;
  stagedPosition: CardView | null;
  floorHint: string;
  acceptsDrop: boolean;
  dragOver: boolean;
  onDragOverChange: (over: boolean) => void;
  onCardDrop: (instanceId: string) => void;
  onOpenDancerDemo: () => void;
}) {
  const justPlayedMove = view.turn.moveCardId !== null ? view.table.move : null;
  return (
    <section
      className={`dance-table ${acceptsDrop ? "accepts-card-drop" : ""} ${dragOver ? "drag-over" : ""}`}
      aria-label="Current dance state and card drop area"
      onDragEnter={(event) => {
        if (!acceptsDrop) return;
        event.preventDefault();
        onDragOverChange(true);
      }}
      onDragOver={(event) => {
        if (!acceptsDrop) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        onDragOverChange(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        onDragOverChange(false);
      }}
      onDrop={(event) => {
        if (!acceptsDrop) return;
        event.preventDefault();
        const instanceId =
          event.dataTransfer.getData("application/x-clave-card") ||
          event.dataTransfer.getData("text/plain");
        onDragOverChange(false);
        if (instanceId) onCardDrop(instanceId);
      }}
    >
      <div className="table-heading">
        <div className="floor-title">
          <span>On the floor</span>
          {justPlayedMove && (
            <strong className="just-played-card" role="status">
              Just played: {justPlayedMove.card.name}
            </strong>
          )}
        </div>
        <div className="floor-heading-tools">
          <small className={acceptsDrop ? "floor-drop-hint" : ""}>{floorHint}</small>
          <button type="button" className="watch-dancers" onClick={onOpenDancerDemo}>
            Watch dancers
          </button>
        </div>
      </div>
      <div className="table-cards">
        <TableCard label="Move">
          {view.table.move ? (
            <DanceCard
              value={view.table.move}
              compact
              fullArtwork
              onInspect={() => onInspect(view.table.move!)}
            />
          ) : null}
        </TableCard>
        <div className="table-connector" aria-hidden="true">
          →
        </div>
        <TableCard label="Position" staged={Boolean(stagedPosition)}>
          {view.table.position || stagedPosition ? (
            <DanceCard
              value={view.table.position ?? stagedPosition!}
              compact
              fullArtwork
              onInspect={() => onInspect(view.table.position ?? stagedPosition!)}
            />
          ) : null}
        </TableCard>
        <div className="table-connector flourish-link" aria-hidden="true">
          →
        </div>
        <TableCard label="Flourish">
          {view.table.flourish ? (
            <DanceCard
              value={view.table.flourish}
              compact
              fullArtwork
              onInspect={() => onInspect(view.table.flourish!)}
            />
          ) : null}
        </TableCard>
      </div>
      {view.signal && view.signal.role !== view.viewerRole && (
        <div className="partner-signal">
          <div>
            <small>Your partner signals</small>
            <strong>{view.signal.card.card.name}</strong>
          </div>
          <span>{view.signal.card.card.type}</span>
        </div>
      )}
    </section>
  );
}

function Market({
  view,
  onInspect,
  onBuyLesson,
  onLessonDragStart,
  onLessonDragEnd,
  draggingLessonKey,
  pendingLesson,
}: {
  view: PlayerSnapshot;
  onInspect: (
    card: InspectableCard,
    source: HTMLElement,
    lessonSource: LessonBuyAction["source"],
  ) => void;
  onBuyLesson: (
    card: DanceCardDefinition,
    action: LessonBuyAction,
    sourceButton: HTMLButtonElement,
  ) => void;
  onLessonDragStart: (
    card: DanceCardDefinition,
    action: LessonBuyAction,
    event: React.DragEvent<HTMLElement>,
  ) => void;
  onLessonDragEnd: () => void;
  draggingLessonKey: string | null;
  pendingLesson: { source: LessonBuyAction["source"]; cardId: string } | null;
}) {
  const buys = view.legalActions.filter(
    (action): action is Extract<GameAction, { type: "BUY_LESSON" }> => action.type === "BUY_LESSON",
  );
  const findBuy = (source: "beginner" | "intermediate" | "advanced", cardId: string) =>
    buys.find((action) => action.source === source && action.cardId === cardId);
  const section = (
    title: string,
    source: "beginner" | "intermediate" | "advanced",
    cards: typeof view.market.beginner,
    cost: number,
  ) => (
    <div className="market-section">
      <div className="market-title">
        <strong>{title}</strong>
        <span>${cost}</span>
      </div>
      {/* Where the money sends the card, against this game's own rule for the row. */}
      {view.rules.lessonToDrawTop?.[source] && (
        <small className="market-destination">
          Private lesson · goes on top of your draw pile, so you dance it next turn
        </small>
      )}
      <div className="market-row">
        {cards.map((card, index) => {
          const buy = findBuy(source, card.id);
          const purchasePending =
            pendingLesson?.source === source && pendingLesson.cardId === card.id;
          const draggable = Boolean(buy && !pendingLesson);
          const lessonKey = `${source}:${card.id}`;
          return (
            <DanceCard
              key={`${source}-${card.id}-${index}`}
              value={card}
              compact
              disabled={!buy || Boolean(pendingLesson)}
              actionLabel={purchasePending ? "Learning…" : `Learn · $${cost}`}
              onAction={buy ? (event) => onBuyLesson(card, buy, event.currentTarget) : undefined}
              onInspect={(element) => onInspect(card, element, source)}
              draggable={draggable}
              dragging={draggingLessonKey === lessonKey}
              onDragStart={
                buy && draggable ? (event) => onLessonDragStart(card, buy, event) : undefined
              }
              onDragEnd={draggable ? onLessonDragEnd : undefined}
            />
          );
        })}
        {cards.length === 0 && <p className="market-empty">Opens in the montuno</p>}
      </div>
    </div>
  );
  return (
    <details className="market" open={view.phase === "lesson" && viewersTurn(view)}>
      <summary>
        <span>Lessons</span>
        <small>
          {view.market.privateLessonAvailable
            ? "Teacher available"
            : "Private lesson taken this round"}
        </small>
      </summary>
      {section(
        "Beginner supply",
        "beginner",
        view.market.beginner,
        view.rules.lessonCosts.beginner,
      )}
      {section(
        `Intermediate · ${view.market.intermediateDeckCount} in deck`,
        "intermediate",
        view.market.intermediate,
        view.rules.lessonCosts.intermediate,
      )}
      {section(
        `Advanced · ${view.market.advancedDeckCount} in deck`,
        "advanced",
        view.market.advanced,
        view.rules.lessonCosts.advanced,
      )}
    </details>
  );
}

/** The header chip: where the game is saved, or how the room and the partner are doing. */
function connectionStatus(
  mode: GameMode | null,
  connection: "offline" | "connecting" | "connected" | "reconnecting",
  partner: PartnerPresence | null,
): { state: string; long: string; short: string } {
  if (mode !== "online") return { state: "local", long: "Saved on device", short: "Saved" };
  if (connection === "connecting")
    return { state: "connecting", long: "Connecting…", short: "Connecting" };
  if (connection === "reconnecting")
    return { state: "reconnecting", long: "Reconnecting…", short: "Reconnecting" };
  if (connection === "offline") return { state: "offline", long: "Offline", short: "Offline" };
  if (partner === "away")
    return { state: "partner-away", long: "Partner away", short: "Partner away" };
  if (partner === "absent")
    return { state: "partner-absent", long: "Waiting for partner", short: "Waiting" };
  return partner === "connected"
    ? { state: "connected", long: "Partner here", short: "Partner here" }
    : { state: "connected", long: "Connected", short: "Online" };
}

function InvitePartner({ code }: { code: string }) {
  const [shareStatus, setShareStatus] = useState<"idle" | "copied" | "failed">("idle");
  const grouped = code.match(/.{1,4}/g)?.join(" ") ?? code;
  const link = `${location.origin}/#join=${code}`;
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({
          title: "Dance Clave with me",
          text: `Join my room: ${grouped}`,
          url: link,
        });
        return;
      }
      await copyText(link);
      setShareStatus("copied");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setShareStatus("failed");
    }
  };
  return (
    <section className="invite-partner" aria-labelledby="invite-partner-title">
      <div>
        <small id="invite-partner-title">Invite your partner</small>
        <strong className="invite-code">{grouped}</strong>
        <span>On their device: Two devices → Join with this code, or open your invite link.</span>
      </div>
      <button type="button" className="button gold" onClick={() => void share()}>
        {shareStatus === "copied"
          ? "Link copied"
          : shareStatus === "failed"
            ? "Copy failed · try again"
            : "Share invite link"}
      </button>
    </section>
  );
}

function TurnActions({
  view,
  dispatch,
  onCleanup,
  cleanupPending,
  telling,
  call,
  callSheetOpen,
  onOpenCallSheet,
  returnStagedPosition,
  invite,
  partnerAway,
  solo,
}: {
  view: PlayerSnapshot;
  dispatch: (action: GameAction) => void;
  onCleanup: (action: CleanupAction) => void;
  cleanupPending: boolean;
  telling: DanceTelling | null;
  call: CallStanding | null;
  callSheetOpen: boolean;
  onOpenCallSheet: () => void;
  returnStagedPosition: () => void;
  /** The room code to share while the partner's seat is still empty. */
  invite: string | null;
  /** The online partner's device has dropped away. */
  partnerAway: boolean;
  /** Whether Coco is the partner, with notes to keep on the table. */
  solo: boolean;
}) {
  const actions = view.legalActions;
  const byType = <T extends GameAction["type"]>(type: T) =>
    actions.filter((action): action is Extract<GameAction, { type: T }> => action.type === type);
  if (view.status === "setup") {
    const mulligan = byType("MULLIGAN")[0];
    const confirm = byType("CONFIRM_HAND")[0];
    if (!confirm)
      return (
        <div className={`turn-actions waiting-actions ${invite ? "with-invite" : ""}`}>
          {invite && <InvitePartner code={invite} />}
          <strong>
            {invite
              ? `Waiting for the ${roleName(view.setupRole)} to join`
              : partnerAway
                ? `${roleName(view.setupRole)} stepped away`
                : `Waiting for ${roleName(view.setupRole)}`}
          </strong>
          <span>
            {partnerAway ? "The dance resumes when they reconnect." : "Your hand stays private."}
          </span>
        </div>
      );
    return (
      <div className={`turn-actions ${invite ? "with-invite" : ""}`}>
        {invite && <InvitePartner code={invite} />}
        <div className="setup-heading">
          <small>Opening hand</small>
          <strong>{mulligan ? "Redraw or keep?" : "Ready to dance?"}</strong>
          <p>Keep your cards private. Tap any card to read it.</p>
        </div>
        <div className="button-row">
          {mulligan && (
            <button type="button" className="button gold" onClick={() => dispatch(mulligan)}>
              Mulligan once
            </button>
          )}
          <button
            type="button"
            className={mulligan ? "button outline" : "button gold"}
            onClick={() => dispatch(confirm)}
          >
            Keep this hand
          </button>
        </div>
      </div>
    );
  }
  if (view.activeRole !== view.viewerRole)
    // The standing call has its own band above the floor; this says who is dancing.
    return (
      <div className="turn-actions waiting-actions">
        <strong>{`${roleName(view.activeRole)} ${partnerAway ? "stepped away" : "is dancing"}`}</strong>
        <span>
          {partnerAway
            ? "The dance resumes when they reconnect."
            : "Watch the floor, not their hand."}
        </span>
      </div>
    );

  if (view.phase === "dance") {
    if (!telling) return null;
    const controls = telling.controls;
    const move = view.legalActions.find((a) => a.type === "PLAY_MOVE");
    const match =
      move && view.self.hand.find((entry) => entry.instanceId === move.moveInstanceId)?.card;
    const canDance = Boolean(move || telling.openingGuide);
    const advice = view.answerHint
      ? null
      : (telling.openingGuide ??
        (match?.type === "move"
          ? `Try ${match.name} from ${view.table.position?.card.name} for +${match.style + positionStyle(view.table.position?.card)} Style.`
          : telling.instruction));
    const hold = controls.kind === "return" ? controls.hold : null;
    const bonusNote =
      view.turn.moveCardId && view.turn.songBonus && !view.turn.ifEndedNow?.lost
        ? telling.picker?.options.length
          ? "End this 8-count without a new call"
          : "End this 8-count and go to lessons"
        : null;
    return (
      <div className="turn-actions">
        <div className="step-heading">
          <div aria-live="polite">
            <small>{roleName(view.viewerRole)} · Dance</small>
            <strong>{telling.heading}</strong>
            {advice && <span className="dance-step-note">{advice}</span>}
            <div className="step-hints" key={view.songIndex}>
              <AnswerHint view={view} />
              {solo && <LatestNotes view={view} />}
            </div>
            {telling.note && canDance && !view.answerHint && (
              <span className="step-note">{telling.note}</span>
            )}
          </div>
        </div>
        <div className="button-row wrap">
          {controls.kind === "return" ? (
            <>
              {hold && (
                <button
                  type="button"
                  className="button outline"
                  title={hold.note}
                  onClick={() => dispatch(hold.action)}
                >
                  {hold.label}
                </button>
              )}
              <button type="button" className="button outline" onClick={returnStagedPosition}>
                {controls.label}
              </button>
            </>
          ) : (
            controls.controls.map((control) => {
              if (control.kind === "end")
                return (
                  <Fragment key="end">
                    <button
                      type="button"
                      className={canDance || call?.price ? "button outline" : "button gold"}
                      aria-label={bonusNote ? control.label : undefined}
                      aria-describedby={bonusNote ? "claim-bonus-note" : undefined}
                      onClick={() => dispatch(control.action)}
                    >
                      <span>{control.label}</span>
                      {bonusNote && (
                        <small className="choice-note" id="claim-bonus-note">
                          {bonusNote}
                        </small>
                      )}
                      {view.turn.cardsPlayed === 0 &&
                        !call &&
                        (telling.quietNote ? (
                          <small className="skip-label">{telling.quietNote}</small>
                        ) : (
                          <small aria-hidden="true" className="skip-label">
                            Skip playing cards
                          </small>
                        ))}
                    </button>
                    {telling.picker && (view.table.position || !canDance) && (
                      <CallPickerTrigger
                        picker={telling.picker}
                        open={callSheetOpen}
                        onOpen={onOpenCallSheet}
                      />
                    )}
                    {call?.covers.map((cover) => {
                      // The note is read with the button, not only beside it: on the table it
                      // is printed for the eye only on a phone, but always for a screen reader.
                      const noteId = `cover-note-${cover.action.recoveryInstanceId}`;
                      return (
                        <span className="call-cover-control" key={cover.action.recoveryInstanceId}>
                          <button
                            type="button"
                            className="button outline call-cover"
                            aria-describedby={noteId}
                            title={cover.note}
                            onClick={() => dispatch(cover.action)}
                          >
                            {cover.label}
                          </button>
                          <small className="call-cover-note" id={noteId}>
                            {cover.note}
                          </small>
                        </span>
                      );
                    })}
                  </Fragment>
                );
              if (control.kind === "stumble")
                return (
                  <button
                    type="button"
                    className="button danger-outline"
                    key={control.action.recoveryInstanceId ?? "plain"}
                    title={control.note ?? undefined}
                    onClick={() => dispatch(control.action)}
                  >
                    {control.label}
                  </button>
                );
              return (
                <button
                  type="button"
                  className="text-button"
                  key="undo"
                  onClick={() => dispatch(control.action)}
                >
                  {control.label}
                </button>
              );
            })
          )}
        </div>
      </div>
    );
  }

  if (view.phase === "lesson") {
    const learn = byType("LEARN_FROM_PARTNER");
    const done = byType("END_LESSON")[0];
    const undo = byType("UNDO_TURN")[0];
    const made = callMadeNote(view);
    return (
      <div className="turn-actions">
        <div className="step-heading">
          <Landing view={view} />
          <div>
            <small>Take a lesson</small>
            <strong>Buy a lesson or save your money</strong>
            {made && <span className="call-made-note">{made}</span>}
            <span className="cleanup-note">Your whole remaining hand discards automatically.</span>
          </div>
        </div>
        {learn.length > 0 && (
          <div className="learn-partner">
            <small>Learn free from your partner</small>
            {learn.map((action) => (
              <button type="button" key={action.cardId} onClick={() => dispatch(action)}>
                {view.cardCatalog.find((card) => card.id === action.cardId)?.name ?? action.cardId}
              </button>
            ))}
          </div>
        )}
        <div className="button-row">
          <button
            type="button"
            className="button gold"
            disabled={!done || cleanupPending}
            onClick={() => done && onCleanup(done)}
          >
            {cleanupPending ? "Discarding hand…" : "Finish turn · discard hand"}
          </button>
          {undo && (
            <button type="button" className="text-button" onClick={() => dispatch(undo)}>
              Reset turn
            </button>
          )}
        </div>
      </div>
    );
  }
  return null;
}

function Hand({
  view,
  offers,
  staged,
  acceptsDrop,
  dispatch,
  onPlayCard,
  onInspect,
  draggingCardId,
  onCardDragStart,
  onCardDragEnd,
  discardTargetRef,
  discardReceiving,
  deckTargetRef,
  deckReceiving,
  acceptsLessonDrop,
  lessonDropOver,
  onLessonDragOverChange,
  onLessonDrop,
  onOpenDiscard,
}: {
  view: PlayerSnapshot;
  offers: readonly HandOffer[];
  staged: boolean;
  acceptsDrop: boolean;
  dispatch: (action: GameAction) => void;
  onPlayCard: (instanceId: string) => void;
  onInspect: (card: InspectableCard, source?: HTMLElement) => void;
  draggingCardId: string | null;
  onCardDragStart: (instanceId: string, event: React.DragEvent<HTMLElement>) => void;
  onCardDragEnd: () => void;
  discardTargetRef: React.RefObject<HTMLButtonElement | null>;
  discardReceiving: boolean;
  /** The draw-pile count: where a private lesson lands, so the flight can fly to it. */
  deckTargetRef: React.RefObject<HTMLSpanElement | null>;
  deckReceiving: boolean;
  acceptsLessonDrop: boolean;
  lessonDropOver: boolean;
  onLessonDragOverChange: (over: boolean) => void;
  onLessonDrop: (lessonKey: string) => void;
  onOpenDiscard: () => void;
}) {
  const isOwnTurn =
    view.activeRole === view.viewerRole ||
    (view.status === "setup" && view.setupRole === view.viewerRole);
  const offerFor = (instanceId: string) => offers.find((offer) => offer.instanceId === instanceId);
  const visibleHand = view.self.hand.filter((entry) => offerFor(entry.instanceId)?.inRow);
  return (
    <section className="hand-zone">
      <div className="hand-heading">
        <div>
          <small>{roleName(view.viewerRole)} hand</small>
          <strong>{visibleHand.length} cards</strong>
          {staged && <span>1 Position staged</span>}
          {acceptsDrop && (
            <span className="hand-play-hint">
              Tap art for details{offers.some((o) => o.signal) && " · Signal to show one card"}
            </span>
          )}
        </div>
        <div>
          <span ref={deckTargetRef} className={`deck-count ${deckReceiving ? "receiving" : ""}`}>
            Deck {view.self.drawCount}
          </span>
          <button
            type="button"
            ref={discardTargetRef}
            className={`discard-pile-target ${discardReceiving ? "receiving" : ""} ${acceptsLessonDrop ? "accepts-lesson-drop" : ""} ${lessonDropOver ? "lesson-drop-over" : ""}`}
            aria-label={
              acceptsLessonDrop
                ? "Drop lesson here to buy it"
                : `View discard pile, ${view.self.discardCount} cards`
            }
            aria-haspopup="dialog"
            onClick={onOpenDiscard}
            onDragEnter={(event) => {
              if (!acceptsLessonDrop) return;
              event.preventDefault();
              onLessonDragOverChange(true);
            }}
            onDragOver={(event) => {
              if (!acceptsLessonDrop) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              onLessonDragOverChange(true);
            }}
            onDragLeave={(event) => {
              if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
              onLessonDragOverChange(false);
            }}
            onDrop={(event) => {
              if (!acceptsLessonDrop) return;
              event.preventDefault();
              const lessonKey = event.dataTransfer.getData("application/x-clave-lesson");
              onLessonDragOverChange(false);
              if (lessonKey) onLessonDrop(lessonKey);
            }}
          >
            {acceptsLessonDrop
              ? lessonDropOver
                ? "Release to learn"
                : "Drop lesson here"
              : `Discard ${view.self.discardCount}`}
          </button>
        </div>
      </div>
      <div className="hand-scroll">
        {visibleHand.map((entry) => {
          const offer = offerFor(entry.instanceId);
          if (!offer) return null;
          const signal = offer.signal;
          return (
            <DanceCard
              key={entry.instanceId}
              value={entry}
              alternative={offer.drop.kind === "dispatch" && offer.drop.action.type === "ADJUST"}
              disabled={!isOwnTurn}
              actionLabel={offer.playLabel ?? undefined}
              unavailableReason={offer.sentence ?? undefined}
              onAction={offer.playLabel ? () => onPlayCard(entry.instanceId) : undefined}
              onSignal={signal ? () => dispatch(signal) : undefined}
              onInspect={(source) => onInspect(entry, source)}
              draggable={offer.draggable}
              dragging={draggingCardId === entry.instanceId}
              onDragStart={
                offer.draggable ? (event) => onCardDragStart(entry.instanceId, event) : undefined
              }
              onDragEnd={offer.draggable ? onCardDragEnd : undefined}
            />
          );
        })}
      </div>
    </section>
  );
}

function LessonCardFlight({
  flight,
  onComplete,
}: {
  flight: LessonFlight;
  onComplete: () => void;
}) {
  const style = {
    left: flight.from.left,
    top: flight.from.top,
    width: flight.from.width,
    height: flight.from.height,
    "--lesson-flight-x": `${flight.deltaX}px`,
    "--lesson-flight-y": `${flight.deltaY}px`,
    "--lesson-flight-mid-x": `${flight.midpointX}px`,
    "--lesson-flight-mid-y": `${flight.midpointY}px`,
    "--lesson-flight-scale": String(flight.scale),
  } as React.CSSProperties & Record<string, string | number>;

  return (
    <div
      className={`lesson-card-flight ${flight.flying ? "flying" : "waiting"}`}
      style={style}
      aria-hidden="true"
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) onComplete();
      }}
    >
      <DanceCard value={flight.card} compact />
    </div>
  );
}

function CleanupCardFlights({
  flight,
  onComplete,
}: {
  flight: CleanupFlight;
  onComplete: () => void;
}) {
  return flight.cards.map((entry, index) => {
    const style = {
      left: entry.from.left,
      top: entry.from.top,
      width: entry.from.width,
      height: entry.from.height,
      "--lesson-flight-x": `${entry.deltaX}px`,
      "--lesson-flight-y": `${entry.deltaY}px`,
      "--lesson-flight-mid-x": `${entry.midpointX}px`,
      "--lesson-flight-mid-y": `${entry.midpointY}px`,
      "--lesson-flight-scale": String(entry.scale),
      "--cleanup-flight-delay": `${entry.delay}ms`,
    } as React.CSSProperties & Record<string, string | number>;
    const isLast = index === flight.cards.length - 1;

    return (
      <div
        key={`${flight.key}-${entry.card.instanceId}`}
        className={`cleanup-card-flight ${flight.flying ? "flying" : "waiting"}`}
        style={style}
        aria-hidden="true"
        onAnimationEnd={(event) => {
          if (isLast && event.target === event.currentTarget) onComplete();
        }}
      >
        <DanceCard value={entry.card} />
      </div>
    );
  });
}

function GameLog({ view }: { view: PlayerSnapshot }) {
  return (
    <details className="game-log">
      <summary>
        Dance log <span>{view.log.length}</span>
      </summary>
      <ol>
        {[...view.log].reverse().map((entry, index) => (
          <li key={`${entry.sequence}-${index}`} data-kind={entry.kind}>
            <span>{entry.sequence || "·"}</span>
            <p>{entry.message}</p>
          </li>
        ))}
      </ol>
    </details>
  );
}

function DiscardPileInspector({
  cards,
  role,
  covered,
  onInspect,
  onClose,
}: {
  cards: CardView[];
  role: Role;
  /** An enlarged card sits on top, so this dialog steps out of the tab order. */
  covered: boolean;
  onInspect: (card: CardView) => void;
  onClose: () => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  // Read during the first render: once this dialog commits, the table behind it turns inert
  // and the browser moves focus to the body.
  const [returnFocus] = useState(() => document.activeElement);
  const onCloseRef = useRef(onClose);

  onCloseRef.current = onClose;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector(".card-inspector")) {
        onCloseRef.current();
      }
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    closeButton.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
      if (returnFocus instanceof HTMLElement) returnFocus.focus();
    };
  }, [returnFocus]);

  return (
    <div
      className="discard-inspector"
      role="dialog"
      aria-modal="true"
      aria-labelledby="discard-inspector-title"
      inert={covered}
      onClick={onClose}
    >
      <section className="discard-inspector-panel" onClick={(event) => event.stopPropagation()}>
        <header className="discard-inspector-heading">
          <div>
            <small>Most recent first</small>
            <h2 id="discard-inspector-title">{roleName(role)} discard pile</h2>
            <span>{cards.length} cards</span>
          </div>
          <button ref={closeButton} type="button" className="inspector-close" onClick={onClose}>
            Close
          </button>
        </header>
        {cards.length > 0 ? (
          <div className="discard-card-grid">
            {[...cards].reverse().map((card) => (
              <DanceCard
                key={card.instanceId}
                value={card}
                compact
                onInspect={() => onInspect(card)}
              />
            ))}
          </div>
        ) : (
          <div className="discard-empty">
            <span aria-hidden="true">▱</span>
            <strong>No cards discarded yet</strong>
            <p>Cards you play, replace, or discard at cleanup will collect here.</p>
          </div>
        )}
      </section>
    </div>
  );
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), Math.max(low, high));

/** Whether a card could be flown to this box, or whether it sits past the fold. */
function inViewport(rect: DOMRect): boolean {
  return (
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < window.innerHeight &&
    rect.left < window.innerWidth
  );
}

function cardZoomTransform(
  source: { left: number; top: number; width: number; height: number },
  target: DOMRect,
): string {
  const scaleX = source.width / target.width;
  const scaleY = source.height / target.height;
  return `translate(${source.left - target.left}px, ${source.top - target.top}px) scale(${scaleX}, ${scaleY})`;
}

function CardInspector({
  inspection,
  actions,
  note,
  onClosed,
}: {
  inspection: CardInspection;
  actions: InspectorAction[];
  note: string | null;
  onClosed: () => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const onClosedRef = useRef(onClosed);
  const closeRequested = useRef(false);
  const [motionState, setMotionState] = useState<"opening" | "open" | "closing">("opening");

  onClosedRef.current = onClosed;

  const requestClose = useCallback(() => {
    if (closeRequested.current) return;
    closeRequested.current = true;
    setMotionState("closing");
  }, []);

  // Read during the first render, before the table behind the dialog turns inert.
  const [returnFocus] = useState(() => document.activeElement);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") requestClose();
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    closeButton.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
      if (returnFocus instanceof HTMLElement) returnFocus.focus();
    };
  }, [requestClose, returnFocus]);

  useLayoutEffect(() => {
    if (motionState === "open") return;

    const card = content.current?.querySelector<HTMLElement>(".dance-card");
    if (!card) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      if (motionState === "opening") setMotionState("open");
      else onClosedRef.current();
      return;
    }

    const target = card.getBoundingClientRect();
    const storedOrigin = inspection.origin?.rect;
    const liveOrigin = inspection.origin?.element.isConnected
      ? inspection.origin.element.getBoundingClientRect()
      : null;
    const origin = liveOrigin ?? storedOrigin;
    const fromHand = origin ? cardZoomTransform(origin, target) : "translateY(28px) scale(0.86)";
    const keyframes: Keyframe[] =
      motionState === "opening"
        ? [
            { transform: fromHand, opacity: 0.7, filter: "brightness(0.72)" },
            { transform: "none", opacity: 1, filter: "brightness(1)" },
          ]
        : [
            { transform: "none", opacity: 1, filter: "brightness(1)" },
            { transform: fromHand, opacity: 0.62, filter: "brightness(0.72)" },
          ];
    const animation = card.animate(keyframes, {
      duration: motionState === "opening" ? 340 : 260,
      easing:
        motionState === "opening"
          ? "cubic-bezier(0.16, 1, 0.3, 1)"
          : "cubic-bezier(0.4, 0, 0.8, 0.2)",
      fill: "both",
    });
    let cancelled = false;
    void animation.finished
      .then(() => {
        if (cancelled) return;
        if (motionState === "opening") setMotionState("open");
        else onClosedRef.current();
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      animation.cancel();
    };
  }, [inspection.origin, motionState]);

  return (
    <div
      className="card-inspector"
      data-motion-state={motionState}
      data-motion-origin={inspection.origin ? "hand" : "generic"}
      role="dialog"
      aria-modal="true"
      aria-labelledby="card-inspector-title"
      onClick={requestClose}
    >
      <div
        ref={content}
        className="card-inspector-content"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="inspector-hint" id="card-inspector-title">
          Card detail
        </span>
        <DanceCard value={inspection.card} detailed />
        {note && <p className="inspector-note">{note}</p>}
        <div className="inspector-actions">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className={`button ${action.primary ? "gold" : "outline"}`}
              onClick={() =>
                action.run(content.current?.querySelector<HTMLElement>(".dance-card") ?? null)
              }
            >
              {action.label}
            </button>
          ))}
          <button
            ref={closeButton}
            type="button"
            className="inspector-close"
            onClick={requestClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function SignalPeek({
  card,
  opener,
  onHide,
}: {
  card: CardView;
  opener: Element | null;
  onHide: () => void;
}) {
  const hideButton = useRef<HTMLButtonElement>(null);
  const [returnFocus] = useState(() => opener ?? document.activeElement);
  useEffect(() => {
    hideButton.current?.focus();
    return () => {
      if (returnFocus instanceof HTMLElement) returnFocus.focus();
    };
  }, [returnFocus]);
  return (
    <div
      className="signal-peek"
      role="dialog"
      aria-modal="true"
      aria-labelledby="signal-peek-title"
    >
      <small id="signal-peek-title">Show only this card to your partner</small>
      <DanceCard value={card} />
      <button ref={hideButton} type="button" className="button gold" onClick={onHide}>
        Hide it again
      </button>
    </div>
  );
}

function PassScreen({
  role,
  view,
  onReady,
}: {
  role: Role;
  view: PlayerSnapshot;
  onReady: () => void;
}) {
  // All public: the last 8-count, any phrase scoring it triggered, and the next song card.
  const lastCombo = view.status === "playing" ? view.danceHistory.at(-1) : undefined;
  const phraseResult = view.log.find(
    (entry) => entry.sequence === view.sequence && entry.kind === "score" && entry.role === null,
  );
  const nextSong = view.status === "playing" ? view.currentSong : null;
  // The call the player taking the screen has to answer: the reason this handoff matters.
  const handoff = view.status === "playing" ? callHandoff(view, role) : null;
  const readyButton = useRef<HTMLButtonElement>(null);
  useEffect(() => readyButton.current?.focus(), []);
  return (
    <div className="pass-screen" role="dialog" aria-modal="true" aria-labelledby="pass-title">
      <div className="pass-orbit" aria-hidden="true">
        <span>{role === "lead" ? "L" : "F"}</span>
      </div>
      <small>Keep the hand private</small>
      <h2 id="pass-title">
        Pass to the
        <br />
        <em>{roleName(role)}</em>
      </h2>
      {handoff ? (
        <section className="pass-call" aria-label="The call you have to answer">
          <small>{handoff.caller} called</small>
          <strong>{handoff.name}</strong>
          <p>{handoff.ask}</p>
          <span>Your answer · {handoff.reward}</span>
          {handoff.price && <b className="pass-call-price">{handoff.price}</b>}
        </section>
      ) : (
        <p>
          {view.status === "setup"
            ? role === "lead"
              ? "Check your opening hand, then hand the screen to the Follow."
              : "Check your opening hand. The Lead will play the first turn."
            : view.table.position
              ? `Start from ${view.table.position.card.name}. Match it with a Move.`
              : "Open the floor with a Position and a matching Move."}
        </p>
      )}
      <button ref={readyButton} type="button" className="button gold" onClick={onReady}>
        I’m the {roleName(role)}
      </button>
      {(lastCombo || nextSong) && (
        <dl className="pass-recap">
          {lastCombo && (
            <div>
              <dt>Last 8-count</dt>
              <dd>
                {comboSummary(lastCombo)} · {rungLabel(lastCombo.rung)}
              </dd>
            </div>
          )}
          {phraseResult && (
            <div className="pass-phrase">
              <dt>Phrase scored</dt>
              <dd>{phraseResult.message}</dd>
            </div>
          )}
          <div>
            <dt>Together</dt>
            <dd>
              Style {view.shared.style} · Connection {view.shared.connection}
            </dd>
          </div>
          {nextSong && (
            <div className="pass-next-song">
              <dt>
                Up next · {String(nextSong.number).padStart(2, "0")} of {view.rules.songLength}
              </dt>
              <dd>
                <strong>{nextSong.title}</strong> {nextSong.description}
              </dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}

function RatingLadder({ view }: { view: PlayerSnapshot }) {
  const score = view.finalScore ?? 0;
  const ladder = [...view.rules.ratings].sort((left, right) => left.minimum - right.minimum);
  const reached = ladder.reduce(
    (found, rating, index) => (score >= rating.minimum ? index : found),
    0,
  );
  const next = ladder[reached + 1];
  return (
    <section className="rating-ladder" aria-label="Performance ratings">
      <ol>
        {ladder.map((rating, index) => (
          <li
            key={rating.name}
            className={index === reached ? "reached" : index < reached ? "passed" : ""}
            aria-current={index === reached ? "true" : undefined}
          >
            <strong>{rating.minimum}+</strong>
            <span>{rating.name}</span>
          </li>
        ))}
      </ol>
      {next && (
        <p>
          {next.minimum - score} more {next.minimum - score === 1 ? "point" : "points"} reaches{" "}
          <em>{next.name}</em>.
        </p>
      )}
    </section>
  );
}

function Terminal({
  view,
  mode,
  partner,
  notes,
  inert,
  onInspect,
  onDanceAgain,
  onSwap,
  leave,
}: {
  view: PlayerSnapshot;
  mode: GameMode | null;
  partner: ScorePartner;
  notes: CocoNotes | null;
  inert: boolean;
  onInspect: (card: InspectableCard) => void;
  onDanceAgain: () => void;
  onSwap: () => void;
  leave: () => void;
}) {
  const won = view.status === "completed";
  const unresumable = view.status === "unresumable";
  const online = mode === "online";
  return (
    <main className="terminal-screen" inert={inert}>
      <div className="terminal-inner">
        {unresumable ? (
          <>
            <small>This dance can’t continue</small>
            <h2>The floor has changed</h2>
            <p>
              {`${view.terminalReason ?? "This saved dance cannot be read by the current release."} Nothing you did caused this; start a fresh dance.`}
            </p>
          </>
        ) : (
          <SongRecap view={view} partner={partner} notes={notes} />
        )}
        {won && <RatingLadder view={view} />}
        {view.danceHistory.length > 0 && (
          <div className="terminal-choreography">
            <PhraseHistory view={view} onInspect={onInspect} />
          </div>
        )}
        <div className="button-row">
          <button type="button" className="button gold" onClick={onDanceAgain}>
            {online ? "Create a new room" : "Dance again"}
          </button>
          {mode === "solo" && (
            <button type="button" className="button cream" onClick={onSwap}>
              Switch roles with Coco
            </button>
          )}
          <RulesButton />
          <button type="button" className="button outline" onClick={leave}>
            Back home
          </button>
        </div>
        {online && (
          <p className="terminal-hint">
            One of you creates the new room and shares its code; the other joins it from Home.
          </p>
        )}
      </div>
    </main>
  );
}

export function GameScreen() {
  const {
    snapshot: view,
    mode,
    passTo,
    onlineSeat,
    connection,
    partnerPresence,
    dispatch: dispatchAction,
    acceptPass: acceptPassAction,
    leaveGame,
    newHotseat,
    newSolo,
    createOnline,
    skill,
    notes,
  } = useAppStore();
  const { play: playSoundEffect } = useSoundEffects();
  const [inspection, setInspection] = useState<CardInspection | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [intent, setIntent] = useState<TurnIntent>(NO_INTENT);
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
  const [floorDragOver, setFloorDragOver] = useState(false);
  const [draggingLessonKey, setDraggingLessonKey] = useState<string | null>(null);
  const [lessonDropOver, setLessonDropOver] = useState(false);
  const [lessonFlight, setLessonFlight] = useState<LessonFlight | null>(null);
  const [cleanupFlight, setCleanupFlight] = useState<CleanupFlight | null>(null);
  const [dancerDemoOpen, setDancerDemoOpen] = useState(false);
  const [callSheetOpen, setCallSheetOpen] = useState(false);
  const [roomCopyStatus, setRoomCopyStatus] = useState<RoomCopyStatus>("idle");
  const [latestScoreChange, setLatestScoreChange] = useState<ScoreChange | null>(null);
  // The HUD reads the same differ the cue layer does, each keeping its own last snapshot.
  const lastScoredSnapshot = useRef<PlayerSnapshot | null>(null);
  const signalReturnFocus = useRef<Element | null>(null);
  const discardTargetRef = useRef<HTMLButtonElement>(null);
  const deckTargetRef = useRef<HTMLSpanElement>(null);
  // A control that commits its own step unmounts with it, and the browser drops focus to the
  // body: the step that replaces it takes the focus back, so the keyboard stays in the turn.
  const resumeFocus = useRef(false);
  const lessonDragRef = useRef<{
    key: string;
    card: DanceCardDefinition;
    action: LessonBuyAction;
    sourceCard: HTMLElement;
  } | null>(null);
  const lessonFlightKey = useRef(0);
  const cleanupFlightKey = useRef(0);
  const roomCopyReset = useRef<number | null>(null);
  const previousStatus = useRef(view?.status);
  const inspectCard = (
    card: InspectableCard,
    source?: HTMLElement,
    lessonSource?: LessonBuyAction["source"],
  ) => {
    const sourceRect = source?.getBoundingClientRect();
    setInspection({
      card,
      lessonSource,
      origin:
        source && sourceRect
          ? {
              element: source,
              rect: {
                left: sourceRect.left,
                top: sourceRect.top,
                width: sourceRect.width,
                height: sourceRect.height,
              },
            }
          : null,
    });
  };
  const dispatch = (action: GameAction) => {
    // The enlarged card closes as the reveal opens; return to its surviving hand card.
    if (action.type === "SIGNAL_CARD")
      signalReturnFocus.current = inspection?.origin?.element ?? document.activeElement;
    resumeFocus.current =
      document.activeElement instanceof HTMLElement &&
      document.activeElement.closest(".turn-actions, .call-sheet") !== null;
    const sound = soundForAction(action);
    if (sound) playSoundEffect(sound);
    dispatchAction(action);
  };
  const acceptPass = () => {
    playSoundEffect("turn");
    acceptPassAction();
  };
  const myTurn = viewersTurn(view);
  const wasMyTurn = useRef(myTurn);
  useEffect(() => {
    if (mode !== "online" && mode !== "solo") return;
    if (myTurn && !wasMyTurn.current) playSoundEffect("turn");
    wasMyTurn.current = myTurn;
    const baseTitle = document.title.replace(/^Your turn · /, "");
    document.title = myTurn ? `Your turn · ${baseTitle}` : baseTitle;
    return () => {
      document.title = baseTitle;
    };
  }, [mode, myTurn, playSoundEffect]);
  useEffect(() => {
    if (!view) return;
    const previous = lastScoredSnapshot.current;
    lastScoredSnapshot.current = view;
    // A hot-seat handoff re-reads the same step for the other player: clear the stale delta.
    if (previous?.viewerRole !== view.viewerRole) setLatestScoreChange(null);
    const events = previous ? eventsBetween(previous, view) : [];
    const change = scoreChange(events);
    if (change) setLatestScoreChange(change);
    // The song ending has a sound of its own when it ends on a pose — the cierre, played by
    // the cue layer. This is the chime for every other ending.
    if (
      previousStatus.current !== "completed" &&
      view.status === "completed" &&
      !momentOf(events, "cierre")
    )
      playSoundEffect("success");
    previousStatus.current = view.status;
  }, [playSoundEffect, view]);
  useEffect(() => {
    if (!resumeFocus.current) return;
    resumeFocus.current = false;
    // Only when nothing else claimed it: a pass screen or a dialog focuses its own control.
    if (document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>(".turn-actions .button-row button")?.focus();
  }, [view?.sequence, view?.phase, view?.viewerRole]);
  // The pass screen and the opening hand sit over a table that scrolls at short desktop
  // heights, and the page keeps whatever scroll they leave behind — on a 1280×720 screen the
  // HUD's labels started tucked under the sticky header. A dance step begins at the top.
  useEffect(() => {
    if (mode === "solo") window.scrollTo({ top: 0, behavior: "auto" });
  }, [mode, view?.gameId, view?.songIndex, view?.status]);
  const handedOver = useRef(false);
  useEffect(() => {
    if (passTo !== null || view?.status === "setup") {
      handedOver.current = true;
      return;
    }
    if (!handedOver.current) return;
    handedOver.current = false;
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [passTo, view?.status]);
  useEffect(() => {
    setDraggingCardId(null);
    setFloorDragOver(false);
    setDraggingLessonKey(null);
    setLessonDropOver(false);
    lessonDragRef.current = null;
    setDiscardOpen(false);
    setCallSheetOpen(false);
  }, [view?.sequence, view?.phase, view?.viewerRole, passTo]);
  useEffect(() => setLessonFlight(null), [view?.viewerRole, passTo]);
  useEffect(() => {
    setRoomCopyStatus("idle");
    if (roomCopyReset.current !== null) window.clearTimeout(roomCopyReset.current);
    return () => {
      if (roomCopyReset.current !== null) window.clearTimeout(roomCopyReset.current);
    };
  }, [onlineSeat?.code]);
  useEffect(() => {
    if (!lessonFlight || lessonFlight.flying || !view) return;
    if (view.sequence <= lessonFlight.startingSequence) return;
    const frame = window.requestAnimationFrame(() =>
      setLessonFlight((current) =>
        current?.key === lessonFlight.key ? { ...current, flying: true } : current,
      ),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [lessonFlight, view]);
  useEffect(() => {
    if (!lessonFlight || lessonFlight.flying) return;
    const timeout = window.setTimeout(
      () => setLessonFlight((current) => (current?.key === lessonFlight.key ? null : current)),
      5_000,
    );
    return () => window.clearTimeout(timeout);
  }, [lessonFlight]);
  useEffect(() => {
    if (!cleanupFlight || cleanupFlight.flying || !view) return;
    if (view.sequence <= cleanupFlight.startingSequence) return;
    const frame = window.requestAnimationFrame(() =>
      setCleanupFlight((current) =>
        current?.key === cleanupFlight.key ? { ...current, flying: true } : current,
      ),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [cleanupFlight, view]);
  useEffect(() => {
    if (!cleanupFlight || cleanupFlight.flying) return;
    const timeout = window.setTimeout(
      () => setCleanupFlight((current) => (current?.key === cleanupFlight.key ? null : current)),
      5_000,
    );
    return () => window.clearTimeout(timeout);
  }, [cleanupFlight]);
  const step = useMemo(
    () => (view ? readDanceStep(view, intent, { signals: mode !== "solo" }) : null),
    [intent, view, mode],
  );
  useEffect(() => {
    if (step && step.intent !== intent) setIntent(step.intent);
  }, [intent, step]);
  const clearSignal = step?.clearSignal;

  const playToFloor = (instanceId: string) => {
    if (!step) return;
    const drop = step.offers.find((offer) => offer.instanceId === instanceId)?.drop;
    if (!drop || drop.kind === "ignore") return;
    setIntent(drop.intent);
    if (drop.kind === "stage") playSoundEffect("card-position");
    else dispatch(drop.action);
  };

  const copyRoomCode = async () => {
    if (!onlineSeat) return;
    if (roomCopyReset.current !== null) window.clearTimeout(roomCopyReset.current);
    try {
      await copyText(onlineSeat.code);
      setRoomCopyStatus("copied");
    } catch {
      setRoomCopyStatus("failed");
    }
    roomCopyReset.current = window.setTimeout(() => {
      setRoomCopyStatus("idle");
      roomCopyReset.current = null;
    }, 2_400);
  };

  const buyLesson = (
    card: DanceCardDefinition,
    action: LessonBuyAction,
    sourceElement: HTMLElement,
  ) => {
    if (!view || lessonFlight) return;
    const sourceCard = sourceElement.closest<HTMLElement>(".dance-card");
    // A private lesson goes on top of the draw pile, so it flies to the deck, not the discard.
    const pile = view.rules.lessonToDrawTop?.[action.source]
      ? deckTargetRef.current
      : discardTargetRef.current;
    // On a phone scrolled to the market the pile can be off-screen: land on the rail instead.
    const target = [pile, document.querySelector<HTMLElement>(".hand-scroll")].find(
      (element) => element !== null && inViewport(element.getBoundingClientRect()),
    );
    if (!sourceCard || !target) {
      setInspection(null);
      dispatch(action);
      return;
    }

    const sourceRect = sourceCard.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    // A rail that only half shows has its middle past the fold: land on the screen's edge.
    const landing = {
      x: clamp(targetRect.left + targetRect.width / 2, 24, window.innerWidth - 24),
      y: clamp(targetRect.top + targetRect.height / 2, 24, window.innerHeight - 24),
    };
    const deltaX = landing.x - (sourceRect.left + sourceRect.width / 2);
    const deltaY = landing.y - (sourceRect.top + sourceRect.height / 2);
    const arcHeight = Math.min(90, Math.abs(deltaY) * 0.18 + 30);
    lessonFlightKey.current += 1;
    setLessonFlight({
      key: lessonFlightKey.current,
      card,
      source: action.source,
      startingSequence: view.sequence,
      from: {
        left: sourceRect.left,
        top: sourceRect.top,
        width: sourceRect.width,
        height: sourceRect.height,
      },
      deltaX,
      deltaY,
      midpointX: deltaX * 0.65,
      midpointY: deltaY * 0.55 - arcHeight,
      scale: Math.min(0.52, Math.max(0.28, targetRect.width / sourceRect.width)),
      flying: false,
    });
    setInspection(null);
    dispatch(action);
  };

  const beginLessonDrag = (
    card: DanceCardDefinition,
    action: LessonBuyAction,
    event: React.DragEvent<HTMLElement>,
  ) => {
    if (lessonFlight) {
      event.preventDefault();
      return;
    }
    const key = `${action.source}:${card.id}`;
    lessonDragRef.current = { key, card, action, sourceCard: event.currentTarget };
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-clave-lesson", key);
    event.dataTransfer.setData("text/plain", card.name);
    setDraggingLessonKey(key);
    setLessonDropOver(false);
    setInspection(null);
  };

  const endLessonDrag = () => {
    lessonDragRef.current = null;
    setDraggingLessonKey(null);
    setLessonDropOver(false);
  };

  const dropLesson = (lessonKey: string) => {
    const lesson = lessonDragRef.current;
    if (!lesson || lesson.key !== lessonKey) return;
    lessonDragRef.current = null;
    setDraggingLessonKey(null);
    setLessonDropOver(false);
    buyLesson(lesson.card, lesson.action, lesson.sourceCard);
  };

  const cleanupTurn = (action: CleanupAction) => {
    if (!view || cleanupFlight) return;
    const cards = [...view.self.hand];
    if (cards.length === 0) {
      dispatch(action);
      return;
    }

    const discardTarget = discardTargetRef.current;
    if (!discardTarget) {
      dispatch(action);
      return;
    }
    const cardElements = new Map(
      Array.from(
        document.querySelectorAll<HTMLElement>(".hand-scroll .dance-card[data-card-instance-id]"),
      ).map((element) => [element.dataset.cardInstanceId, element]),
    );
    const targetRect = discardTarget.getBoundingClientRect();
    const flightCards = cards.flatMap((card, index) => {
      const sourceCard = cardElements.get(card.instanceId);
      if (!sourceCard) return [];
      const sourceRect = sourceCard.getBoundingClientRect();
      const deltaX =
        targetRect.left + targetRect.width / 2 - (sourceRect.left + sourceRect.width / 2);
      const deltaY =
        targetRect.top + targetRect.height / 2 - (sourceRect.top + sourceRect.height / 2);
      const spread = index - (cards.length - 1) / 2;
      const arcHeight = Math.min(120, Math.abs(deltaY) * 0.2 + 42);
      return [
        {
          card,
          from: {
            left: sourceRect.left,
            top: sourceRect.top,
            width: sourceRect.width,
            height: sourceRect.height,
          },
          deltaX,
          deltaY,
          midpointX: deltaX * 0.62 + spread * 20,
          midpointY: deltaY * 0.5 - arcHeight - Math.abs(spread) * 6,
          scale: Math.min(0.42, Math.max(0.2, targetRect.width / sourceRect.width)),
          delay: index * 90,
        },
      ];
    });

    if (flightCards.length !== cards.length) {
      dispatch(action);
      return;
    }
    cleanupFlightKey.current += 1;
    setCleanupFlight({
      key: cleanupFlightKey.current,
      startingSequence: view.sequence,
      cards: flightCards,
      flying: false,
    });
    setInspection(null);
    dispatch(action);
  };

  const returnStagedPosition = () => {
    playSoundEffect("undo");
    setIntent(NO_INTENT);
  };

  /** What the enlarged card offers, read from the live snapshot so it never goes stale. */
  const inspectorControls = (
    current: CardInspection,
    view: PlayerSnapshot,
  ): { actions: InspectorAction[]; note: string | null } => {
    const closeThen = (run: () => void) => () => {
      setInspection(null);
      run();
    };
    if (!step) return { actions: [], note: null };
    if (current.lessonSource) {
      const source = current.lessonSource;
      const card = "card" in current.card ? current.card.card : current.card;
      const buy = view.legalActions.find(
        (action): action is LessonBuyAction =>
          action.type === "BUY_LESSON" && action.source === source && action.cardId === card.id,
      );
      if (!buy || lessonFlight) return { actions: [], note: step.lessonSentence(source, card.id) };
      return {
        actions: [
          {
            label: `Learn · $${view.rules.lessonCosts[source]}`,
            primary: true,
            run: (enlargedCard) => {
              if (enlargedCard) buyLesson(card, buy, enlargedCard);
              else closeThen(() => dispatch(buy))();
            },
          },
        ],
        note: null,
      };
    }

    const instanceId = "instanceId" in current.card ? current.card.instanceId : null;
    const offer = instanceId
      ? step.offers.find((entry) => entry.instanceId === instanceId)
      : undefined;
    if (!offer) return { actions: [], note: null };
    if (offer.stagedNote && step.telling?.controls.kind === "return")
      return {
        actions: [
          {
            label: step.telling.controls.label,
            primary: false,
            run: closeThen(returnStagedPosition),
          },
        ],
        note: offer.stagedNote,
      };

    const actions: InspectorAction[] = [];
    if (offer.playLabel)
      actions.push({
        label: offer.playLabel,
        primary: true,
        run: closeThen(() => playToFloor(offer.instanceId)),
      });
    if (offer.signal) {
      const signal = offer.signal;
      actions.push({
        label: "Signal to partner",
        primary: false,
        run: closeThen(() => dispatch(signal)),
      });
    }
    // A card that can be played carries what the play costs; one that cannot, why not.
    return { actions, note: offer.sentence ?? offer.playNote };
  };

  if (!view || !step)
    return (
      <main className="loading-table">
        <span className="brand-eyebrow">Clave</span>
        <h1>Finding the floor…</h1>
        <button type="button" className="text-button" onClick={leaveGame}>
          Back home
        </button>
      </main>
    );
  const terminal =
    view.status === "completed" || view.status === "lost" || view.status === "unresumable";
  // Which pile the lesson in flight is landing in, so the one that moves is the one that flashes.
  const lessonToDrawTop = Boolean(
    lessonFlight && view.rules.lessonToDrawTop?.[lessonFlight.source],
  );
  const status = connectionStatus(mode, connection, partnerPresence);
  const passScreenOpen = Boolean(passTo && mode === "hotseat" && !cleanupFlight);
  const signalPeekOpen = view.signal?.role === view.viewerRole && mode === "hotseat";
  // While a dialog is up, the table behind it leaves the tab order and the accessibility tree.
  const callPicker = step.telling?.picker ?? null;
  const callSheetUp = callSheetOpen && Boolean(callPicker && callPicker.options.length > 0);
  const overlayOpen =
    passScreenOpen ||
    signalPeekOpen ||
    Boolean(inspection) ||
    discardOpen ||
    dancerDemoOpen ||
    callSheetUp;

  const solo = mode === "solo";
  // The next dance keeps this one's level, and the Coco it was danced with.
  const level = view.rules.level?.id;

  return (
    <>
      {terminal ? (
        <Terminal
          view={view}
          mode={mode}
          partner={solo ? skill : null}
          notes={solo ? notes : null}
          inert={Boolean(inspection)}
          onInspect={inspectCard}
          onDanceAgain={() =>
            mode === "online"
              ? void createOnline(view.viewerRole, level)
              : solo
                ? newSolo(view.viewerRole, { level, skill })
                : newHotseat(level)
          }
          onSwap={() => newSolo(view.partner.role, { level, skill })}
          leave={leaveGame}
        />
      ) : (
        <main className="game">
          <header className="game-header" inert={overlayOpen}>
            <button
              type="button"
              className="mini-brand"
              onClick={leaveGame}
              aria-label="Return home"
            >
              Clave
            </button>
            {mode === "online" && onlineSeat ? (
              <>
                <button
                  type="button"
                  className={`room-code ${roomCopyStatus}`}
                  data-copy-state={roomCopyStatus}
                  onClick={() => void copyRoomCode()}
                  title="Copy room code"
                  aria-label={
                    roomCopyStatus === "copied"
                      ? `Room ${onlineSeat.code} copied to clipboard`
                      : roomCopyStatus === "failed"
                        ? `Room ${onlineSeat.code} could not be copied. Tap to try again`
                        : `Copy room code ${onlineSeat.code}`
                  }
                >
                  <small>
                    {roomCopyStatus === "copied"
                      ? "Copied!"
                      : roomCopyStatus === "failed"
                        ? "Copy failed · tap again"
                        : "Room · tap to copy"}
                  </small>
                  <strong>{onlineSeat.code}</strong>
                </button>
                <span
                  className="room-copy-announcement"
                  role="status"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  {roomCopyStatus === "copied"
                    ? `Room ${onlineSeat.code} copied to clipboard.`
                    : roomCopyStatus === "failed"
                      ? `Room ${onlineSeat.code} could not be copied. Tap to try again.`
                      : ""}
                </span>
              </>
            ) : (
              <span className="mode-label">
                {mode === "solo"
                  ? `You ${view.viewerRole} · Coco ${view.partner.role}s`
                  : `Pass & play · ${roleName(view.viewerRole)}`}
              </span>
            )}
            {solo && <NotesButton />}
            <RulesButton compact />
            <span
              className={`connection-status ${status.state}`}
              data-connection={mode === "online" ? connection : "local"}
              data-partner={
                mode === "online" && connection === "connected"
                  ? (partnerPresence ?? "unknown")
                  : undefined
              }
            >
              <span className="status-long">{status.long}</span>
              <span className="status-short" aria-hidden="true">
                {status.short}
              </span>
            </span>
          </header>
          {mode === "online" && connection !== "connected" && (
            <p className="reconnect-banner" role="status">
              {connection === "offline"
                ? "This seat is offline. Head home to reconnect or start a new room."
                : connection === "connecting"
                  ? "Connecting to your room…"
                  : "Reconnecting to your room… your moves will wait."}
            </p>
          )}
          <p className="visually-hidden" role="status" aria-live="polite">
            {turnAnnouncement(view)}
          </p>
          <Hud view={view} change={latestScoreChange} inert={overlayOpen} />
          <div className="game-grid" data-phase={view.phase} inert={overlayOpen}>
            <div className={`main-table ${step.call ? "with-call" : ""}`}>
              <SongMoment view={view} />
              {view.status === "setup" ? (
                <DealGuide view={view} onWatch={() => setDancerDemoOpen(true)} />
              ) : (
                <DanceTable
                  view={view}
                  onInspect={inspectCard}
                  stagedPosition={step.stagedPosition}
                  floorHint={step.floorHint}
                  acceptsDrop={step.acceptsDrop}
                  dragOver={floorDragOver}
                  onDragOverChange={setFloorDragOver}
                  onCardDrop={playToFloor}
                  onOpenDancerDemo={() => setDancerDemoOpen(true)}
                />
              )}
              {step.call && <CallBanner call={step.call} />}
              {mode === "solo" && !myTurn ? (
                <BotTurn view={view} paused={overlayOpen || Boolean(cleanupFlight)} />
              ) : (
                <TurnActions
                  view={view}
                  dispatch={dispatch}
                  onCleanup={cleanupTurn}
                  cleanupPending={Boolean(cleanupFlight)}
                  telling={step.telling}
                  call={step.call}
                  callSheetOpen={callSheetUp}
                  onOpenCallSheet={() => setCallSheetOpen(true)}
                  returnStagedPosition={returnStagedPosition}
                  invite={
                    mode === "online" && partnerPresence === "absent"
                      ? (onlineSeat?.code ?? null)
                      : null
                  }
                  partnerAway={mode === "online" && partnerPresence === "away"}
                  solo={solo}
                />
              )}
              <Hand
                view={view}
                offers={step.offers}
                staged={step.stagedPosition !== null}
                acceptsDrop={step.acceptsDrop}
                dispatch={dispatch}
                onPlayCard={playToFloor}
                onInspect={inspectCard}
                draggingCardId={draggingCardId}
                onCardDragStart={(instanceId, event) => {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("application/x-clave-card", instanceId);
                  event.dataTransfer.setData("text/plain", instanceId);
                  setDraggingCardId(instanceId);
                  setInspection(null);
                }}
                onCardDragEnd={() => {
                  setDraggingCardId(null);
                  setFloorDragOver(false);
                }}
                discardTargetRef={discardTargetRef}
                discardReceiving={Boolean(
                  (lessonFlight?.flying && !lessonToDrawTop) || cleanupFlight?.flying,
                )}
                deckTargetRef={deckTargetRef}
                deckReceiving={Boolean(lessonFlight?.flying && lessonToDrawTop)}
                acceptsLessonDrop={Boolean(draggingLessonKey)}
                lessonDropOver={lessonDropOver}
                onLessonDragOverChange={setLessonDropOver}
                onLessonDrop={dropLesson}
                onOpenDiscard={() => {
                  playSoundEffect("card-select");
                  setDiscardOpen(true);
                }}
              />
            </div>
            <aside className="game-sidebar">
              <Market
                view={view}
                onInspect={inspectCard}
                onBuyLesson={buyLesson}
                onLessonDragStart={beginLessonDrag}
                onLessonDragEnd={endLessonDrag}
                draggingLessonKey={draggingLessonKey}
                pendingLesson={
                  lessonFlight
                    ? { source: lessonFlight.source, cardId: lessonFlight.card.id }
                    : null
                }
              />
              <PhraseGoals key={view.gameId} view={view} partner={solo ? skill : null} />
              <PhraseHistory view={view} onInspect={inspectCard} />
              <GameLog view={view} />
            </aside>
          </div>
          {lessonFlight && (
            <LessonCardFlight flight={lessonFlight} onComplete={() => setLessonFlight(null)} />
          )}
          {cleanupFlight && (
            <CleanupCardFlights flight={cleanupFlight} onComplete={() => setCleanupFlight(null)} />
          )}
          {callSheetUp && callPicker && (
            <CallSheet
              picker={callPicker}
              onChoose={(action) => {
                setCallSheetOpen(false);
                dispatch(action);
              }}
              onClose={() => setCallSheetOpen(false)}
            />
          )}
          {passScreenOpen && passTo && (
            <PassScreen role={passTo} view={view} onReady={acceptPass} />
          )}
          {signalPeekOpen && view.signal && (
            <SignalPeek
              card={view.signal.card}
              opener={signalReturnFocus.current}
              onHide={() => clearSignal && dispatch(clearSignal)}
            />
          )}
          {view.signal?.role === view.viewerRole && mode === "online" && clearSignal && (
            <button type="button" className="signal-live" onClick={() => dispatch(clearSignal)}>
              Signal visible to partner · tap to hide
            </button>
          )}
          {discardOpen && (
            <DiscardPileInspector
              cards={view.self.discard}
              role={view.viewerRole}
              covered={Boolean(inspection)}
              onInspect={inspectCard}
              onClose={() => setDiscardOpen(false)}
            />
          )}
          {dancerDemoOpen && <DancerDemo view={view} onClose={() => setDancerDemoOpen(false)} />}
        </main>
      )}
      {/*
       * One instance across the swap to the end screen, and in the same place in the tree
       * either way: the cue layer keeps the snapshot it last read, so the commit that ends the
       * song is still cued — the cierre, a call the last 8-count dropped — instead of being
       * unmounted with the table before its effect runs.
       */}
      <SnapshotCues view={view} />
      {inspection && (
        <CardInspector
          inspection={inspection}
          {...inspectorControls(inspection, view)}
          onClosed={() => setInspection(null)}
        />
      )}
    </>
  );
}
