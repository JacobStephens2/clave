//! One 8-count: every way to dance it, and what each way does by the rulebook.

use crate::content::{Call, CardIndex, Condition, Content, Kind, PositionIndex};
use crate::song::{Laid, Phrase, Pile, Progress, Song, StandingCall};

/// A whole 8-count: every card played, then the call that ends it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plan {
    pub stumble: bool,
    /// The Recovery that softens a stumble.
    pub recovery: Option<CardIndex>,
    /// The Recovery that covers the standing call.
    pub cover: Option<CardIndex>,
    /// A Position played before the Move, over another Position or an empty floor. Taking a hold
    /// gives up the song card's bonus.
    pub hold: Option<CardIndex>,
    /// A Position played together with the Move, onto an empty floor.
    pub open: Option<CardIndex>,
    pub move_card: Option<CardIndex>,
    /// A Position played after the Move.
    pub transition: Option<CardIndex>,
    pub flourish: Option<CardIndex>,
    pub call: Option<u8>,
}

impl Plan {
    /// An awkward 8-count: no card played and no call made.
    pub const NOTHING: Plan = Plan {
        stumble: false,
        recovery: None,
        cover: None,
        hold: None,
        open: None,
        move_card: None,
        transition: None,
        flourish: None,
        call: None,
    };

    pub fn cards(&self) -> impl Iterator<Item = CardIndex> {
        let before = [self.recovery, self.cover, self.hold, self.open];
        let after = [self.move_card, self.transition, self.flourish];
        before.into_iter().chain(after).flatten()
    }

    /// The same cards, whatever the call.
    pub fn plays_as(&self, other: &Plan) -> bool {
        Plan {
            call: None,
            ..*self
        } == Plan {
            call: None,
            ..*other
        }
    }
}

#[derive(Clone, Copy)]
pub struct Outcome {
    /// Style earned, before any phrase bonus.
    pub style: i32,
    /// Connection left.
    pub connection: i32,
    pub afinque: usize,
    /// The position the floor is left in, and the one the Move was danced from.
    pub floor: Option<PositionIndex>,
    pub from: Option<PositionIndex>,
    pub answered: bool,
    pub dropped: bool,
    pub lost: bool,
}

/// What a condition may ask about an 8-count.
struct Danced<'a> {
    content: &'a Content,
    song: &'a Song,
    plan: &'a Plan,
    from: Option<PositionIndex>,
    floor: Option<PositionIndex>,
    changed_position: bool,
    positions_played: i32,
    cards_played: i32,
    answered: bool,
}

impl Danced<'_> {
    fn meets(&self, condition: Condition) -> bool {
        let is_in = |position: Option<PositionIndex>, mask: u8| {
            position.is_some_and(|position| mask >> position & 1 == 1)
        };
        let move_style = || {
            self.plan
                .move_card
                .map(|card| self.content.card(card).style)
        };
        let partner = self.song.partner();
        let partner_danced = |moves: [u32; 2]| {
            self.plan
                .move_card
                .is_some_and(|card| moves[partner] >> card & 1 == 1)
        };
        match condition {
            Condition::MoveStyleAtMost(most) => move_style().is_some_and(|style| style <= most),
            Condition::MoveStyleAtLeast(least) => move_style().is_some_and(|style| style >= least),
            Condition::MoveFrom(mask) => is_in(self.from, mask),
            Condition::FlourishPlayed => self.plan.flourish.is_some(),
            Condition::PosePlayed => poses(self.content, self.plan),
            Condition::NoPositionPlayed => self.positions_played == 0,
            Condition::SamePositionAsPreviousMove => {
                self.from.is_some() && self.from == self.song.previous_move_from
            }
            Condition::EndsInPosition(mask) => is_in(self.floor, mask),
            Condition::PositionChanged => self.changed_position,
            Condition::PartnerPlayedMoveGame => partner_danced(self.song.moves),
            Condition::PartnerPlayedMovePhrase => partner_danced(self.song.phrase.moves),
            Condition::CardsPlayedAtLeast(least) => self.cards_played >= least,
            Condition::AnsweredCall => self.answered,
        }
    }
}

fn poses(content: &Content, plan: &Plan) -> bool {
    plan.flourish.is_some_and(|card| content.card(card).pose)
}

