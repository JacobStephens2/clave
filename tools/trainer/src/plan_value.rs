//! What a plan for the 8-count is worth: the Style it banks, and the floor, phrase, Connection and
//! call it leaves the partner.

use crate::content::Content;
use crate::dance::{list_plans, phrase_after, resolve, Outcome, Plan};
use crate::feature;
use crate::partner::{Odds, Partner};
use crate::song::Song;
use crate::value::{flag, Features, Row, Scratch};

/// Worse than any other choice: it throws the song's Style away.
pub fn lost_value(song: &Song) -> f32 {
    -(song.style as f32) - 5.0
}

/// How close to losing the dance `connection` is: one dropped call away, and two.
fn is_low(content: &Content, connection: i32) -> (f32, f32) {
    let cost = content.missed_call_cost;
    (flag(connection <= cost), flag(connection <= 2 * cost))
}

/// What a call is worth, which is all that differs between plans that make different calls.
struct Ask {
    call: usize,
    answered: f32,
    dropped: f32,
    pays: f32,
    low: f32,
    lower: f32,
    style: f32,
    clean: f32,
    afinque: f32,
}

impl Ask {
    #[inline]
    fn new(
        content: &Content,
        song: &Song,
        call: u8,
        outcome: &Outcome,
        clean: bool,
        odds: &Odds,
    ) -> Ask {
        let (low, lower) = is_low(content, outcome.connection);
        Ask {
            call: call as usize,
            answered: odds.answers[call as usize],
            dropped: odds.drops[call as usize],
            pays: content.answer_pays(call, song.index, outcome.afinque) as f32,
            low,
            lower,
            style: (song.style + outcome.style) as f32,
            clean: flag(clean),
            afinque: outcome.afinque as f32,
        }
    }

    fn add_features(&self, features: &mut Features) {
        let Ask {
            call,
            answered,
            dropped,
            ..
        } = *self;
        features.add(feature::CALL + call, 1.0);
        features.add(feature::CALL_ANSWERED + call, answered);
        features.add(feature::ANSWER_PAYS, answered * self.pays);
        features.add(feature::DROPPED, dropped);
        features.add(feature::DROPPED_LOW, dropped * self.low);
        features.add(feature::DROPPED_LOWER, dropped * self.lower);
        features.add(
            feature::DROPPED_LOW_STYLE,
            dropped * self.low * self.style / 50.0,
        );
        features.add(feature::DROPPED_CLEAN, dropped * self.clean);
        features.add(feature::DROPPED_AFINQUE, dropped * self.afinque);
        features.add(feature::ANSWERED_AFINQUE, answered * self.afinque);
    }

    /// `value` plus the same features weighed at once.
    #[inline]
    fn add_value(&self, value: f32, row: &Row) -> f32 {
        value
            + row[feature::CALL + self.call]
            + self.answered
                * (row[feature::CALL_ANSWERED + self.call]
                    + row[feature::ANSWER_PAYS] * self.pays
                    + row[feature::ANSWERED_AFINQUE] * self.afinque)
            + self.dropped
                * (row[feature::DROPPED]
                    + self.low * row[feature::DROPPED_LOW]
                    + self.lower * row[feature::DROPPED_LOWER]
                    + self.low * self.style / 50.0 * row[feature::DROPPED_LOW_STYLE]
                    + self.clean * row[feature::DROPPED_CLEAN]
                    + self.afinque * row[feature::DROPPED_AFINQUE])
    }
}

