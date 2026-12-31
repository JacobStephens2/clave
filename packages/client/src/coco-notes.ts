import { adviseCall, type PlayerSnapshot } from "@clave/engine";

/**
 * What Coco has to say about how the couple asks. Every number is weighed from the snapshot of
 * the player who was asking, over every hand their partner's public deck allows, so a note can
 * neither know nor give away a card in anyone's hand.
 */

/** Points from which another ending is worth calling a different choice, not a leaning. */
const MATTERS = 1.5;

/** One 8-count the person ended, beside how Coco would have ended it. */
export interface AskNote {
  readonly songIndex: number;
  /** The call made, or null for taking the song and asking nothing. */
  readonly asked: string | null;
  readonly best: string | null;
  /** Points the choice was expected to cost against Coco's. */
  readonly behind: number;
  /** How often Coco could answer, and for what: Coco's own ask, or the one made if it had none. */
  readonly chance: number;
  readonly pays: number;
  /** What the song card would have paid. */
  readonly song: { readonly style: number; readonly connection: number } | null;
  /** Only taking the song's Connection kept the couple dancing. */
  readonly saves: boolean;
}

/** A call Coco made, and what the person's deck made of it. */
export interface CocoAsk {
  readonly songIndex: number;
  readonly chance: number;
  readonly pays: number;
}

export interface CocoNotes {
  readonly asks: readonly AskNote[];
  /** Coco's latest call, or null when its last 8-count ended without one. */
  readonly coco: CocoAsk | null;
}

export const NO_NOTES: CocoNotes = { asks: [], coco: null };

type Rules = PlayerSnapshot["rules"];

/** The person's 8-count as Coco sees it, from just before it ended; null with no real choice. */
function askNote(before: PlayerSnapshot, asked: string | null): AskNote | null {
  const advice = adviseCall(before);
  const made = advice.find((entry) => entry.callId === asked);
  // Nothing to say where nothing could be asked, or where every ending loses the dance.
  if (!made || advice.length < 2 || before.turn.ifEndedNow?.lost) return null;
  const best = made.behind > 0 ? advice[0]! : made;
  const about = best.callId === null ? made : best;
  const { songBonus } = before.turn;
  return {
    songIndex: before.songIndex,
    asked,
    best: best.callId,
    behind: made.behind,
    chance: about.chance,
    pays: about.pays,
    song: songBonus && { style: songBonus.style, connection: songBonus.connection },
    saves: before.turn.ifCalledNow?.lost ?? false,
  };
}

/** The notes once the person has ended this 8-count. An 8-count danced again is noted again. */
export function notedAsk(
  notes: CocoNotes,
  before: PlayerSnapshot,
  asked: string | null,
): CocoNotes {
  const note = askNote(before, asked);
  const kept = forgetAsk(notes, before.songIndex);
  return note ? { ...kept, asks: [...kept.asks, note] } : kept;
}

/** The notes without this 8-count, which the person took back. */
export const forgetAsk = (notes: CocoNotes, songIndex: number): CocoNotes => ({
  ...notes,
  asks: notes.asks.filter((note) => note.songIndex !== songIndex),
});

/** The notes once Coco has ended its own 8-count, read from Coco's snapshot before it did. */
export function notedCoco(
  notes: CocoNotes,
  before: PlayerSnapshot,
  asked: string | null,
): CocoNotes {
  const made = asked === null ? null : adviseCall(before).find(({ callId }) => callId === asked);
  return {
    ...notes,
    coco: made ? { songIndex: before.songIndex, chance: made.chance, pays: made.pays } : null,
  };
}

const sentence = (words: string) => `${words[0]!.toUpperCase()}${words.slice(1)}.`;

/** "nearly always", or the chance in tenths, which is as fine as anyone plans a dance. */
function often(chance: number): string {
  if (chance > 0.95) return "nearly always";
  if (chance < 0.05) return "hardly ever";
  const tenths = Math.min(9, Math.max(1, Math.round(chance * 10)));
  return `about ${tenths} ${tenths === 1 ? "time" : "times"} in 10`;
}

const callName = (rules: Rules, id: string) =>
  `“${rules.call?.options.find((option) => option.id === id)?.name ?? "that"}”`;