/// Resolve an 8-count exactly as the rulebook does (section 7.1), without playing it.
pub fn resolve(content: &Content, song: &Song, plan: &Plan) -> Outcome {
    if plan.stumble {
        let softened = plan.recovery.map(|card| content.card(card).connection_cost);
        let connection = (song.connection - softened.unwrap_or(content.stumble_cost)).max(0);
        return Outcome {
            style: 0,
            connection,
            afinque: 0,
            floor: None,
            from: None,
            answered: false,
            dropped: song.standing_call.is_some(),
            lost: connection == 0,
        };
    }

    let position_of = |card: CardIndex| Some(content.card(card).position);
    let mut danced = Danced {
        content,
        song,
        plan,
        from: None,
        floor: song.floor(content),
        changed_position: false,
        positions_played: 0,
        cards_played: 0,
        answered: false,
    };
    let mut style = 0;
    if let Some(card) = plan.hold {
        danced.changed_position = danced.floor.is_some();
        danced.floor = position_of(card);
        danced.positions_played += 1;
    }
    if let Some(card) = plan.open {
        danced.floor = position_of(card);
        danced.positions_played += 1;
    }
    if let (Some(card), Some(from)) = (plan.move_card, danced.floor) {
        danced.from = Some(from);
        danced.cards_played += 1;
        style += content.card(card).style + content.move_style_from[from as usize];
    }
    if let Some(card) = plan.transition {
        danced.changed_position |= position_of(card) != danced.floor;
        danced.floor = position_of(card);
        danced.positions_played += 1;
    }
    if let Some(card) = plan.flourish {
        danced.cards_played += 1;
        style += content.card(card).style;
    }
    danced.cards_played += danced.positions_played;

    let mut connection = song.connection;
    let covered = plan.cover.is_some();
    let standing = song.standing_call.filter(|_| !covered);
    let asked = |standing: StandingCall| -> &Call { &content.calls[standing.call as usize] };
    danced.answered = plan.move_card.is_some()
        && standing.is_some_and(|standing| danced.meets(asked(standing).condition));
    let dropped = standing.is_some() && !danced.answered;

    // Making a call, or taking a hold, gives up the song card's bonus.
    if plan.call.is_none() && plan.hold.is_none() {
        let bonuses = &content.song[song.index].bonuses;
        if let Some(bonus) = bonuses.iter().find(|bonus| danced.meets(bonus.condition)) {
            style += bonus.style;
            connection = (connection + bonus.connection).min(content.maximum_connection);
        }
    }
    let mut afinque = if covered || dropped || plan.move_card.is_none() {
        0
    } else {
        song.afinque
    };
    if let Some(standing) = standing.filter(|_| danced.answered) {
        afinque = (afinque + 1).min(content.afinque_bonus.len());
        style += asked(standing).style + content.afinque_bonus[afinque - 1];
        style += if standing.in_pocket {
            content.in_pocket_style
        } else {
            0
        };
    }
    // Trained and replayed 8-counts are always planned whole, so the song still shows the floor
    // as it was when the 8-count began.
    let took_hold = plan.hold.is_some() && song.floor(content).is_none();
    let spared = content.awkward_free_when_hold_taken && took_hold;
    if dropped {
        connection = (connection - content.missed_call_cost).max(0);
    } else if plan.move_card.is_none() && !covered && !spared {
        connection = (connection - content.awkward_cost).max(0);
    }
    Outcome {
        style,
        connection,
        afinque,
        floor: danced.floor,
        from: danced.from,
        answered: danced.answered,
        dropped,
        lost: connection == 0,
    }
}

/// The record of the phrase once this 8-count has been danced.
pub fn phrase_after(content: &Content, song: &Song, plan: &Plan, outcome: &Outcome) -> Phrase {
    let role = song.role();
    let mut phrase = song.phrase;
    phrase.stumbled |= plan.stumble;
    phrase.dropped_call |= outcome.dropped;
    phrase.pose_on_final_count |= song.ends_phrase() && poses(content, plan);
    if let Some(from) = outcome.from {
        phrase.positions_danced_from |= 1 << from;
    }
    if plan.flourish.is_some() {
        phrase.flourished_by |= 1 << role;
    }
    if let Some(card) = plan.move_card {
        phrase.moves[role] |= 1 << card;
    }
    phrase
}

/// Dance the 8-count. The turn then waits for its lesson, unless the couple lost each other.
pub fn dance(content: &Content, song: &mut Song, plan: &Plan) -> Outcome {
    let role = song.role();
    let outcome = resolve(content, song, plan);
    song.phrase = phrase_after(content, song, plan, &outcome);
    song.style += outcome.style;
    song.connection = outcome.connection;
    song.afinque = outcome.afinque;
    song.standing_call = plan.call.map(|call| StandingCall {
        call,
        in_pocket: content.song[song.index].favoured_call == Some(call),
    });
    if outcome.lost {
        song.progress = Progress::Lost;
    }

    for card in plan.cards() {
        song.hand[role].remove(card);
        let laid = Some(Laid {
            card,
            owner: role as u8,
        });
        match content.card(card).kind {
            Kind::Recovery => song.discard(laid),
            Kind::Position => {
                let under = std::mem::replace(&mut song.table.position, laid);
                song.discard(under);
            }
            Kind::Move => {
                let last_move = std::mem::replace(&mut song.table.move_card, laid);
                let last_flourish = song.table.flourish.take();
                song.discard(last_move);
                song.discard(last_flourish);
                song.moves[role] |= 1 << card;
                song.previous_move_from = outcome.from;
            }
            Kind::Flourish => song.table.flourish = laid,
        }
    }
    if plan.stumble {
        song.clear_table();
    }
    outcome
}

