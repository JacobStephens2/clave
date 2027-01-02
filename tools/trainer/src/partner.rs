//! What the partner's hidden hand can do, judged from public knowledge alone: the cards they own,
//! less those on the table, dealt every way that is possible.

use crate::content::{
    CardIndex, Condition, Content, Kind, PositionIndex, MAX_CALLS, MAX_CARDS, STRONG_STYLE,
};
use crate::random::Random;
use crate::song::{Laid, Song};

/// Past this many possible hands, training looks at a sample of this size instead. The game
/// itself looks at them all.
pub const SAMPLED_HANDS: usize = 160;

/// What one possible hand could do. Every mask is a set of positions.
#[derive(Clone, Copy, Default)]
struct Hand {
    /// Positions it could put on the floor.
    positions: u8,
    /// Positions one of its Moves, strong Moves, Flourishes or Poses may be danced from.
    moves: u8,
    strong_moves: u8,
    flourishes: u8,
    poses: u8,
    /// For a call that asks for a Move worth so much Style: where such a Move may be danced.
    worth_enough: [u8; MAX_CALLS],
    recovery: bool,
    /// Its cards, as a bit mask over the card list.
    cards: u32,
    /// The best Style of a Move from each position, plus 1 so that 0 says there is none.
    best_move: [u8; 4],
    best_flourish: [u8; 4],
}

impl Hand {
    fn of(content: &Content, index: CardIndex) -> Hand {
        let card = content.card(index);
        let mut hand = Hand {
            cards: 1 << index,
            ..Hand::default()
        };
        let danced_from = (0..4).filter(|position| card.danced_from >> position & 1 == 1);
        match card.kind {
            Kind::Position => hand.positions = 1 << card.position,
            Kind::Recovery => hand.recovery = true,
            Kind::Move => {
                hand.moves = card.danced_from;
                if card.style >= STRONG_STYLE {
                    hand.strong_moves = card.danced_from;
                }
                for position in danced_from {
                    let style = card.style + content.move_style_from[position];
                    hand.best_move[position] = 1 + style as u8;
                }
                for (call, worth_enough) in content.calls.iter().zip(&mut hand.worth_enough) {
                    if matches!(call.condition, Condition::MoveStyleAtLeast(least) if card.style >= least)
                    {
                        *worth_enough = card.danced_from;
                    }
                }
            }
            Kind::Flourish => {
                hand.flourishes = card.danced_from;
                if card.pose {
                    hand.poses = card.danced_from;
                }
                for position in danced_from {
                    hand.best_flourish[position] = card.style as u8;
                }
            }
        }
        hand
    }

    fn with(&self, other: &Hand) -> Hand {
        let mut hand = *self;
        hand.positions |= other.positions;
        hand.moves |= other.moves;
        hand.strong_moves |= other.strong_moves;
        hand.flourishes |= other.flourishes;
        hand.poses |= other.poses;
        hand.recovery |= other.recovery;
        hand.cards |= other.cards;
        for call in 0..MAX_CALLS {
            hand.worth_enough[call] |= other.worth_enough[call];
        }
        for position in 0..4 {
            hand.best_move[position] = hand.best_move[position].max(other.best_move[position]);
            hand.best_flourish[position] =
                hand.best_flourish[position].max(other.best_flourish[position]);
        }
        hand
    }

    /// The most Style its Move and Flourish could print together, danced from one of `positions`.
    #[inline]
    fn best_style(&self, positions: u8) -> u32 {
        let mut best = 0;
        for position in 0..4 {
            if positions >> position & 1 == 1 && self.best_move[position] > 0 {
                best = best.max(self.best_move[position] - 1 + self.best_flourish[position]);
            }
        }
        best as u32
    }
}

/// Over all the hands the partner may hold, the share that can do each thing (and the average
/// best Style). The features in feature.rs of the same names say what each is.
#[derive(Clone, Copy, Default)]
pub struct Odds {
    pub answers: [f32; MAX_CALLS],
    /// Cannot answer, and holds no Recovery to cover the call with.
    pub drops: [f32; MAX_CALLS],
    pub move_from_floor: f32,
    pub any_move: f32,
    pub strong_move: f32,
    pub move_and_flourish: f32,
    pub pose: f32,
    pub recovery: f32,
    pub best_from_floor: f32,
    pub best_anywhere: f32,
    pub best_flourish: f32,
}