/// Add what a plan leaves behind, all but its call, and return the Style it banks now.
fn add_state_features(
    content: &Content,
    song: &Song,
    plan: &Plan,
    outcome: &Outcome,
    odds: &Odds,
    features: &mut Features,
) -> i32 {
    let phrase = phrase_after(content, song, plan, outcome);
    let connection = outcome.connection.clamp(1, feature::MOST_CONNECTION);
    let (low, lower) = is_low(content, outcome.connection);
    let style = (song.style + outcome.style) as f32;
    features.add(feature::CONNECTION + connection as usize, 1.0);
    features.add(feature::LOW_STYLE, low * style / 50.0);
    features.add(feature::LOWER_STYLE, lower * style / 50.0);
    if song.ends_phrase() {
        // The table is cleared and the phrase starts over, so little else carries on.
        features.add(feature::MOVE_FROM_FLOOR, odds.any_move);
        features.add(feature::BEST_ANYWHERE, odds.best_anywhere);
        return outcome.style + phrase.bonus(content);
    }
    if outcome.afinque > 0 {
        let run = outcome.afinque.min(feature::LONGEST_AFINQUE);
        features.add(feature::AFINQUE + run, 1.0);
    }
    let flourished = |role: usize| phrase.flourished_by >> role & 1 == 1;
    features.add_flag(feature::CLEAN, !phrase.stumbled && !phrase.dropped_call);
    features.add_flag(feature::FLOURISHED, flourished(song.role()));
    features.add_flag(feature::PARTNER_FLOURISHED, flourished(song.partner()));
    features.add_flag(feature::BOTH_FLOURISHED, phrase.flourished_by == 0b11);
    let positions = phrase.positions_danced_from;
    for position in 0..4 {
        features.add_flag(
            feature::DANCED_FROM + position,
            positions >> position & 1 == 1,
        );
    }
    features.add(feature::POSITIONS_DANCED, positions.count_ones() as f32);
    if let Some(floor) = outcome.floor {
        features.add(feature::FLOOR + floor as usize, 1.0);
    }
    features.add(feature::ANY_MOVE, odds.any_move);
    features.add(feature::MOVE_FROM_FLOOR, odds.move_from_floor);
    features.add(feature::STRONG_MOVE, odds.strong_move);
    features.add(feature::MOVE_AND_FLOURISH, odds.move_and_flourish);
    features.add(feature::POSE, odds.pose);
    features.add(feature::RECOVERY, odds.recovery);
    features.add(feature::BEST_FROM_FLOOR, odds.best_from_floor);
    features.add(feature::BEST_ANYWHERE, odds.best_anywhere);
    features.add(feature::BEST_FLOURISH, odds.best_flourish);
    outcome.style
}

/// Whether the phrase can still pay its clean bonus after this plan.
fn stays_clean(song: &Song, plan: &Plan, outcome: &Outcome) -> bool {
    !(song.phrase.stumbled || plan.stumble || song.phrase.dropped_call || outcome.dropped)
}

/// The partner's odds after a plan. A phrase that ends clears the floor.
pub fn odds_after(song: &Song, plan: &Plan, outcome: &Outcome, partner: &mut Partner) -> Odds {
    let floor = outcome.floor.filter(|_| !song.ends_phrase());
    partner.odds(floor, plan.move_card)
}

/// Add every feature of a plan, its call's last. Returns the Style it banks now, and how many
/// features there were before the call's.
pub fn add_plan_features(
    content: &Content,
    song: &Song,
    plan: &Plan,
    outcome: &Outcome,
    odds: &Odds,
    features: &mut Features,
) -> (i32, usize) {
    let banked = add_state_features(content, song, plan, outcome, odds, features);
    let before_call = features.len();
    if let Some(call) = plan.call {
        let clean = stays_clean(song, plan, outcome);
        Ask::new(content, song, call, outcome, clean, odds).add_features(features);
    } else if !song.ends_phrase() {
        features.add(feature::NO_CALL_ANY_MOVE, odds.any_move);
    }
    (banked, before_call)
}

/// List every way to dance this 8-count, and what the song is expected to gain by each.
pub fn score_plans(content: &Content, song: &Song, weights: &[Row], scratch: &mut Scratch) {
    let Scratch {
        plans,
        scores,
        most_hands,
        ..
    } = scratch;
    list_plans(content, song, plans);
    scores.clear();
    if song.is_last() {
        // Nothing is left to expect: the plan's own points decide.
        scores.extend(plans.iter().map(|plan| {
            let outcome = resolve(content, song, plan);
            let bonus = phrase_after(content, song, plan, &outcome).bonus(content);
            let points = (outcome.style + bonus + outcome.connection) as f32;
            if outcome.lost {
                lost_value(song)
            } else {
                points
            }
        }));
        return;
    }

    let row = &weights[song.index];
    let mut partner = Partner::new(content, song, *most_hands);
    let mut features = Features::new();
    // Plans that make a call differ only in which. The first call's plan is weighed in full, and
    // the others reuse its value less its call: None when that way of dancing loses the song.
    let mut without_call: Option<(f32, Outcome, Odds)> = None;
    for plan in plans.iter() {
        if let Some(call) = plan.call.filter(|call| *call > 0) {
            scores.push(match &without_call {
                Some((value, outcome, odds)) => {
                    let clean = stays_clean(song, plan, outcome);
                    Ask::new(content, song, call, outcome, clean, odds).add_value(*value, row)
                }
                None => lost_value(song),
            });
            continue;
        }
        let outcome = resolve(content, song, plan);
        without_call = None;
        if outcome.lost {
            scores.push(lost_value(song));
            continue;
        }
        features.clear();
        let odds = odds_after(song, plan, &outcome, &mut partner);
        let (banked, before_call) =
            add_plan_features(content, song, plan, &outcome, &odds, &mut features);
        let value = banked as f32 + features.weigh(row);
        scores.push(value);
        if plan.call.is_some() {
            let call_value = features.weigh_from(before_call, row);
            without_call = Some((value - call_value, outcome, odds));
        }
    }
}
