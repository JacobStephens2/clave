import type { BonusCondition, CocoModel, DanceCard, Position } from "@clave/content";
import type { Role } from "./schemas.js";
import type { PlayerSnapshot } from "./snapshot.js";

/**
 * Coco's judgement: what the rest of the song is worth from where an 8-count would leave the
 * couple. It is linear in facts one seat can see, with one row of weights per 8-count, learned
 * by self-play (docs/living-documents/coco.md). Nothing here reads a hidden card: the partner's hand is weighed
 * over every hand their public deck allows.
 */
export type PartnerModel = CocoModel;

const POSITIONS: Position[] = ["Open", "Closed", "Half-Open", "Half-Closed"];
const bit = (position: Position) => 1 << POSITIONS.indexOf(position);
const maskOf = (positions: "any" | readonly Position[]) =>
  positions === "any" ? 15 : positions.reduce((mask, position) => mask | bit(position), 0);
const flag = (value: unknown) => (value ? 1 : 0);

interface Card {
  type: DanceCard["type"];
  position: number;
  mask: number;
  style: number;
  pose: boolean;
  /** What stumbling on this Recovery costs; null for every other card. */
  recovery: number | null;
}

/** The rules and facts of one snapshot, by catalog index. */
interface Table {
  cards: Card[];
  /** Extra Style for a Move danced from each position. */
  perk: number[];
  calls: { id: string; style: number; op: BonusCondition["op"]; value: number; mask: number }[];
  role: Role;
  mine: number[];
  theirs: number[];
  mineSize: number;
  theirsSize: number;
  hand: { index: number; id: string }[];
  drawPile: number[];
  drawSize: number;
  floor: number;
  /** Moves each role has danced this phrase and this song, as bit sets. */
  phraseMoves: Record<Role, Set<number>>;
  songMoves: Record<Role, Set<number>>;
  previousFrom: number;
  standing: number;
  pocket: boolean;
  pool: Hand[];
}

/** What one possible partner hand could do. */
interface Hand {
  moves: number;
  strong: number;
  flourishes: number;
  positions: number;
  poses: number;
  recovery: boolean;
  atLeast: number[];
  /** Which cards it holds, one bit per catalog index. */
  cards: number;
  bestMove: number[];
  bestFlourish: number[];
}

/** A whole 8-count, or what is left of one: every card still to play, then how it ends. */
export interface Plan {
  stumble: boolean;
  recovery: number;
  cover: number;
  hold: number;
  open: number;
  move: number;
  transition: number;
  flourish: number;
  call: number;
}
const NOTHING: Plan = {
  stumble: false,
  recovery: -1,
  cover: -1,
  hold: -1,
  open: -1,
  move: -1,
  transition: -1,
  flourish: -1,
  call: -1,
};

interface Outcome {
  style: number;
  connection: number;
  afinque: number;
  floor: number;
  from: number;
  answered: boolean;
  dropped: boolean;
  lost: boolean;
  posed: boolean;
}

interface Odds {
  answer: number[];
  drop: number[];
  move: number;
  any: number;
  strong: number;
  flourish: number;
  pose: number;
  recovery: number;
  bestHere: number;
  bestAnywhere: number;
  bestFlourish: number;
}

const STRONG = 3;

function readCard(card: DanceCard): Card {
  return {
    type: card.type,
    position: card.type === "position" ? POSITIONS.indexOf(card.position) : -1,
    mask: card.type === "move" || card.type === "flourish" ? maskOf(card.positions) : 0,
    style: card.type === "move" || card.type === "flourish" ? card.style : 0,
    pose: card.type === "flourish" && card.pose,
    recovery: card.type === "recovery" ? card.connectionCost : null,
  };
}

function readCondition(condition: BonusCondition) {
  return {
    op: condition.op,
    value: "value" in condition ? condition.value : 0,
    mask:
      "positions" in condition
        ? maskOf(condition.positions)
        : "position" in condition
          ? bit(condition.position)
          : 0,
  };
}

