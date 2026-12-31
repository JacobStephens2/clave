import {
  content as defaultContent,
  type BonusEffect,
  type CallRules,
  type ContentSet,
  type DanceCard,
  type SongCard,
} from "@clave/content";
import {
  actionAvailability,
  afinqueBonus,
  afinqueCap,
  applyAction,
  callDefinition,
  callMet,
  endDanceCandidates,
  legalActions,
  nextAfinqueLink,
  songBonusFor,
  standingCall,
} from "./game.js";
import type { CardInstance, GameAction, GameState, LogEntry, Role } from "./schemas.js";

export interface CardView extends CardInstance {
  card: DanceCard;
}

export interface DanceComboView {
  sequence: number;
  phrase: number;
  count: number;
  role: Role;
  outcome: GameState["danceHistory"][number]["outcome"];
  rung: GameState["danceHistory"][number]["rung"];
  styleGained: number;
  afinqueAfter: number;
  move: DanceCard | null;
  position: DanceCard | null;
  flourish: DanceCard | null;
  fromPosition: GameState["danceHistory"][number]["fromPosition"];
  endingPosition: GameState["danceHistory"][number]["endingPosition"];
  /** The call this 8-count made, which stood over the next one. */
  callMade: { id: string; name: string } | null;
  /** How the call standing over this 8-count resolved; null when none stood over it. */
  callOutcome: GameState["danceHistory"][number]["callOutcome"];
  /** What the song card paid this 8-count, or null when it turned the other face or went unmet. */
  songBonus: BonusEffect | null;
  /**
   * Whether this 8-count took the hold or adjusted it: a Position played before any other
   * card, which gave up the song card's bonus. A Move may still follow it. Null when the
   * 8-count did neither.
   */
  hold: GameState["danceHistory"][number]["hold"];
}

export interface PlayerSnapshot {
  engineVersion: number;
  contentHash: string;
  gameId: string;
  sequence: number;
  status: GameState["status"];
  terminalReason: string | null;
  viewerRole: Role;
  activeRole: Role;
  setupRole: Role;
  phase: GameState["phase"];
  songIndex: number;
  currentSong: SongCard | null;
  shared: GameState["shared"];
  /** This game's own rules, so a resumed game shows the numbers it is being played with. */
  rules: {
    initialConnection: number;
    maximumConnection: number;
    initialStyle: number;
    startingMoney: number;
    incomePerTurn: number;
    handSize: number;
    /** What an 8-count with no Move costs in Connection; null when it is free. */
    awkwardConnectionCost: number | null;
    /** Taking the hold on an empty floor spares that cost; adjusting it, or a basic, does not. */
    awkwardFreeWhenHoldTaken: boolean;
    /** The level this game is played at; null when its content names none. */
    level: { id: string; name: string } | null;
    lessonCosts: ContentSet["rules"]["lessonCosts"];
    /** Which tiers' lessons land on top of the draw pile; null when every one goes to discard. */
    lessonToDrawTop: NonNullable<ContentSet["rules"]["lessonToDrawTop"]> | null;
    songLength: number;
    phraseLength: number;
    ratings: ContentSet["rules"]["ratings"];
    phraseBonuses: ContentSet["rules"]["phraseBonuses"];
    /** What a stumble costs by default; each Recovery card's own cost is on the card. */
    stumble: ContentSet["rules"]["stumble"];
    call: CallRules | null;
  };
  cardCatalog: DanceCard[];
  phrase: {
    number: number;
    count: number;
    stumbled: boolean;
    /** Whether a call has already gone unanswered in this phrase: the clean bonus is gone. */
    droppedCall: boolean;
    positionsDancedFrom: GameState["phrase"]["positionsDancedFrom"];
    flourishedBy: GameState["phrase"]["flourishedBy"];
    learnedBy: GameState["phrase"]["learnedBy"];
  };
  danceHistory: DanceComboView[];
  self: {
    role: Role;
    hand: CardView[];
    discard: CardView[];
    drawCount: number;
    discardCount: number;
    money: number;
    mulliganUsed: boolean;
    ready: boolean;
  };
  /**
   * How many of each card each player's deck holds, wherever they are, in catalog order: the
   * starter and everything learned since, all of it public. Never says where a card is.
   */
  decks: Record<Role, Record<string, number>>;
  /**
   * The private lesson each player drew into their hand as their latest turn ended, until they
   * finish their next one. Null when that turn put none on top of their draw pile.
   */
  justLearned: GameState["justLearned"];
  partner: {
    role: Role;
    handCount: number;
    drawCount: number;
    discardCount: number;
    money: number;
    ready: boolean;
  };
  table: {
    position: CardView | null;
    move: (CardView & { dancedFrom: string }) | null;
    flourish: CardView | null;
  };
  /**
   * The cards that lay on the floor when this 8-count began: a card played over since has gone to
   * its owner's discard, not back to their hand. Public then and now. Empty outside a dance step.
   */
  floorAtStart: CardInstance[];
  market: {
    beginner: DanceCard[];
    intermediate: DanceCard[];
    advanced: DanceCard[];
    intermediateDeckCount: number;
    advancedDeckCount: number;
    privateLessonAvailable: boolean;
  };
  /**
   * The call standing over the 8-count being danced, identical in both roles' snapshots.
   * `met` is whether the ACTIVE player's dance would answer it, never the viewer's.
   */
  call: {
    byRole: Role;
    callId: string;
    name: string;
    ask: string;
    style: number;
    inPocket: boolean;
    met: boolean;
  } | null;
  /** The calls this game prints, with the one the current song card favours marked. */
  calls: { id: string; name: string; ask: string; style: number; favoured: boolean }[];
  /**
   * The run of answered calls: how long it is, how long it can get, what answering the call
   * standing over this 8-count would pay. The legacy `ifCalledNow` reads the run after
   * taking the song. Use `turn.ifCalledNow` for the named-call forecast.
   */
  afinque: {
    links: number;
    cap: number;
    nextBonus: number;
    ifCalledNow: { links: number; nextBonus: number };
  };
  /**
   * `songBonus` is what taking the song would pay the active player right now, and
   * `ifEndedNow` what taking the song would pay in total — the song card and the call
   * standing over it together, netted and clamped as the engine applies them, with `lost` set
   * when the Connection it costs ends the dance. Null outside the active player's dance step.
   */
  turn: GameState["turnDance"] & {
    songBonus: BonusEffect | null;
    ifEndedNow: { style: number; connection: number; lost: boolean } | null;
    /** Null if no named call is legal. Older v6 servers omit this field. */
    ifCalledNow?: { lost: boolean; nextAnswer: { links: number; nextBonus: number } | null } | null;
  };
  signal: { role: Role; card: CardView } | null;
  /** Private, shortest sequence of hand cards that answers the current call. Empty if
   * no line remains. Omitted for spectators, settled calls and older servers. */
  answerHint?: string[];
  legalActions: GameAction[];
  /** Empty unless it is this viewer's dance step. Omitted means the chosen action is legal. */
  floorRefusals: { instanceId: string; code: string }[];
  /** Published on every snapshot. Omitted means that buy is legal. */
  lessonRefusals: {
    source: "beginner" | "intermediate" | "advanced";
    cardId: string;
    code: string;
  }[];
  log: LogEntry[];
  finalScore: number | null;
  rating: { name: string; description: string } | null;
}

