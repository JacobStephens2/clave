import { z } from "zod";

export const CardIdSchema = z.string().regex(/^(pos|mov|flo|rec)_\d{3}$/);
export const SongIdSchema = z.string().regex(/^song_\d{3}$/);
// A call is a clause in rules.call.options, not a card: it has no art and no copies.
export const CallIdSchema = z.string().regex(/^call_\d{3}$/);
// A level is a named set of rule overrides in `levels`, not a card.
export const LevelIdSchema = z.string().regex(/^lvl_\d{3}$/);
export const TierSchema = z.enum(["B", "I", "A"]);
export const PositionSchema = z.enum(["Open", "Closed", "Half-Open", "Half-Closed"]);

const BaseCardSchema = z.object({
  id: CardIdSchema,
  name: z.string().min(1),
  tier: TierSchema,
});

export const PositionCardSchema = BaseCardSchema.extend({
  type: z.literal("position"),
  position: PositionSchema,
  // Extra Style for a Move danced from this Position. Never part of the Move's printed Style,
  // which is what "worth 3 Style or more" and "2 or less" read.
  moveStyle: z.number().int().positive().optional(),
});

export const MoveCardSchema = BaseCardSchema.extend({
  type: z.literal("move"),
  positions: z.array(PositionSchema).min(1),
  style: z.number().int().nonnegative(),
});

export const FlourishCardSchema = BaseCardSchema.extend({
  type: z.literal("flourish"),
  positions: z.union([z.literal("any"), z.array(PositionSchema).min(1)]),
  style: z.number().int().nonnegative(),
  pose: z.boolean().default(false),
});

export const RecoveryCardSchema = BaseCardSchema.extend({
  type: z.literal("recovery"),
  connectionCost: z.number().int().min(0).max(2),
});

export const DanceCardSchema = z.discriminatedUnion("type", [
  PositionCardSchema,
  MoveCardSchema,
  FlourishCardSchema,
  RecoveryCardSchema,
]);

export const BonusConditionSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("moveStyleAtMost"), value: z.number().int() }),
  z.object({ op: z.literal("moveStyleAtLeast"), value: z.number().int() }),
  z.object({ op: z.literal("moveFrom"), positions: z.array(PositionSchema).min(1) }),
  z.object({ op: z.literal("flourishPlayed") }),
  z.object({ op: z.literal("posePlayed") }),
  z.object({ op: z.literal("noPositionPlayed") }),
  z.object({ op: z.literal("samePositionAsPreviousMove") }),
  z.object({ op: z.literal("endsInPosition"), position: PositionSchema }),
  z.object({ op: z.literal("positionChanged") }),
  z.object({ op: z.literal("partnerPlayedMoveGame") }),
  z.object({ op: z.literal("partnerPlayedMovePhrase") }),
  z.object({ op: z.literal("cardsPlayedAtLeast"), value: z.number().int().positive() }),
  z.object({ op: z.literal("answeredCall") }),
]);

/** Every op the engine evaluates. The content test asserts the content asks for no other. */
export const IMPLEMENTED_OPS = [
  "moveStyleAtMost",
  "moveStyleAtLeast",
  "moveFrom",
  "flourishPlayed",
  "posePlayed",
  "noPositionPlayed",
  "samePositionAsPreviousMove",
  "endsInPosition",
  "positionChanged",
  "partnerPlayedMoveGame",
  "partnerPlayedMovePhrase",
  "cardsPlayedAtLeast",
  "answeredCall",
] as const;

export const CallSchema = z.object({
  id: CallIdSchema,
  name: z.string().min(1),
  // What the caller is asking for, in the second person: "dance your Move from Closed".
  ask: z.string().min(1),
  style: z.number().int().nonnegative(),
  condition: BonusConditionSchema,
});

export const BonusEffectSchema = z.object({
  style: z.number().int().nonnegative().default(0),
  connection: z.number().int().nonnegative().default(0),
});

export const SongCardSchema = z.object({
  id: SongIdSchema,
  number: z.number().int().min(1).max(16),
  section: z.enum(["Cuerpo", "Montuno"]),
  moment: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  // Absent on the 8-counts a call may not be made on (8 and 16). Optional, not defaulted, so
  // content stored before the call existed still hashes to the hash it was stored under.
  favouredCall: CallIdSchema.optional(),
  bonuses: z
    .array(
      z.object({
        condition: BonusConditionSchema,
        effect: BonusEffectSchema,
      }),
    )
    .min(1),
});

const CountedCardSchema = z.object({ cardId: CardIdSchema, count: z.number().int().positive() });

/** A named difficulty: the few rules it may override, and nothing else. */
export const LevelSchema = z.object({
  id: LevelIdSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  rules: z.strictObject({
    initialConnection: z.number().int().nonnegative().optional(),
    // 0 or null takes the cost out of the game.
    awkwardConnectionCost: z.number().int().nonnegative().nullable().optional(),
    missConnectionCost: z.number().int().nonnegative().optional(),
  }),
});