function readTable(view: PlayerSnapshot): Table {
  const index = new Map(view.cardCatalog.map((card, at) => [card.id, at]));
  const at = (id: string) => index.get(id as DanceCard["id"]) ?? -1;
  const cards = view.cardCatalog.map(readCard);
  const role = view.viewerRole;
  const partner = view.partner.role;
  const count = (owner: Role) => {
    const deck = cards.map(() => 0);
    for (const [id, copies] of Object.entries(view.decks[owner])) deck[at(id)] = copies;
    return deck;
  };
  const mine = count(role);
  const theirs = count(partner);
  const perk = [0, 0, 0, 0];
  for (const card of view.cardCatalog)
    if (card.type === "position") perk[POSITIONS.indexOf(card.position)] = card.moveStyle ?? 0;
  const onTable = [view.table.position, view.table.move, view.table.flourish].filter(
    (card) => card !== null,
  );
  const drawPile = [...mine];
  for (const { cardId } of [
    ...view.self.hand,
    ...view.self.discard,
    ...onTable.filter((card) => card.owner === role),
  ])
    drawPile[at(cardId)]! -= 1;
  const moves = (owner: Role, phraseOnly: boolean) =>
    new Set(
      view.danceHistory
        .filter((entry) => entry.role === owner && entry.move)
        .filter((entry) => !phraseOnly || entry.phrase === view.phrase.number)
        .map((entry) => at(entry.move!.id)),
    );
  const danced = view.danceHistory.filter((entry) => entry.move && entry.fromPosition);
  const calls = (view.rules.call?.options ?? []).map((option) => ({
    id: option.id,
    style: option.style,
    ...readCondition(option.condition),
  }));
  const table: Table = {
    cards,
    perk,
    calls,
    role,
    mine,
    theirs,
    mineSize: mine.reduce((sum, copies) => sum + copies, 0),
    theirsSize: theirs.reduce((sum, copies) => sum + copies, 0),
    hand: view.self.hand.map((card) => ({ index: at(card.cardId), id: card.instanceId })),
    drawPile,
    drawSize: view.self.drawCount,
    floor:
      view.table.position?.card.type === "position"
        ? POSITIONS.indexOf(view.table.position.card.position)
        : -1,
    phraseMoves: { lead: moves("lead", true), follow: moves("follow", true) },
    songMoves: { lead: moves("lead", false), follow: moves("follow", false) },
    previousFrom: danced.length ? POSITIONS.indexOf(danced.at(-1)!.fromPosition!) : -1,
    standing: view.call ? calls.findIndex((call) => call.id === view.call!.callId) : -1,
    pocket: view.call?.inPocket ?? false,
    pool: [],
  };
  // Counted from the floor this 8-count began on: a card covered since is in their discard, and
  // forgetting that would change the odds, and so the plan, halfway through a turn.
  const hidden = [...theirs];
  for (const card of view.floorAtStart) if (card.owner === partner) hidden[at(card.cardId)]! -= 1;
  const learned = view.justLearned[partner];
  table.pool = possibleHands(table, hidden, learned ? at(learned) : -1, view.partner.handCount);
  return table;
}

/** Every hand the partner could hold, each as what it can do. */
function possibleHands(table: Table, deck: number[], sure: number, size: number): Hand[] {
  const empty: Hand = {
    moves: 0,
    strong: 0,
    flourishes: 0,
    positions: 0,
    poses: 0,
    recovery: false,
    atLeast: table.calls.map(() => 0),
    cards: 0,
    bestMove: [0, 0, 0, 0],
    bestFlourish: [0, 0, 0, 0],
  };
  const add = (hand: Hand, index: number): Hand => {
    const card = table.cards[index]!;
    const next = { ...hand, cards: hand.cards | (1 << index) };
    if (card.type === "position") next.positions |= 1 << card.position;
    if (card.type === "recovery") next.recovery = true;
    if (card.type === "move") {
      next.moves |= card.mask;
      if (card.style >= STRONG) next.strong |= card.mask;
      next.atLeast = hand.atLeast.map((mask, call) =>
        table.calls[call]!.op === "moveStyleAtLeast" && card.style >= table.calls[call]!.value
          ? mask | card.mask
          : mask,
      );
      next.bestMove = hand.bestMove.map((best, at) =>
        (card.mask >> at) & 1 ? Math.max(best, 1 + card.style + table.perk[at]!) : best,
      );
    }
    if (card.type === "flourish") {
      next.flourishes |= card.mask;
      if (card.pose) next.poses |= card.mask;
      next.bestFlourish = hand.bestFlourish.map((best, at) =>
        (card.mask >> at) & 1 ? Math.max(best, card.style) : best,
      );
    }
    return next;
  };
  const cards = deck.flatMap((copies, index) =>
    Array<number>(Math.max(0, copies - flag(index === sure))).fill(index),
  );
  const start = sure >= 0 ? add(empty, sure) : empty;
  const need = Math.min(cards.length, size - flag(sure >= 0));
  const hands: Hand[] = [];
  const deal = (hand: Hand, from: number, left: number) => {
    if (left === 0) {
      hands.push(hand);
      return;
    }
    for (let at = from; at <= cards.length - left; at++)
      deal(add(hand, cards[at]!), at + 1, left - 1);
  };
  deal(start, 0, need);
  return hands;
}