function lookup(contentSet: ContentSet): Record<string, DanceCard> {
  return Object.fromEntries(contentSet.cards.map((card) => [card.id, card]));
}

function cardsOn(table: GameState["table"] | undefined): CardInstance[] {
  if (!table) return [];
  return [table.position, table.move?.card ?? null, table.flourish]
    .filter((card) => card !== null)
    .map((card) => ({ ...card }));
}

/** The standing call as both players see it, judged against the active player's dance. */
function callView(state: GameState, contentSet: ContentSet): PlayerSnapshot["call"] {
  const standing = standingCall(state);
  const definition = standing ? callDefinition(contentSet, standing.callId) : null;
  if (!standing || !definition) return null;
  return {
    byRole: standing.byRole,
    callId: standing.callId,
    name: definition.name,
    ask: definition.ask,
    style: definition.style,
    inPocket: standing.inPocket,
    met: callMet(state, state.activeRole, contentSet, standing),
  };
}

/**
 * Run both ways the active player can end the 8-count through the reducer. The first
 * accepted named call represents them all: its ID only matters after the loss check.
 */
function endDanceResults(state: GameState, contentSet: ContentSet) {
  let songResult: GameState | null = null;
  let callResult: GameState | null = null;
  if (state.status === "playing" && state.phase === "dance") {
    for (const action of endDanceCandidates(state.activeRole, contentSet)) {
      const result = applyAction(state, action, contentSet);
      if (!result.ok) continue;
      if (action.callId === null) songResult = result.state;
      else {
        callResult = result.state;
        break;
      }
    }
  }
  return { songResult, callResult };
}

// Search only the remaining dance step, never the partner's hand or a future draw.
// Every edge consumes a hand card. A call already has an established Position,
// so opening pairs, signals, covering, undo and turn-ending actions are excluded.
function answerHint(state: GameState, contentSet: ContentSet, actions: GameAction[]): string[] {
  const call = standingCall(state);
  if (!call) return [];
  const queue = [{ state, path: [] as string[] }];
  for (const node of queue) {
    const available =
      node.state === state ? actions : legalActions(node.state, state.activeRole, contentSet);
    for (const action of available) {
      let id: string;
      switch (action.type) {
        case "PLAY_MOVE":
          id = action.moveInstanceId;
          break;
        case "TRANSITION":
        case "ADJUST":
          id = action.positionInstanceId;
          break;
        case "PLAY_FLOURISH":
          id = action.flourishInstanceId;
          break;
        default:
          continue;
      }
      const result = applyAction(node.state, action, contentSet);
      if (!result.ok) continue;
      const path = [...node.path, id];
      if (callMet(result.state, state.activeRole, contentSet, call)) return path;
      queue.push({ state: result.state, path });
    }
  }
  return [];
}

