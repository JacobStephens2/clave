//! One song in progress: the piles, the table, the score, and the lesson that ends each turn.
//! How an 8-count is danced is in dance.rs.

use crate::content::{
    CardIndex, Content, Kind, PositionIndex, MAX_CARDS, PHRASE_LENGTH, SONG_LENGTH,
};
use crate::random::Random;

/// Roles index every pair of things: the Lead dances the even 8-counts, counting from 0.
pub const LEAD: usize = 0;
pub const FOLLOW: usize = 1;

const DISPLAY_SIZE: usize = 3;
const ADVANCED_OPENS_AT: usize = PHRASE_LENGTH;
const ADVANCED_DISPLAY_SIZE: usize = 2;

/// An ordered pile of cards, first card on top. Fixed in size, so a song never allocates.
#[derive(Clone, Copy)]
pub struct Pile {
    cards: [CardIndex; 40],
    size: u8,
}

impl Pile {
    pub const EMPTY: Pile = Pile {
        cards: [0; 40],
        size: 0,
    };

    pub fn of(cards: &[CardIndex]) -> Pile {
        let mut pile = Pile::EMPTY;
        for card in cards {
            pile.push(*card);
        }
        pile
    }

    #[inline]
    pub fn cards(&self) -> &[CardIndex] {
        &self.cards[..self.size as usize]
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.size as usize
    }

    #[inline]
    pub fn push(&mut self, card: CardIndex) {
        self.cards[self.size as usize] = card;
        self.size += 1;
    }

    pub fn put_on_top(&mut self, card: CardIndex) {
        let size = self.len();
        self.cards.copy_within(0..size, 1);
        self.cards[0] = card;
        self.size += 1;
    }

    pub fn take_top(&mut self) -> Option<CardIndex> {
        let top = *self.cards().first()?;
        let size = self.len();
        self.cards.copy_within(1..size, 0);
        self.size -= 1;
        Some(top)
    }

    pub fn remove(&mut self, card: CardIndex) {
        let place = self.cards().iter().position(|held| *held == card);
        let place = place.expect("the card to play or buy is not there");
        let size = self.len();
        self.cards.copy_within(place + 1..size, place);
        self.size -= 1;
    }

    pub fn shuffle(&mut self, random: &mut Random) {
        for last in (1..self.len()).rev() {
            self.cards.swap(last, random.below(last + 1));
        }
    }
}

/// How many copies of each card a player owns, wherever they are. This is public.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Deck {
    pub copies: [u8; MAX_CARDS],
    pub size: u8,
}

impl Deck {
    pub const EMPTY: Deck = Deck {
        copies: [0; MAX_CARDS],
        size: 0,
    };

    pub fn add(&mut self, card: CardIndex) {
        self.copies[card as usize] += 1;
        self.size += 1;
    }
}

/// A card on the table, and whose discard pile it goes back to.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Laid {
    pub card: CardIndex,
    pub owner: u8,
}

#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Table {
    pub position: Option<Laid>,
    pub move_card: Option<Laid>,
    pub flourish: Option<Laid>,
}

/// What happened so far this phrase. A new phrase starts from the default.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Phrase {
    pub stumbled: bool,
    pub dropped_call: bool,
    /// Bit masks: positions a Move was danced from, and roles that flourished or learned.
    pub positions_danced_from: u8,
    pub flourished_by: u8,
    pub learned_by: u8,
    pub pose_on_final_count: bool,
    /// The Moves each role danced, as bit masks over the card list.
    pub moves: [u32; 2],
}

/// The call over the 8-count about to be danced.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StandingCall {
    pub call: u8,
    /// The song card favoured this call when it was made.
    pub in_pocket: bool,
}

#[derive(Clone, Copy)]
pub struct Stall {
    pub display: Pile,
    pub deck: Pile,
}

impl Stall {
    fn show(&mut self, cards: usize) {
        for _ in 0..cards {
            if let Some(card) = self.deck.take_top() {
                self.display.push(card);
            }
        }
    }