/** How often the partner could do each thing, from `floor`, over every hand they might hold. */
function oddsFrom(table: Table, floor: number, echo: Set<number>): Odds {
  const odds: Odds = {
    answer: table.calls.map(() => 0),
    drop: table.calls.map(() => 0),
    move: 0,
    any: 0,
    strong: 0,
    flourish: 0,
    pose: 0,
    recovery: 0,
    bestHere: 0,
    bestAnywhere: 0,
    bestFlourish: 0,
  };
  const here = floor < 0 ? 0 : 1 << floor;
  for (const hand of table.pool) {
    const reach = here | hand.positions;
    const best = (mask: number) => {
      let top = 0;
      for (let at = 0; at < 4; at++)
        if ((mask >> at) & 1 && hand.bestMove[at]! > 0)
          top = Math.max(top, hand.bestMove[at]! - 1 + hand.bestFlourish[at]!);
      return top;
    };
    const any = (hand.moves & reach) !== 0;
    const flourish = (hand.moves & hand.flourishes & reach) !== 0;
    odds.any += flag(any);
    odds.strong += flag(hand.strong & reach);
    odds.flourish += flag(flourish);
    odds.recovery += flag(hand.recovery);
    odds.pose += flag(hand.moves & hand.poses & reach);
    odds.bestAnywhere += best(reach);
    if (floor < 0) continue;
    odds.move += flag(hand.moves & here);
    odds.bestHere += best(here);
    if (hand.bestMove[floor]! > 0) odds.bestFlourish += hand.bestFlourish[floor]!;
    table.calls.forEach((call, at) => {
      const met = (() => {
        switch (call.op) {
          case "moveStyleAtLeast":
            return (hand.atLeast[at]! & reach) !== 0;
          case "moveFrom":
            return (hand.moves & reach & call.mask) !== 0;
          case "flourishPlayed":
            return flourish;
          case "posePlayed":
            return (hand.moves & hand.poses & reach) !== 0;
          case "positionChanged":
            return (
              (hand.moves & hand.positions & ~here) !== 0 ||
              ((hand.moves & here) !== 0 && (hand.positions & ~here) !== 0)
            );
          case "partnerPlayedMovePhrase": {
            let masks = 0;
            for (const index of echo)
              if ((hand.cards >> index) & 1) masks |= table.cards[index]!.mask;
            return (masks & reach) !== 0;
          }
          default:
            return any;
        }
      })();
      if (met) odds.answer[at]! += 1;
      else if (!hand.recovery) odds.drop[at]! += 1;
    });
  }
  const total = table.pool.length || 1;
  for (const key of Object.keys(odds) as (keyof Odds)[]) {
    if (key === "answer" || key === "drop") odds[key] = odds[key].map((hits) => hits / total);
    else odds[key] /= total;
  }
  return odds;
}