/** `role`'s whole deck by card. Cards never leave a deck, so every pile adds up to it. */
function deckOf(state: GameState, role: Role, contentSet: ContentSet): Record<string, number> {
  const { hand, drawPile, discardPile } = state.players[role];
  const { position, move, flourish } = state.table;
  const counts = new Map<string, number>();
  for (const entry of [...hand, ...drawPile, ...discardPile, position, move?.card, flourish])
    if (entry?.owner === role) counts.set(entry.cardId, (counts.get(entry.cardId) ?? 0) + 1);
  return Object.fromEntries(
    contentSet.cards.flatMap(({ id }) => {
      const count = counts.get(id);
      return count ? [[id, count]] : [];
    }),
  );
}

function cardView(
  instance: CardInstance | null,
  cards: Record<string, DanceCard>,
): CardView | null {
  if (!instance) return null;
  const definition = cards[instance.cardId];
  if (!definition) throw new Error(`Missing content for ${instance.cardId}.`);
  return { ...instance, card: definition };
}

export function snapshotFor(
  state: GameState,
  role: Role,
  contentSet: ContentSet = defaultContent,
): PlayerSnapshot {
  const cards = lookup(contentSet);
  const partnerRole = role === "lead" ? "follow" : "lead";
  const self = state.players[role];
  const partner = state.players[partnerRole];
  const signaledInstance = state.signal
    ? (state.players[state.signal.role].hand.find(
        (entry) => entry.instanceId === state.signal!.instanceId,
      ) ?? null)
    : null;
  const ratingDefinition = state.rating
    ? (contentSet.rules.ratings.find((entry) => entry.name === state.rating) ?? null)
    : null;
  const level = contentSet.levels?.find(({ id }) => id === contentSet.level);
  const cap = afinqueCap(contentSet);
  const answerAt = (links: number) => ({
    links,
    nextBonus: afinqueBonus(nextAfinqueLink(links, contentSet), contentSet),
  });
  // Both viewers see the same forecasts for the active player's choices.
  const { songResult, callResult } = endDanceResults(state, contentSet);
  const availability = actionAvailability(state, role, contentSet);
  const call = callView(state, contentSet);

  return {
    engineVersion: state.engineVersion,
    contentHash: state.contentHash,
    gameId: state.gameId,
    sequence: state.sequence,
    status: state.status,
    terminalReason: state.terminalReason,
    viewerRole: role,
    activeRole: state.activeRole,
    setupRole: state.setupRole,
    phase: state.phase,
    songIndex: state.songIndex,
    currentSong: state.songIndex >= 0 ? (contentSet.song.cards[state.songIndex] ?? null) : null,
    shared: { ...state.shared },
    rules: {
      initialConnection: contentSet.rules.initialConnection,
      maximumConnection: contentSet.rules.maximumConnection,
      initialStyle: contentSet.rules.initialStyle,
      startingMoney: contentSet.rules.startingMoney,
      incomePerTurn: contentSet.rules.incomePerTurn,
      handSize: contentSet.rules.handSize,
      awkwardConnectionCost: contentSet.rules.awkwardConnectionCost ?? null,
      awkwardFreeWhenHoldTaken: contentSet.rules.awkwardFreeWhenHoldTaken ?? false,
      level: level ? { id: level.id, name: level.name } : null,
      lessonCosts: { ...contentSet.rules.lessonCosts },
      lessonToDrawTop: contentSet.rules.lessonToDrawTop
        ? { ...contentSet.rules.lessonToDrawTop }
        : null,
      songLength: contentSet.song.cards.length,
      phraseLength: contentSet.song.cards.length / 2,
      ratings: contentSet.rules.ratings.map((rating) => ({ ...rating })),
      phraseBonuses: { ...contentSet.rules.phraseBonuses },
      stumble: { ...contentSet.rules.stumble },
      call: contentSet.rules.call
        ? {
            ...contentSet.rules.call,
            afinqueBonus: [...contentSet.rules.call.afinqueBonus],
            options: contentSet.rules.call.options.map((option) => ({ ...option })),
          }
        : null,
    },
    cardCatalog: contentSet.cards.map((entry) => ({ ...entry })),
    phrase: {
      number: state.phrase.number,
      count: state.songIndex < 0 ? 0 : (state.songIndex % (contentSet.song.cards.length / 2)) + 1,
      stumbled: state.phrase.stumbled,
      droppedCall: state.phrase.droppedCall,
      positionsDancedFrom: [...state.phrase.positionsDancedFrom],
      flourishedBy: { ...state.phrase.flourishedBy },
      learnedBy: { ...state.phrase.learnedBy },
    },
    danceHistory: state.danceHistory.map((entry) => ({
      sequence: entry.sequence,
      phrase: entry.phrase,
      count: (entry.songIndex % (contentSet.song.cards.length / 2)) + 1,
      role: entry.role,
      outcome: entry.outcome,
      rung: entry.rung,
      styleGained: entry.styleGained,
      afinqueAfter: entry.afinqueAfter,
      move: entry.moveCardId ? (cards[entry.moveCardId] ?? null) : null,
      position: entry.positionCardId ? (cards[entry.positionCardId] ?? null) : null,
      flourish: entry.flourishCardId ? (cards[entry.flourishCardId] ?? null) : null,
      fromPosition: entry.fromPosition,
      endingPosition: entry.endingPosition,
      // The id stands even when this content no longer prints the call: it was still made.
      callMade: entry.callMade
        ? {
            id: entry.callMade,
            name: callDefinition(contentSet, entry.callMade)?.name ?? entry.callMade,
          }
        : null,
      callOutcome: entry.callOutcome,
      songBonus: entry.songBonus ? { ...entry.songBonus } : null,
      hold: entry.hold,
    })),
    self: {
      role,
      hand: self.hand.map((entry) => cardView(entry, cards)!),
      discard: self.discardPile.map((entry) => cardView(entry, cards)!),
      drawCount: self.drawPile.length,
      discardCount: self.discardPile.length,
      money: self.money,
      mulliganUsed: self.mulliganUsed,
      ready: self.ready,
    },
    decks: {
      lead: deckOf(state, "lead", contentSet),
      follow: deckOf(state, "follow", contentSet),
    },
    justLearned: { ...state.justLearned },
    partner: {
      role: partnerRole,
      handCount: partner.hand.length,
      drawCount: partner.drawPile.length,
      discardCount: partner.discardPile.length,
      money: partner.money,
      ready: partner.ready,
    },
    table: {
      position: cardView(state.table.position, cards),
      move: state.table.move
        ? { ...cardView(state.table.move.card, cards)!, dancedFrom: state.table.move.dancedFrom }
        : null,
      flourish: cardView(state.table.flourish, cards),
    },
    floorAtStart: cardsOn(state.checkpoint?.table),
    market: {
      beginner: contentSet.decks.beginnerSupply.map((id) => cards[id]!),
      intermediate: state.market.intermediateDisplay.map((id) => cards[id]!),
      advanced: state.market.advancedDisplay.map((id) => cards[id]!),
      intermediateDeckCount: state.market.intermediateDeck.length,
      advancedDeckCount: state.market.advancedDeck.length,
      privateLessonAvailable: !state.phrase.privateLessonTakenThisRound,
    },
    call,
    ...(call && !call.met && state.activeRole === role && state.phase === "dance"
      ? { answerHint: answerHint(state, contentSet, availability.legalActions) }
      : {}),
    calls: (contentSet.rules.call?.options ?? []).map((option) => ({
      id: option.id,
      name: option.name,
      ask: option.ask,
      style: option.style,
      favoured: contentSet.song.cards[state.songIndex]?.favouredCall === option.id,
    })),
    afinque: {
      links: state.shared.afinque,
      cap,
      nextBonus: answerAt(state.shared.afinque).nextBonus,
      ifCalledNow: answerAt(songResult?.shared.afinque ?? state.shared.afinque),
    },
    turn: {
      ...state.turnDance,
      songBonus: songBonusFor(state, state.activeRole, contentSet),
      ifEndedNow: songResult
        ? {
            style: songResult.shared.style - state.shared.style,
            connection: songResult.shared.connection - state.shared.connection,
            lost: songResult.status === "lost",
          }
        : null,
      ifCalledNow: callResult
        ? {
            lost: callResult.status === "lost",
            nextAnswer: callResult.call ? answerAt(callResult.shared.afinque) : null,
          }
        : null,
    },
    signal:
      state.signal && signaledInstance
        ? { role: state.signal.role, card: cardView(signaledInstance, cards)! }
        : null,
    ...availability,
    // A window while the dance runs: a long song logs more than any screen in play shows. The
    // end screen recaps the whole song from its own sentences, and is sent once.
    log:
      state.status === "completed" || state.status === "lost"
        ? [...state.log]
        : state.log.slice(-80),
    finalScore: state.finalScore,
    rating: ratingDefinition
      ? { name: ratingDefinition.name, description: ratingDefinition.description }
      : null,
  };
}
