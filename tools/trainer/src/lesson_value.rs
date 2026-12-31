//! What a lesson is worth: the two decks, the two purses, and the hand to come.

use crate::content::{Content, Kind, STRONG_STYLE};
use crate::feature;
use crate::song::{Deck, Lesson, Song, Tier, LEAD};
use crate::value::{Features, Row, Scratch};

/// The hand size the draw-chance features are defined for, as in judgement.ts.
const HAND_SIZE: i32 = 4;

/// The chance that a hand from `size` cards holds one of `wanted` of them.
fn draw_chance(size: i32, wanted: i32) -> f32 {
    if size <= 0 || wanted <= 0 {
        return 0.0;
    }
    let mut misses = 1.0;
    for drawn in 0..HAND_SIZE {
        misses *= (size - wanted - drawn).max(0) as f32 / (size - drawn).max(1) as f32;
    }
    1.0 - misses
}

/// Whether a card counts as a Move, a strong Move, a Flourish, a Pose, a Recovery.
fn kinds_of(content: &Content, card: usize) -> [i32; 5] {
    let card = &content.cards[card];
    match card.kind {
        Kind::Move => [1, (card.style >= STRONG_STYLE) as i32, 0, 0, 0],
        Kind::Flourish => [0, 0, 1, card.pose as i32, 0],
        Kind::Recovery => [0, 0, 0, 0, 1],
        Kind::Position => [0; 5],
    }
}

fn deck_kinds(content: &Content, copies: &[u8]) -> [i32; 5] {
    let mut kinds = [0; 5];
    for (card, copies) in copies.iter().enumerate().take(content.cards.len()) {
        for (count, is_kind) in kinds.iter_mut().zip(kinds_of(content, card)) {
            *count += is_kind * *copies as i32;
        }
    }
    kinds
}

/// Add what the turn's lesson leaves behind: both decks, both purses, the hand to come.
pub fn add_lesson_features(
    content: &Content,
    song: &Song,
    lesson: &Lesson,
    features: &mut Features,
) {
    let (role, partner) = (song.role(), song.partner());
    let mut deck = song.decks[role];
    let mut money = song.money[role];
    let mut private_taken = song.private_lesson_taken;
    let mut on_top = None;
    if let Some(card) = lesson.learn {
        deck.add(card);
    }
    if let Some(bought) = lesson.buy {
        deck.add(bought.card);
        money -= content.lesson_costs[bought.tier as usize];
        private_taken |= bought.tier != Tier::Beginner;
        on_top = content.lesson_to_draw_top[bought.tier as usize].then_some(bought.card);
    }
    let partner_deck = &song.decks[partner];
    let affords = |money: i32, tier: Tier| {
        money + content.income_per_turn >= content.lesson_costs[tier as usize]
    };
    let share = |deck: &Deck, card: usize| deck.copies[card] as f32 * 8.0 / deck.size as f32;

    features.add(feature::ALWAYS, 1.0);
    for card in 0..content.cards.len() {
        features.add(feature::OWNS + card, share(&deck, card));
        features.add(feature::PARTNER_OWNS + card, share(partner_deck, card));
    }
    features.add(feature::DECK_SIZE, deck.size as f32 / 10.0);
    features.add(feature::PARTNER_DECK_SIZE, partner_deck.size as f32 / 10.0);
    let partner_money = song.money[partner];
    features.add(feature::MONEY, money as f32);
    features.add(feature::PARTNER_MONEY, partner_money as f32);
    features.add_flag(
        feature::AFFORDS_INTERMEDIATE,
        affords(money, Tier::Intermediate),
    );
    features.add_flag(feature::AFFORDS_ADVANCED, affords(money, Tier::Advanced));
    features.add_flag(
        feature::PARTNER_AFFORDS_INTERMEDIATE,
        affords(partner_money, Tier::Intermediate),
    );
    features.add_flag(
        feature::PARTNER_AFFORDS_ADVANCED,
        affords(partner_money, Tier::Advanced),
    );
    features.add_flag(
        feature::LEFT_NO_PRIVATE_LESSON,
        private_taken && role == LEAD,
    );
    let kinds = deck_kinds(content, &deck.copies);
    let partner_kinds = deck_kinds(content, &partner_deck.copies);
    for kind in 0..kinds.len() {
        let chance = draw_chance(deck.size as i32, kinds[kind]);
        let partner_chance = draw_chance(partner_deck.size as i32, partner_kinds[kind]);
        features.add(feature::DRAWS_KIND + kind, chance);
        features.add(feature::PARTNER_DRAWS_KIND + kind, partner_chance);
    }

    let draw_pile = song.draw_pile[role].cards();
    let left = draw_pile.len() as i32;
    if left >= HAND_SIZE {
        let mut copies = Deck::EMPTY;
        let mut positions = 0;
        for card in draw_pile {
            copies.add(*card);
            positions += (content.card(*card).kind == Kind::Position) as i32;
        }
        for (kind, count) in deck_kinds(content, &copies.copies).into_iter().enumerate() {
            features.add(feature::NEXT_HAND_KIND + kind, draw_chance(left, count));
        }
        features.add(feature::NEXT_HAND_POSITION, draw_chance(left, positions));
    } else {
        features.add(feature::RESHUFFLES, 1.0);
    }
    if let Some(card) = on_top {
        features.add(feature::HOLDS_LESSON + card as usize, 1.0);
    }
    if let Some(card) = song.just_learned[partner] {
        features.add(feature::PARTNER_HOLDS_LESSON + card as usize, 1.0);
    }
}