/** Resolve the rest of this 8-count exactly as the rulebook does (§7.1), without playing it. */
function resolve(view: PlayerSnapshot, table: Table, plan: Plan): Outcome {
  const { turn, rules, shared } = view;
  const cap = rules.maximumConnection;
  let connection = shared.connection;
  const outcome: Outcome = {
    style: 0,
    connection,
    afinque: shared.afinque,
    floor: -1,
    from: turn.fromPosition ? POSITIONS.indexOf(turn.fromPosition) : -1,
    answered: false,
    dropped: false,
    lost: false,
    posed: turn.posePlayed,
  };
  if (plan.stumble) {
    const cost =
      plan.recovery >= 0
        ? table.cards[plan.recovery]!.recovery!
        : rules.stumble.defaultConnectionCost;
    outcome.connection = Math.max(0, connection - cost);
    outcome.afinque = 0;
    outcome.lost = outcome.connection === 0;
    outcome.dropped = table.standing >= 0;
    return outcome;
  }
  let floor = table.floor;
  let changed = turn.changedPosition;
  let positions = turn.positionsPlayed;
  let played = turn.cardsPlayed;
  const covered = turn.callCovered || plan.cover >= 0;
  if (plan.cover >= 0) outcome.afinque = 0;
  if (plan.hold >= 0) {
    changed ||= floor >= 0;
    floor = table.cards[plan.hold]!.position;
    positions++;
    played++;
  }
  if (plan.open >= 0) {
    floor = table.cards[plan.open]!.position;
    positions++;
    played++;
  }
  if (plan.move >= 0) {
    const move = table.cards[plan.move]!;
    outcome.from = floor;
    outcome.style += move.style + table.perk[floor]!;
    played++;
  }
  if (plan.transition >= 0) {
    const next = table.cards[plan.transition]!.position;
    changed ||= next !== floor;
    floor = next;
    positions++;
    played++;
  }
  if (plan.flourish >= 0) {
    const flourish = table.cards[plan.flourish]!;
    outcome.style += flourish.style;
    outcome.posed ||= flourish.pose;
    played++;
  }
  outcome.floor = floor;
  const move =
    plan.move >= 0 ? plan.move : view.cardCatalog.findIndex((card) => card.id === turn.moveCardId);
  const partner = view.partner.role;
  const met = ({ op, value, mask }: ReturnType<typeof readCondition>, answered: boolean) => {
    switch (op) {
      case "moveStyleAtMost":
        return move >= 0 && table.cards[move]!.style <= value;
      case "moveStyleAtLeast":
        return move >= 0 && table.cards[move]!.style >= value;
      case "moveFrom":
        return outcome.from >= 0 && ((mask >> outcome.from) & 1) === 1;
      case "flourishPlayed":
        return plan.flourish >= 0 || turn.flourished;
      case "posePlayed":
        return outcome.posed;
      case "noPositionPlayed":
        return positions === 0;
      case "samePositionAsPreviousMove":
        return outcome.from >= 0 && table.previousFrom === outcome.from;
      case "endsInPosition":
        return floor >= 0 && ((mask >> floor) & 1) === 1;
      case "positionChanged":
        return changed;
      case "partnerPlayedMoveGame":
        return move >= 0 && table.songMoves[partner].has(move);
      case "partnerPlayedMovePhrase":
        return move >= 0 && table.phraseMoves[partner].has(move);
      case "cardsPlayedAtLeast":
        return played >= value;
      case "answeredCall":
        return answered;
    }
  };
  const standing = covered ? undefined : table.calls[table.standing];
  if (standing) {
    outcome.answered = move >= 0 && met(standing, false);
    outcome.dropped = !outcome.answered;
  }
  if (plan.call < 0 && plan.hold < 0 && !turn.hold) {
    const paid = view.currentSong?.bonuses.find(({ condition }) =>
      met(readCondition(condition), outcome.answered),
    );
    if (paid) {
      outcome.style += paid.effect.style;
      connection = Math.min(cap, connection + paid.effect.connection);
    }
  }
  const call = rules.call;
  if (standing && call && outcome.answered) {
    outcome.afinque = Math.min(call.afinqueBonus.length, outcome.afinque + 1);
    outcome.style +=
      standing.style +
      call.afinqueBonus[outcome.afinque - 1]! +
      (table.pocket ? call.inPocketStyle : 0);
  } else if (outcome.dropped && call) {
    connection = Math.max(0, connection - call.missConnectionCost);
    outcome.afinque = 0;
  }
  if (move < 0) {
    outcome.afinque = 0;
    // `table.floor` is the floor now: a hold taken earlier in this 8-count already lies on it.
    const tookHold = turn.hold === "taken" || (plan.hold >= 0 && table.floor < 0);
    const spared = rules.awkwardFreeWhenHoldTaken && tookHold;
    if (!outcome.dropped && !covered && !spared)
      connection = Math.max(0, connection - (rules.awkwardConnectionCost ?? 0));
  }
  outcome.connection = connection;
  outcome.lost = connection === 0;
  return outcome;
}