/// The different cards in a hand, by kind, in the order they are held.
struct Choices<'a> {
    content: &'a Content,
    hand: &'a Pile,
    positions: Pile,
    moves: Pile,
    flourishes: Pile,
    recoveries: Pile,
    /// How many calls there are to end this 8-count with.
    calls: u8,
    /// A call stands over this 8-count, so a Recovery may cover it.
    may_cover: bool,
    plans: &'a mut Vec<Plan>,
}

/// Every different way to dance this 8-count. Plans that differ only in their call stand together,
/// first the one without a call: `score_plans` (plan_value.rs) relies on it.
pub fn list_plans(content: &Content, song: &Song, plans: &mut Vec<Plan>) {
    plans.clear();
    let hand = &song.hand[song.role()];
    let different = |kind: Kind| {
        let mut pile = Pile::EMPTY;
        for card in hand.cards() {
            if content.card(*card).kind == kind && !pile.cards().contains(card) {
                pile.push(*card);
            }
        }
        pile
    };
    let mut choices = Choices {
        content,
        hand,
        positions: different(Kind::Position),
        moves: different(Kind::Move),
        flourishes: different(Kind::Flourish),
        recoveries: different(Kind::Recovery),
        calls: if song.ends_phrase() {
            0
        } else {
            content.calls.len() as u8
        },
        may_cover: song.standing_call.is_some(),
        plans,
    };
    let nothing = Plan::NOTHING;
    let floor = song.floor(content);
    let (positions, recoveries) = (choices.positions, choices.recoveries);

    choices.end(nothing, floor);
    match floor {
        Some(floor) => choices.dance_from(nothing, floor),
        None => {
            for card in positions.cards() {
                let open = Plan {
                    open: Some(*card),
                    ..nothing
                };
                choices.dance_from(open, content.card(*card).position);
            }
        }
    }
    for card in positions.cards() {
        let position = content.card(*card).position;
        if Some(position) != floor {
            let hold = Plan {
                hold: Some(*card),
                ..nothing
            };
            choices.end(hold, Some(position));
            choices.dance_from(hold, position);
        }
    }
    for recovery in or_none(&recoveries) {
        choices.plans.push(Plan {
            stumble: true,
            recovery,
            ..nothing
        });
    }
}

/// No card, then each card of the pile.
fn or_none(pile: &Pile) -> impl Iterator<Item = Option<CardIndex>> + '_ {
    std::iter::once(None).chain(pile.cards().iter().copied().map(Some))
}

impl Choices<'_> {
    /// Every Move from `position`, with every transition and flourish it leaves room for.
    fn dance_from(&mut self, plan: Plan, position: PositionIndex) {
        let content = self.content;
        let is_danced_here =
            |card: &CardIndex| content.card(*card).danced_from >> position & 1 == 1;
        let (positions, moves, flourishes) = (self.positions, self.moves, self.flourishes);
        let already_played = plan.hold.or(plan.open);
        for move_card in moves.cards().iter().copied().filter(is_danced_here) {
            for transition in or_none(&positions) {
                if transition.is_some()
                    && transition == already_played
                    && !self.holds_two(transition)
                {
                    continue;
                }
                let floor = transition.map_or(position, |card| content.card(card).position);
                for flourish in or_none(&flourishes) {
                    if flourish.is_none_or(|card| is_danced_here(&card)) {
                        let move_card = Some(move_card);
                        self.end(
                            Plan {
                                move_card,
                                transition,
                                flourish,
                                ..plan
                            },
                            Some(floor),
                        );
                    }
                }
            }
        }
    }

    fn holds_two(&self, card: Option<CardIndex>) -> bool {
        self.hand
            .cards()
            .iter()
            .filter(|held| Some(**held) == card)
            .count()
            >= 2
    }

    /// End the 8-count: covering the call or not, and with each call or none.
    fn end(&mut self, plan: Plan, floor: Option<PositionIndex>) {
        let calls = if floor.is_some() { self.calls } else { 0 };
        let recoveries = if self.may_cover {
            self.recoveries
        } else {
            Pile::EMPTY
        };
        for cover in or_none(&recoveries) {
            self.plans.push(Plan { cover, ..plan });
            for call in 0..calls {
                self.plans.push(Plan {
                    cover,
                    call: Some(call),
                    ..plan
                });
            }
        }
    }
}
