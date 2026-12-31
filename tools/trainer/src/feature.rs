//! What each weight in a row stands for. packages/engine/src/judgement.ts emits the same facts at
//! the same indexes, so a change here is a change there, and means training again.
//!
//! "Partner can" features are shares: of all the hands the partner may hold, how many could.
//! `LOW` means one dropped call away from losing the dance, `LOWER` within two.

pub const COUNT: usize = 216;

/// Always 1: what the song is worth from here, all else equal.
pub const ALWAYS: usize = 0;
/// 1 at the Connection left, from 1 to 10.
pub const CONNECTION: usize = 0;
pub const MOST_CONNECTION: i32 = 10;
/// 1 at the length of the afinque run, from 1 to 5.
pub const AFINQUE: usize = 10;
pub const LONGEST_AFINQUE: usize = 5;

// How the phrase stands: its bonuses still to win.
pub const CLEAN: usize = 16;
pub const FLOURISHED: usize = 17;
pub const PARTNER_FLOURISHED: usize = 18;
pub const BOTH_FLOURISHED: usize = 19;
/// Per position: a Move was danced from it.
pub const DANCED_FROM: usize = 20;
pub const POSITIONS_DANCED: usize = 24;
/// Per position: it is the one on the floor.
pub const FLOOR: usize = 25;

// The call being made.
/// Per call: it is this one.
pub const CALL: usize = 30;
/// Per call: the partner can answer it.
pub const CALL_ANSWERED: usize = 37;
/// The Style an answer pays, times the share of hands that answer.
pub const ANSWER_PAYS: usize = 44;
/// The share of hands that must drop the call, alone and times what makes a drop hurt.
pub const DROPPED: usize = 45;
pub const DROPPED_LOW: usize = 46;
pub const DROPPED_LOWER: usize = 47;
pub const DROPPED_LOW_STYLE: usize = 48;
pub const DROPPED_CLEAN: usize = 55;
pub const DROPPED_AFINQUE: usize = 58;
pub const ANSWERED_AFINQUE: usize = 59;
/// No call was made: the partner can dance some Move.
pub const NO_CALL_ANY_MOVE: usize = 69;

/// The Style a lost dance would throw away, in fifties, when Connection is low.
pub const LOW_STYLE: usize = 49;
pub const LOWER_STYLE: usize = 50;

// What the partner can do next.
/// Dance a Move without a new Position; after a phrase ends, dance any Move at all.
pub const MOVE_FROM_FLOOR: usize = 51;
pub const ANY_MOVE: usize = 52;
pub const STRONG_MOVE: usize = 53;
pub const MOVE_AND_FLOURISH: usize = 54;
pub const POSE: usize = 56;
pub const RECOVERY: usize = 57;
/// The best Style in the partner's hand, on average: from this floor, from any floor they can
/// reach, and the Flourish alone.
pub const BEST_FROM_FLOOR: usize = 208;
pub const BEST_ANYWHERE: usize = 209;
pub const BEST_FLOURISH: usize = 210;

// Decks and money, once the lesson is taken.
/// Cards owned, in tens.
pub const DECK_SIZE: usize = 60;
pub const PARTNER_DECK_SIZE: usize = 61;
pub const MONEY: usize = 62;
pub const PARTNER_MONEY: usize = 63;
/// Next turn's money buys an intermediate or an advanced lesson.
pub const AFFORDS_INTERMEDIATE: usize = 64;
pub const AFFORDS_ADVANCED: usize = 65;
pub const PARTNER_AFFORDS_INTERMEDIATE: usize = 66;
pub const PARTNER_AFFORDS_ADVANCED: usize = 67;
/// The Lead took this round's private lesson, so the Follow cannot.
pub const LEFT_NO_PRIVATE_LESSON: usize = 68;
/// Per deck kind (`deck_kinds` in lesson_value.rs): the chance that a hand from the whole deck has one.
pub const DRAWS_KIND: usize = 70;
pub const PARTNER_DRAWS_KIND: usize = 75;
/// Per card: copies owned for every 8 cards of the deck.
pub const OWNS: usize = 80;
pub const PARTNER_OWNS: usize = 112;
/// Per deck kind: the chance that the next hand, from what is left of the draw pile, has one.
pub const NEXT_HAND_KIND: usize = 144;
pub const NEXT_HAND_POSITION: usize = 149;
/// The draw pile is too short for a hand, so the discards come back first.
pub const RESHUFFLES: usize = 150;
/// Per card: a lesson put it in the partner's hand.
pub const PARTNER_HOLDS_LESSON: usize = 151;
/// Per card: this lesson puts it in the player's next hand.
pub const HOLDS_LESSON: usize = 176;