/** Every distinct way to finish this 8-count from here, using only what the table allows now. */
function plansFrom(view: PlayerSnapshot, table: Table): Plan[] {
  const { turn } = view;
  const plans: Plan[] = [];
  const copies = (index: number) => table.hand.filter((card) => card.index === index).length;
  const ofType = (type: DanceCard["type"]) =>
    [...new Set(table.hand.map((card) => card.index))].filter(
      (index) => table.cards[index]!.type === type,
    );
  const positions = ofType("position");
  const moves = ofType("move");
  const flourishes = ofType("flourish");
  const recoveries = ofType("recovery");
  const mayCall = view.phrase.count !== view.rules.phraseLength && table.calls.length > 0;
  const danced = turn.moveCardId !== null;
  const standing = table.standing >= 0 && !turn.callCovered;
  const end = (plan: Plan, floor: number) => {
    for (const cover of standing ? [-1, ...recoveries] : [-1]) {
      plans.push({ ...plan, cover });
      if (mayCall && floor >= 0)
        for (let call = 0; call < table.calls.length; call++) plans.push({ ...plan, cover, call });
    }
  };
  const finish = (plan: Plan, from: number, floor: number, used: number, played: number) => {
    const free = played < 2 && plan.transition < 0;
    for (const transition of free ? [-1, ...positions] : [-1]) {
      if (transition >= 0 && transition === used && copies(transition) < 2) continue;
      const room = turn.flourished ? [-1] : [-1, ...flourishes];
      for (const flourish of room)
        if (flourish < 0 || (table.cards[flourish]!.mask >> from) & 1)
          end(
            { ...plan, transition, flourish },
            transition >= 0 ? table.cards[transition]!.position : floor,
          );
    }
  };
  const dance = (plan: Plan, floor: number, used: number, played: number) => {
    for (const move of moves)
      if ((table.cards[move]!.mask >> floor) & 1)
        finish({ ...plan, move }, floor, floor, used, played);
  };
  if (danced) {
    const from = POSITIONS.indexOf(turn.fromPosition!);
    finish(NOTHING, from, table.floor, -1, turn.canTransition ? turn.positionsPlayed : 2);
    return plans;
  }
  end(NOTHING, table.floor);
  if (table.floor >= 0) dance(NOTHING, table.floor, -1, turn.positionsPlayed);
  else
    for (const open of positions) dance({ ...NOTHING, open }, table.cards[open]!.position, open, 1);
  if (turn.hold) return plans;
  for (const hold of positions) {
    const next = table.cards[hold]!.position;
    if (next === table.floor) continue;
    end({ ...NOTHING, hold }, next);
    dance({ ...NOTHING, hold }, next, hold, 1);
  }
  if (view.legalActions.some((action) => action.type === "STUMBLE"))
    for (const recovery of [-1, ...recoveries]) plans.push({ ...NOTHING, stumble: true, recovery });
  return plans;
}

type Emit = (feature: number, value: number) => void;

function phraseBonus(
  view: PlayerSnapshot,
  now: { clean: boolean; positions: number; shared: boolean; posed: boolean },
) {
  const { phraseBonuses: pays } = view.rules;
  let kinds = 0;
  for (let at = 0; at < 4; at++) kinds += (now.positions >> at) & 1;
  return (
    (now.clean ? pays.clean : 0) +
    Math.max(0, kinds - 1) * pays.varietyPerExtraPosition +
    (now.shared ? pays.sharedFlair : 0) +
    (now.posed ? pays.poseFinish : 0)
  );
}