    fn sell(&mut self, card: CardIndex) {
        self.display.remove(card);
        self.show(1);
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Progress {
    Playing,
    Completed,
    Lost,
}

#[derive(Clone)]
pub struct Song {
    /// The current 8-count, from 0 to 15.
    pub index: usize,
    pub progress: Progress,
    pub hand: [Pile; 2],
    pub draw_pile: [Pile; 2],
    pub discard_pile: [Pile; 2],
    pub decks: [Deck; 2],
    pub money: [i32; 2],
    pub table: Table,
    pub connection: i32,
    pub style: i32,
    pub afinque: usize,
    pub phrase: Phrase,
    /// A lead and a follow turn share one private (intermediate or advanced) lesson.
    pub private_lesson_taken: bool,
    /// The Moves each role danced this song, as bit masks over the card list.
    pub moves: [u32; 2],
    pub previous_move_from: Option<PositionIndex>,
    pub standing_call: Option<StandingCall>,
    pub intermediate: Stall,
    pub advanced: Stall,
    /// The lesson each player drew into the hand they hold. A purchase is public, so this is too.
    pub just_learned: [Option<CardIndex>; 2],
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Tier {
    Beginner = 0,
    Intermediate = 1,
    Advanced = 2,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Purchase {
    pub card: CardIndex,
    pub tier: Tier,
}

/// What a player does after dancing: buy one card, learn one Move from the partner, both, neither.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Lesson {
    pub buy: Option<Purchase>,
    pub learn: Option<CardIndex>,
}

impl Lesson {
    pub const NONE: Lesson = Lesson {
        buy: None,
        learn: None,
    };
}

/// A hand that can open the song: a Position, and a Move danced from it.
fn can_open(content: &Content, hand: &[CardIndex]) -> bool {
    let cards = || hand.iter().map(|card| content.card(*card));
    let positions = cards().filter(|card| card.kind == Kind::Position);
    let mut moves = positions.flat_map(|position| {
        cards()
            .map(|card| card.kind == Kind::Move && card.danced_from >> position.position & 1 == 1)
    });
    moves.any(|dances| dances)
}

impl Song {
    /// Shuffle, deal, and take the one mulligan a hand that cannot open is allowed.
    pub fn new(content: &Content, random: &mut Random) -> Song {
        let mut hand = [Pile::EMPTY; 2];
        let mut draw_pile = [Pile::EMPTY; 2];
        let mut decks = [Deck::EMPTY; 2];
        for role in [LEAD, FOLLOW] {
            let mut pile = Pile::of(&content.starters[role]);
            for card in pile.cards() {
                decks[role].add(*card);
            }
            pile.shuffle(random);
            if !can_open(content, &pile.cards()[..content.hand_size]) {
                pile.shuffle(random);
            }
            let (dealt, rest) = pile.cards().split_at(content.hand_size);
            hand[role] = Pile::of(dealt);
            draw_pile[role] = Pile::of(rest);
        }
        let mut shuffled = |cards: &[CardIndex]| {
            let mut deck = Pile::of(cards);
            deck.shuffle(random);
            Stall {
                display: Pile::EMPTY,
                deck,
            }
        };
        let mut intermediate = shuffled(&content.intermediate_deck);
        let advanced = shuffled(&content.advanced_deck);
        intermediate.show(DISPLAY_SIZE);
        Song {
            index: 0,
            progress: Progress::Playing,
            hand,
            draw_pile,
            discard_pile: [Pile::EMPTY; 2],
            decks,
            money: [
                content.starting_money + content.income_per_turn,
                content.starting_money,
            ],
            table: Table::default(),
            connection: content.initial_connection,
            style: content.initial_style,
            afinque: 0,
            phrase: Phrase::default(),
            private_lesson_taken: false,
            moves: [0; 2],
            previous_move_from: None,
            standing_call: None,
            intermediate,
            advanced,
            just_learned: [None; 2],
        }
    }

    #[inline]
    pub fn role(&self) -> usize {
        self.index & 1
    }

    #[inline]
    pub fn partner(&self) -> usize {
        1 - self.role()
    }

    #[inline]
    pub fn is_playing(&self) -> bool {
        self.progress == Progress::Playing
    }

    /// No call can be made over the 8-count after this one, and the phrase bonuses pay.
    #[inline]
    pub fn ends_phrase(&self) -> bool {
        self.index % PHRASE_LENGTH == PHRASE_LENGTH - 1
    }

    #[inline]
    pub fn is_last(&self) -> bool {
        self.index == SONG_LENGTH - 1
    }

    #[inline]
    pub fn floor(&self, content: &Content) -> Option<PositionIndex> {
        self.table
            .position
            .map(|laid| content.card(laid.card).position)
    }

    pub fn final_score(&self) -> i32 {
        match self.progress {
            Progress::Completed => self.style + self.connection,
            _ => 0,
        }
    }

    pub fn discard(&mut self, laid: Option<Laid>) {
        if let Some(Laid { card, owner }) = laid {
            self.discard_pile[owner as usize].push(card);
        }
    }

    pub fn clear_table(&mut self) {
        let Table {
            position,
            move_card,
            flourish,
        } = std::mem::take(&mut self.table);
        self.discard(position);
        self.discard(move_card);
        self.discard(flourish);
    }

    /// Every lesson the player who just danced could end the turn with.
    pub fn lessons(&self, content: &Content, lessons: &mut Vec<Lesson>) {
        lessons.clear();
        let role = self.role();
        let affordable = |tier: Tier| self.money[role] >= content.lesson_costs[tier as usize];
        let partner_moves = self.phrase.moves[self.partner()];
        let may_learn = self.phrase.learned_by >> role & 1 == 0;
        let mut offer = |buy: Option<Purchase>| {
            lessons.push(Lesson { buy, learn: None });
            for card in 0..content.cards.len() as CardIndex {
                if may_learn && partner_moves >> card & 1 == 1 {
                    lessons.push(Lesson {
                        buy,
                        learn: Some(card),
                    });
                }
            }
        };
        offer(None);
        if affordable(Tier::Beginner) {
            for card in &content.beginner_supply {
                offer(Some(Purchase {
                    card: *card,
                    tier: Tier::Beginner,
                }));
            }
        }
        if self.private_lesson_taken {
            return;
        }
        for (tier, stall) in [
            (Tier::Intermediate, &self.intermediate),
            (Tier::Advanced, &self.advanced),
        ] {
            let display = stall.display.cards();
            for (place, card) in display.iter().enumerate() {
                if affordable(tier) && !display[..place].contains(card) {
                    offer(Some(Purchase { card: *card, tier }));
                }
            }
        }
    }

    /// Take the lesson, draw the next hand, and pass the dance to the partner.
    pub fn take_lesson(&mut self, content: &Content, lesson: &Lesson, random: &mut Random) {
        let role = self.role();
        self.just_learned[role] = None;
        if let Some(card) = lesson.learn {
            self.discard_pile[role].push(card);
            self.decks[role].add(card);
            self.phrase.learned_by |= 1 << role;
        }
        if let Some(Purchase { card, tier }) = lesson.buy {
            self.money[role] -= content.lesson_costs[tier as usize];
            self.decks[role].add(card);
            match tier {
                Tier::Beginner => {}
                Tier::Intermediate => self.intermediate.sell(card),
                Tier::Advanced => self.advanced.sell(card),
            }
            self.private_lesson_taken |= tier != Tier::Beginner;
            if content.lesson_to_draw_top[tier as usize] {
                self.draw_pile[role].put_on_top(card);
                self.just_learned[role] = Some(card);
            } else {
                self.discard_pile[role].push(card);
            }
        }
        self.draw_hand(content, role, random);
        if self.ends_phrase() {
            self.style += self.phrase.bonus(content);
            self.clear_table();
            self.afinque = 0;
            if self.is_last() {
                self.progress = Progress::Completed;
                return;
            }
            self.phrase = Phrase::default();
        }
        self.index += 1;
        let next = self.role();
        self.money[next] += content.income_per_turn;
        if next == LEAD {
            self.private_lesson_taken = false;
        }
        if self.index == ADVANCED_OPENS_AT {
            self.advanced.show(ADVANCED_DISPLAY_SIZE);
        }
    }

    fn draw_hand(&mut self, content: &Content, role: usize, random: &mut Random) {
        let held = std::mem::replace(&mut self.hand[role], Pile::EMPTY);
        for card in held.cards() {
            self.discard_pile[role].push(*card);
        }
        while self.hand[role].len() < content.hand_size {
            if self.draw_pile[role].len() == 0 {
                self.draw_pile[role] = std::mem::replace(&mut self.discard_pile[role], Pile::EMPTY);
                self.draw_pile[role].shuffle(random);
            }
            match self.draw_pile[role].take_top() {
                Some(card) => self.hand[role].push(card),
                None => break,
            }
        }
    }
}

impl Phrase {
    /// The Style the phrase pays as it ends.
    pub fn bonus(&self, content: &Content) -> i32 {
        let pays = &content.phrase_bonuses;
        let positions = self.positions_danced_from.count_ones() as i32;
        let when = |earned: bool, style: i32| if earned { style } else { 0 };
        when(!self.stumbled && !self.dropped_call, pays.clean)
            + (positions - 1).max(0) * pays.variety_per_extra_position
            + when(self.flourished_by == 0b11, pays.shared_flair)
            + when(self.pose_on_final_count, pays.pose_finish)
    }
}