/// The partner's possible hands in one state of the song. The odds depend only on the floor and
/// the Move a plan leaves behind, which many plans share, so they are kept.
pub struct Partner<'a> {
    content: &'a Content,
    /// The Moves this player has danced this phrase, which "Echo me" may ask for.
    danced: u32,
    hands: Vec<Hand>,
    by_floor: [Option<Odds>; 5],
    by_floor_and_move: [[Option<Odds>; MAX_CARDS + 1]; 5],
}

impl<'a> Partner<'a> {
    pub fn new(content: &'a Content, song: &Song, most_hands: usize) -> Partner<'a> {
        Partner {
            content,
            danced: song.phrase.moves[song.role()],
            hands: possible_hands(content, song, most_hands),
            by_floor: [None; 5],
            by_floor_and_move: [[None; MAX_CARDS + 1]; 5],
        }
    }

    /// The odds once a plan leaves `floor` on the table and has danced `move_card`.
    pub fn odds(&mut self, floor: Option<PositionIndex>, move_card: Option<CardIndex>) -> Odds {
        let floor_slot = floor.map_or(0, |floor| floor as usize + 1);
        let move_slot = move_card.map_or(0, |card| card as usize + 1);
        if let Some(odds) = self.by_floor_and_move[floor_slot][move_slot] {
            return odds;
        }
        let mut odds = match self.by_floor[floor_slot] {
            Some(odds) => odds,
            None => self.odds_from(floor),
        };
        self.by_floor[floor_slot] = Some(odds);
        if let Some(floor) = floor {
            let danced = self.danced | move_card.map_or(0, |card| 1 << card);
            self.add_echo_odds(floor, danced, &mut odds);
        }
        self.by_floor_and_move[floor_slot][move_slot] = Some(odds);
        odds
    }

    /// Everything but the calls to echo a Move, which depend on the Moves danced too. With no
    /// floor the phrase is over and there is no call.
    fn odds_from(&self, floor: Option<PositionIndex>) -> Odds {
        let calls = &self.content.calls;
        let here = floor.map_or(0, |floor| 1 << floor);
        let mut answers = [0u32; MAX_CALLS];
        let mut drops = [0u32; MAX_CALLS];
        let [mut move_from_floor, mut any_move, mut strong_move, mut move_and_flourish] = [0u32; 4];
        let [mut pose, mut recovery] = [0u32; 2];
        let [mut best_from_floor, mut best_anywhere, mut best_flourish] = [0u32; 3];
        for hand in &self.hands {
            let reach = here | hand.positions;
            let can_dance = hand.moves & reach != 0;
            let can_flourish = hand.moves & hand.flourishes & reach != 0;
            let can_pose = hand.moves & hand.poses & reach != 0;
            any_move += can_dance as u32;
            strong_move += (hand.strong_moves & reach != 0) as u32;
            move_and_flourish += can_flourish as u32;
            pose += can_pose as u32;
            recovery += hand.recovery as u32;
            best_anywhere += hand.best_style(reach);
            let Some(floor) = floor else { continue };
            let stays = hand.moves & here != 0;
            move_from_floor += stays as u32;
            best_from_floor += hand.best_style(here);
            if hand.best_move[floor as usize] > 0 {
                best_flourish += hand.best_flourish[floor as usize] as u32;
            }
            for (index, call) in calls.iter().enumerate() {
                let answered = match call.condition {
                    Condition::MoveStyleAtLeast(_) => hand.worth_enough[index] & reach != 0,
                    Condition::MoveFrom(positions) => hand.moves & reach & positions != 0,
                    Condition::FlourishPlayed => can_flourish,
                    Condition::PosePlayed => can_pose,
                    // Change before the Move, or after it.
                    Condition::PositionChanged => {
                        hand.moves & hand.positions & !here != 0
                            || stays && hand.positions & !here != 0
                    }
                    _ => can_dance,
                };
                answers[index] += answered as u32;
                drops[index] += (!answered && !hand.recovery) as u32;
            }
        }
        let share = |hands: u32| hands as f32 / self.hands.len() as f32;
        Odds {
            answers: answers.map(share),
            drops: drops.map(share),
            move_from_floor: share(move_from_floor),
            any_move: share(any_move),
            strong_move: share(strong_move),
            move_and_flourish: share(move_and_flourish),
            pose: share(pose),
            recovery: share(recovery),
            best_from_floor: share(best_from_floor),
            best_anywhere: share(best_anywhere),
            best_flourish: share(best_flourish),
        }
    }

    /// `danced` is the set of Moves the partner would be asked to repeat one of.
    fn add_echo_odds(&self, floor: PositionIndex, danced: u32, odds: &mut Odds) {
        for (index, call) in self.content.calls.iter().enumerate() {
            if !matches!(call.condition, Condition::PartnerPlayedMovePhrase) {
                continue;
            }
            let (mut answers, mut drops) = (0u32, 0u32);
            for hand in &self.hands {
                let mut echoes = hand.cards & danced;
                let mut danced_from = 0;
                while echoes != 0 {
                    danced_from |= self.content.cards[echoes.trailing_zeros() as usize].danced_from;
                    echoes &= echoes - 1;
                }
                let answered = danced_from & (1 << floor | hand.positions) != 0;
                answers += answered as u32;
                drops += (!answered && !hand.recovery) as u32;
            }
            odds.answers[index] = answers as f32 / self.hands.len() as f32;
            odds.drops[index] = drops as f32 / self.hands.len() as f32;
        }
    }
}

fn possible_hands(content: &Content, song: &Song, most_hands: usize) -> Vec<Hand> {
    let partner = song.partner();
    let deck = &song.decks[partner];
    let mut unseen = deck.copies;
    for laid in [
        song.table.position,
        song.table.move_card,
        song.table.flourish,
    ] {
        if let Some(Laid { card, .. }) = laid.filter(|laid| laid.owner as usize == partner) {
            unseen[card as usize] -= 1;
        }
    }
    let mut known = Hand::default();
    let mut to_deal = song.hand[partner].len();
    if let Some(card) = song.just_learned[partner] {
        unseen[card as usize] -= 1;
        known = Hand::of(content, card);
        to_deal -= 1;
    }
    let mut cards: Vec<Hand> = Vec::with_capacity(deck.size as usize);
    for (card, copies) in unseen.iter().enumerate().filter(|(_, copies)| **copies > 0) {
        let card = Hand::of(content, card as CardIndex);
        cards.extend(std::iter::repeat_n(card, *copies as usize));
    }
    let to_deal = to_deal.min(cards.len());

    let ways = (0..to_deal).fold(1, |ways, dealt| ways * (cards.len() - dealt) / (dealt + 1));
    let mut hands = Vec::with_capacity(ways.min(most_hands));
    if ways <= most_hands {
        deal_every_way(&cards, known, to_deal, &mut hands);
        return hands;
    }
    // The sample is a function of the state, so that the same choice is always judged the same.
    let mut random = Random::new(
        (song.index as u64) << 32
            ^ song.style as u64
            ^ (deck.size as u64) << 20
            ^ (song.connection as u64) << 40,
    );
    for _ in 0..most_hands {
        let mut hand = known;
        for dealt in 0..to_deal {
            let drawn = dealt + random.below(cards.len() - dealt);
            cards.swap(dealt, drawn);
            hand = hand.with(&cards[dealt]);
        }
        hands.push(hand);
    }
    hands
}

fn deal_every_way(cards: &[Hand], hand: Hand, to_deal: usize, hands: &mut Vec<Hand>) {
    if to_deal == 0 {
        hands.push(hand);
        return;
    }
    for next in 0..=cards.len() - to_deal {
        deal_every_way(
            &cards[next + 1..],
            hand.with(&cards[next]),
            to_deal - 1,
            hands,
        );
    }
}