/** Points this ending banks now; what it leaves behind is emitted as features. */
function weighPlan(
  view: PlayerSnapshot,
  table: Table,
  plan: Plan,
  outcome: Outcome,
  odds: (floor: number, move: number) => Odds,
  emit: Emit,
): number {
  const last = view.songIndex + 1 === view.rules.songLength;
  const ends = view.phrase.count === view.rules.phraseLength;
  const drop = view.rules.call?.missConnectionCost ?? 0;
  const { connection } = outcome;
  const style = view.shared.style + outcome.style;
  let danced = view.phrase.positionsDancedFrom.reduce((mask, at) => mask | bit(at), 0);
  if (outcome.from >= 0) danced |= 1 << outcome.from;
  const mine = view.phrase.flourishedBy[table.role] || view.turn.flourished || plan.flourish >= 0;
  const theirs = view.phrase.flourishedBy[view.partner.role];
  const clean = !(
    view.phrase.stumbled ||
    view.phrase.droppedCall ||
    plan.stumble ||
    outcome.dropped
  );
  const bonus = ends
    ? phraseBonus(view, {
        clean,
        positions: danced,
        shared: mine && theirs,
        posed: outcome.posed,
      })
    : 0;
  if (last) return outcome.style + bonus + connection;
  const chances = odds(ends ? -1 : outcome.floor, ends ? -1 : plan.move);
  const low = flag(connection <= drop);
  const lower = flag(connection <= 2 * drop);
  emit(Math.max(1, Math.min(10, connection)), 1);
  emit(49, (low * style) / 50);
  emit(50, (lower * style) / 50);
  if (ends) {
    emit(51, chances.any);
    emit(209, chances.bestAnywhere);
    return outcome.style + bonus;
  }
  if (outcome.afinque > 0) emit(10 + Math.min(5, outcome.afinque), 1);
  emit(16, flag(clean));
  emit(17, flag(mine));
  emit(18, flag(theirs));
  emit(19, flag(mine && theirs));
  let kinds = 0;
  for (let at = 0; at < 4; at++) {
    emit(20 + at, (danced >> at) & 1);
    kinds += (danced >> at) & 1;
  }
  emit(24, kinds);
  if (outcome.floor >= 0) emit(25 + outcome.floor, 1);
  emit(52, chances.any);
  emit(51, chances.move);
  emit(53, chances.strong);
  emit(54, chances.flourish);
  emit(56, chances.pose);
  emit(57, chances.recovery);
  emit(208, chances.bestHere);
  emit(209, chances.bestAnywhere);
  emit(210, chances.bestFlourish);
  const asked = table.calls[plan.call];
  if (!asked || !view.rules.call) {
    emit(69, chances.any);
    return outcome.style;
  }
  const answer = chances.answer[plan.call]!;
  const miss = chances.drop[plan.call]!;
  emit(30 + plan.call, 1);
  emit(37 + plan.call, answer);
  emit(44, answer * callPays(view, plan.call, outcome.afinque));
  emit(45, miss);
  emit(46, miss * low);
  emit(47, miss * lower);
  emit(48, (miss * low * style) / 50);
  emit(55, miss * flag(clean));
  emit(58, miss * outcome.afinque);
  emit(59, answer * outcome.afinque);
  return outcome.style;
}

/** What an answer to this call would pay, links and pocket included. */
function callPays(view: PlayerSnapshot, call: number, links: number): number {
  const rules = view.rules.call!;
  const option = rules.options[call]!;
  return (
    option.style +
    rules.afinqueBonus[Math.min(rules.afinqueBonus.length, links + 1) - 1]! +
    (view.currentSong?.favouredCall === option.id ? rules.inPocketStyle : 0)
  );
}

function drawChance(size: number, hits: number): number {
  if (size <= 0 || hits <= 0) return 0;
  let miss = 1;
  for (let at = 0; at < 4; at++) miss *= Math.max(0, size - hits - at) / Math.max(1, size - at);
  return 1 - miss;
}

/** Moves, strong Moves, Flourishes, Poses and Recovery cards in a deck. */
function deckKinds(table: Table, deck: number[]): number[] {
  const kinds = [0, 0, 0, 0, 0];
  deck.forEach((copies, index) => {
    const card = table.cards[index]!;
    if (card.type === "move") {
      kinds[0]! += copies;
      if (card.style >= STRONG) kinds[1]! += copies;
    } else if (card.type === "flourish") {
      kinds[2]! += copies;
      if (card.pose) kinds[3]! += copies;
    } else if (card.type === "recovery") kinds[4]! += copies;
  });
  return kinds;
}

export interface Lesson {
  buy: number;
  source: "beginner" | "intermediate" | "advanced";
  learn: number;
}