function songWords(song: NonNullable<AskNote["song"]>): string {
  return [
    song.style > 0 ? `+${song.style} Style` : null,
    song.connection > 0 ? `+${song.connection} Connection` : null,
  ]
    .filter(Boolean)
    .join(" and ");
}

/** Why Coco would have ended the 8-count its way. */
function reason(note: AskNote, rules: Rules): string {
  const likely = note.chance >= 0.5;
  if (note.best !== null) {
    const pays = note.pays > 0 ? `, for ${note.pays} Style` : "";
    return note.chance > 0.95 || note.chance < 0.05
      ? `I could ${often(note.chance)} answer that${pays}`
      : `I could answer that ${often(note.chance)}${pays}`;
  }
  if (note.song) {
    const song = songWords(note.song);
    if (note.saves) return `${song} keeps us dancing`;
    if (note.asked === null) return `${song} now beats any ask here`;
    return `${song} now beats ${likely ? "waiting on my answer" : "an ask I’d likely miss"}`;
  }
  const miss = rules.call?.missConnectionCost ?? 0;
  if (note.asked === null || miss === 0) return "no ask was worth the risk here";
  return likely
    ? `a miss would cost us ${miss} Connection`
    : `I’d likely miss ${callName(rules, note.asked)}, and that costs ${miss} Connection`;
}

/** Coco's one line on how the person ended an 8-count. */
export function askLine(note: AskNote, rules: Rules): string {
  const why = reason(note, rules);
  if (note.asked === note.best)
    return `Just what I’d have ${note.best === null ? "done" : "asked"}. ${sentence(why)}`;
  const mine = note.best === null ? null : callName(rules, note.best);
  if (note.behind < MATTERS)
    return `Good ${note.asked === null ? "choice" : "ask"}. I’d have leaned to ${
      mine ?? (note.song ? "the song" : "asking nothing")
    }: ${why}.`;
  return `I’d have ${mine ? `asked ${mine}` : note.song ? "taken the song" : "asked nothing"}: ${why}.`;
}

/** Why Coco made its call, from the person's public deck. */
export function cocoAskLine({ chance, pays }: CocoAsk): string {
  if (chance >= 0.5)
    return chance > 0.95
      ? "Your deck nearly always answers that."
      : `Your deck answers that ${often(chance)}.`;
  return `It’s a stretch for your deck, but it pays ${pays} Style.`;
}

/** The three 8-counts where asking differently mattered most, in the order they were danced. */
export const keyAsks = (notes: CocoNotes): readonly AskNote[] =>
  notes.asks
    .filter((note) => note.behind >= MATTERS)
    .sort((left, right) => right.behind - left.behind)
    .slice(0, 3)
    .sort((left, right) => left.songIndex - right.songIndex);

/** What the person did, for a line read long after the 8-count. */
export function askedWords(note: AskNote, rules: Rules): string {
  if (note.asked !== null) return `You asked ${callName(rules, note.asked)}.`;
  return note.song ? "You took the song." : "You asked nothing.";
}

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isCall = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

function isAskNote(value: unknown): value is AskNote {
  if (typeof value !== "object" || value === null) return false;
  const note = value as Partial<Record<keyof AskNote, unknown>>;
  const song = note.song as Partial<Record<"style" | "connection", unknown>> | null | undefined;
  return (
    [note.songIndex, note.behind, note.chance, note.pays].every(isNumber) &&
    isCall(note.asked) &&
    isCall(note.best) &&
    typeof note.saves === "boolean" &&
    (song === null ||
      (typeof song === "object" && isNumber(song.style) && isNumber(song.connection)))
  );
}

/** Notes out of storage. Anything unreadable is dropped: a note is never worth a saved dance. */
export function storedNotes(value: unknown): CocoNotes {
  if (typeof value !== "object" || value === null) return NO_NOTES;
  const { asks, coco } = value as { asks?: unknown; coco?: Partial<CocoAsk> | null };
  return {
    asks: Array.isArray(asks) ? asks.filter(isAskNote) : [],
    coco:
      coco && [coco.songIndex, coco.chance, coco.pays].every(isNumber) ? (coco as CocoAsk) : null,
  };
}