// Every field added since a release is `.optional()`, never `.default()`: the hash is taken over
// the parsed content, so a default would change the hash of every game already stored.
export const ContentSetSchema = z.object({
  version: z.literal(1),
  rules: z.object({
    initialConnection: z.number().int().nonnegative(),
    maximumConnection: z.number().int().positive(),
    initialStyle: z.number().int().nonnegative(),
    startingMoney: z.number().int().nonnegative(),
    incomePerTurn: z.number().int().nonnegative(),
    // Preserve older embedded content hashes when resuming saved games.
    startingPosition: PositionSchema.optional(),
    handSize: z.number().int().positive(),
    danceLimits: z.object({
      positions: z.number().int().positive(),
      moves: z.number().int().positive(),
      flourishes: z.number().int().positive(),
    }),
    stumble: z.object({ defaultConnectionCost: z.number().int().nonnegative() }),
    // What an 8-count costs when it ends with no Move danced, unless it stumbled, dropped its
    // call, or covered it. Absent: a basic is free.
    awkwardConnectionCost: z.number().int().positive().optional(),
    // That cost is spared when the 8-count took the hold: a Position played alone onto a floor
    // that was empty when the 8-count began. Absent: a hold alone always pays.
    awkwardFreeWhenHoldTaken: z.literal(true).optional(),
    lessonCosts: z.object({
      beginner: z.number().int().nonnegative(),
      intermediate: z.number().int().nonnegative(),
      advanced: z.number().int().nonnegative(),
    }),
    phraseBonuses: z.object({
      clean: z.number().int().nonnegative(),
      varietyPerExtraPosition: z.number().int().nonnegative(),
      sharedFlair: z.number().int().nonnegative(),
      poseFinish: z.number().int().nonnegative(),
    }),
    ratings: z
      .array(
        z.object({
          minimum: z.number().int().nonnegative(),
          name: z.string().min(1),
          description: z.string().min(1),
        }),
      )
      .min(1),
    // Which lessons land on top of your draw pile instead of in your discard pile. Absent
    // means none of them do, which is how every game stored before the call played.
    lessonToDrawTop: z
      .object({
        beginner: z.boolean().default(false),
        intermediate: z.boolean().default(false),
        advanced: z.boolean().default(false),
      })
      .optional(),
    // Absent: this content prints no calls, so the call is simply unavailable in that game.
    call: z
      .object({
        missConnectionCost: z.number().int().nonnegative(),
        inPocketStyle: z.number().int().nonnegative(),
        // The extra Style an answer earns at each number of links; its length is the cap.
        afinqueBonus: z.array(z.number().int().nonnegative()).min(1),
        resetAfinqueAtPhraseEnd: z.boolean(),
        options: z.array(CallSchema).min(1),
      })
      .optional(),
  }),
  cards: z.array(DanceCardSchema).min(1),
  decks: z.object({
    // Both players' starter, or the Lead's alone when `starterFollow` gives the Follow another.
    starter: z.array(CountedCardSchema),
    starterFollow: z.array(CountedCardSchema).optional(),
    beginnerSupply: z.array(CardIdSchema),
    intermediate: z.array(CountedCardSchema),
    advanced: z.array(CountedCardSchema),
    full: z.object({ lead: z.array(CountedCardSchema), follow: z.array(CountedCardSchema) }),
  }),
  song: z.object({
    id: z.literal("lloraras"),
    title: z.literal("Llorarás"),
    artist: z.literal("Oscar D'León"),
    cards: z.array(SongCardSchema).length(16),
  }),
  levels: z.array(LevelSchema).min(1).optional(),
  // The level a new game takes when none is chosen.
  defaultLevel: LevelIdSchema.optional(),
  // The level whose overrides these rules already carry. Absent: no level has been applied.
  level: LevelIdSchema.optional(),
});

export type CardId = z.infer<typeof CardIdSchema>;
export type SongId = z.infer<typeof SongIdSchema>;
export type CallId = z.infer<typeof CallIdSchema>;
export type LevelId = z.infer<typeof LevelIdSchema>;
export type Level = z.infer<typeof LevelSchema>;
export type Call = z.infer<typeof CallSchema>;
export type CallRules = NonNullable<z.infer<typeof ContentSetSchema>["rules"]["call"]>;
export type Position = z.infer<typeof PositionSchema>;
export type DanceCard = z.infer<typeof DanceCardSchema>;
export type MoveCard = z.infer<typeof MoveCardSchema>;
export type FlourishCard = z.infer<typeof FlourishCardSchema>;
export type SongCard = z.infer<typeof SongCardSchema>;
export type BonusCondition = z.infer<typeof BonusConditionSchema>;
export type BonusEffect = z.infer<typeof BonusEffectSchema>;
export type ContentSet = z.infer<typeof ContentSetSchema>;