/// The part of a deck's value that a new card changes.
#[derive(Clone, Copy)]
struct DeckValue {
    size: i32,
    owned: f32,
    kinds: [i32; 5],
}

impl DeckValue {
    fn of(content: &Content, deck: &Deck, row: &Row) -> DeckValue {
        let mut owned = 0.0;
        for card in 0..content.cards.len() {
            owned += row[feature::OWNS + card] * deck.copies[card] as f32;
        }
        DeckValue {
            size: deck.size as i32,
            owned,
            kinds: deck_kinds(content, &deck.copies),
        }
    }

    fn add(&mut self, content: &Content, card: usize, row: &Row) {
        self.size += 1;
        self.owned += row[feature::OWNS + card];
        for (count, is_kind) in self.kinds.iter_mut().zip(kinds_of(content, card)) {
            *count += is_kind;
        }
    }

    fn weigh(&self, row: &Row) -> f32 {
        let size = self.size as f32;
        let mut value = self.owned * 8.0 / size + row[feature::DECK_SIZE] * size / 10.0;
        for (kind, count) in self.kinds.iter().enumerate() {
            value += row[feature::DRAWS_KIND + kind] * draw_chance(self.size, *count);
        }
        value
    }
}

/// List every lesson, and what the song is expected to be worth after each. The same sum as
/// `add_lesson_features` weighed, but only what the lesson changes is added up again.
pub fn score_lessons(content: &Content, song: &Song, weights: &[Row], scratch: &mut Scratch) {
    let Scratch {
        lessons, scores, ..
    } = scratch;
    song.lessons(content, lessons);
    scores.clear();
    let row = &weights[song.index];
    let role = song.role();
    let mut features = Features::new();
    add_lesson_features(content, song, &Lesson::NONE, &mut features);
    let no_lesson = features.weigh(row);

    let deck = DeckValue::of(content, &song.decks[role], row);
    let deck_value = deck.weigh(row);
    let purse_value = |money: i32, private_taken: bool| -> f32 {
        let when = |is_true: bool, index: usize| if is_true { row[index] } else { 0.0 };
        let next = money + content.income_per_turn;
        let [_, intermediate, advanced] = content.lesson_costs;
        row[feature::MONEY] * money as f32
            + when(next >= intermediate, feature::AFFORDS_INTERMEDIATE)
            + when(next >= advanced, feature::AFFORDS_ADVANCED)
            + when(
                private_taken && role == LEAD,
                feature::LEFT_NO_PRIVATE_LESSON,
            )
    };
    let purse = purse_value(song.money[role], song.private_lesson_taken);
    for lesson in lessons.iter() {
        if *lesson == Lesson::NONE {
            scores.push(no_lesson);
            continue;
        }
        let mut new_deck = deck;
        for card in [lesson.buy.map(|bought| bought.card), lesson.learn]
            .into_iter()
            .flatten()
        {
            new_deck.add(content, card as usize, row);
        }
        let mut value = no_lesson - deck_value + new_deck.weigh(row);
        if let Some(bought) = lesson.buy {
            let tier = bought.tier as usize;
            let private_taken = song.private_lesson_taken || bought.tier != Tier::Beginner;
            value +=
                purse_value(song.money[role] - content.lesson_costs[tier], private_taken) - purse;
            if content.lesson_to_draw_top[tier] {
                value += row[feature::HOLDS_LESSON + bought.card as usize];
            }
        }
        scores.push(value);
    }
}