function weighLesson(
  view: PlayerSnapshot,
  table: Table,
  learned: number[],
  lesson: Lesson,
  emit: Emit,
) {
  const { rules } = view;
  const mine = [...table.mine];
  let size = table.mineSize;
  let money = view.self.money;
  let taken = !view.market.privateLessonAvailable;
  let sure = -1;
  if (lesson.learn >= 0) {
    mine[lesson.learn]! += 1;
    size++;
  }
  if (lesson.buy >= 0) {
    mine[lesson.buy]! += 1;
    size++;
    money -= rules.lessonCosts[lesson.source];
    if (lesson.source !== "beginner") taken = true;
    if (rules.lessonToDrawTop?.[lesson.source]) sure = lesson.buy;
  }
  const income = rules.incomePerTurn;
  emit(0, 1);
  learned.forEach((feature, index) => {
    if (feature < 0) return;
    emit(80 + feature, (mine[index]! * 8) / size);
    emit(112 + feature, (table.theirs[index]! * 8) / table.theirsSize);
  });
  emit(60, size / 10);
  emit(61, table.theirsSize / 10);
  emit(62, money);
  emit(63, view.partner.money);
  emit(64, flag(money + income >= rules.lessonCosts.intermediate));
  emit(65, flag(money + income >= rules.lessonCosts.advanced));
  emit(66, flag(view.partner.money + income >= rules.lessonCosts.intermediate));
  emit(67, flag(view.partner.money + income >= rules.lessonCosts.advanced));
  emit(68, flag(taken && table.role === "lead"));
  deckKinds(table, mine).forEach((hits, at) => emit(70 + at, drawChance(size, hits)));
  deckKinds(table, table.theirs).forEach((hits, at) =>
    emit(75 + at, drawChance(table.theirsSize, hits)),
  );
  if (table.drawSize >= 4) {
    deckKinds(table, table.drawPile).forEach((hits, at) =>
      emit(144 + at, drawChance(table.drawSize, hits)),
    );
    const holds = table.drawPile.reduce(
      (sum, copies, index) => sum + (table.cards[index]!.type === "position" ? copies : 0),
      0,
    );
    emit(149, drawChance(table.drawSize, holds));
  } else emit(150, 1);
  if (sure >= 0 && learned[sure]! >= 0) emit(176 + learned[sure]!, 1);
  const held = view.cardCatalog.findIndex(
    (card) => card.id === view.justLearned[view.partner.role],
  );
  if (held >= 0 && learned[held]! >= 0) emit(151 + learned[held]!, 1);
}

export interface Weighed<T> {
  option: T;
  value: number;
}

/** Every way to finish this 8-count, with what Coco expects the song to be worth after it. */
export function weighPlans(
  view: PlayerSnapshot,
  model: PartnerModel,
): { table: Table; plans: Weighed<Plan>[]; oddsFor: (plan: Plan) => Odds | null } {
  const table = readTable(view);
  const row = model.rows[view.songIndex] ?? [];
  const cache = new Map<string, Odds>();
  const danced = view.cardCatalog.findIndex((card) => card.id === view.turn.moveCardId);
  const odds = (floor: number, move: number) => {
    const added = move >= 0 ? move : danced;
    const key = `${floor}:${added}`;
    let known = cache.get(key);
    if (!known) {
      const echo = new Set(table.phraseMoves[table.role]);
      if (added >= 0) echo.add(added);
      known = oddsFrom(table, floor, echo);
      cache.set(key, known);
    }
    return known;
  };
  const plans = plansFrom(view, table).map((option) => {
    const outcome = resolve(view, table, option);
    if (outcome.lost) return { option, value: -view.shared.style - 5 };
    let ahead = 0;
    const banked = weighPlan(view, table, option, outcome, odds, (feature, amount) => {
      ahead += (row[feature] ?? 0) * amount;
    });
    return { option, value: banked + ahead };
  });
  return {
    table,
    plans,
    oddsFor: (plan) => {
      const { floor } = resolve(view, table, plan);
      return floor < 0 ? null : odds(floor, plan.move);
    },
  };
}

export function weighLessons(
  view: PlayerSnapshot,
  model: PartnerModel,
): { table: Table; lessons: Weighed<Lesson>[] } {
  const table = readTable(view);
  const row = model.rows[view.songIndex] ?? [];
  const at = (id: string) => view.cardCatalog.findIndex((card) => card.id === id);
  // The model names its cards, so a deck in another order still finds its own weights.
  const learned = view.cardCatalog.map((card) => model.cards.indexOf(card.id));
  const none: Lesson = { buy: -1, source: "beginner", learn: -1 };
  const buys: Lesson[] = [none];
  const learns = [-1];
  for (const action of view.legalActions) {
    if (action.type === "BUY_LESSON")
      buys.push({ buy: at(action.cardId), source: action.source, learn: -1 });
    if (action.type === "LEARN_FROM_PARTNER") learns.push(at(action.cardId));
  }
  const lessons = buys.flatMap((buy) =>
    learns.map((learn) => {
      const option = { ...buy, learn };
      let value = 0;
      weighLesson(view, table, learned, option, (feature, amount) => {
        value += (row[feature] ?? 0) * amount;
      });
      return { option, value };
    }),
  );
  return { table, lessons };
}

export { callPays };
export type { Table, Odds };
