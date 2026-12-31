//! A plausible average person: takes the points in sight, guesses what the partner can do, buys
//! what looks strong, and wobbles. It knows nothing that was learned by self-play, so its scores
//! say how hard a level is for people. Its numbers were fitted once, to the human-like results in
//! docs/rules/decisions.md, before any rule was tuned with it; do not refit them to new rules.

use crate::content::{CardIndex, Content, Kind};
use crate::dance::{list_plans, phrase_after, resolve, Plan};
use crate::partner::Partner;
use crate::play::Player;
use crate::random::Random;
use crate::song::{Lesson, Song, Tier};
use crate::value::Scratch;

/// The wobble of an average person. A beginner is about 1.8.
pub const AVERAGE_TEMPERATURE: f32 = 1.2;
/// How many times its price in Connection a dropped call feels like.
const CAUTION: f32 = 2.0;

pub struct Average {
    /// How much noise is added to the value of each plan.
    pub temperature: f32,
}

impl Player for Average {
    fn plan(
        &self,
        content: &Content,
        song: &Song,
        scratch: &mut Scratch,
        random: &mut Random,
    ) -> Plan {
        list_plans(content, song, &mut scratch.plans);
        let mut partner = Partner::new(content, song, scratch.most_hands);
        // Each call is misjudged a little, afresh each time.
        let mut misjudged = [0.0; 8];
        for doubt in &mut misjudged {
            *doubt = random.normal() as f32 * 0.6;
        }
        best_by(&scratch.plans, |plan| {
            let value = weigh_plan(content, song, plan, &mut partner, &misjudged);
            value + self.temperature * random.gumbel()
        })
    }

    fn lesson(
        &self,
        content: &Content,
        song: &Song,
        scratch: &mut Scratch,
        random: &mut Random,
    ) -> Lesson {
        song.lessons(content, &mut scratch.lessons);
        let turns_left = (15 - song.index) / 2;
        if turns_left == 0 {
            return Lesson::NONE;
        }
        best_by(&scratch.lessons, |lesson| {
            weigh_lesson(content, song, lesson, turns_left) + 0.6 * random.gumbel()
        })
    }
}

/// The option of the highest value; the first one, if several are equal.
fn best_by<T: Copy>(options: &[T], mut value: impl FnMut(&T) -> f32) -> T {
    let mut best = options[0];
    let mut best_value = f32::NEG_INFINITY;
    for option in options {
        let value = value(option);
        if value > best_value {
            (best, best_value) = (*option, value);
        }
    }
    best
}

fn weigh_plan(
    content: &Content,
    song: &Song,
    plan: &Plan,
    partner: &mut Partner,
    misjudged: &[f32],
) -> f32 {
    let outcome = resolve(content, song, plan);
    if outcome.lost {
        return -50.0;
    }
    let role = song.role();
    let connection = outcome.connection;
    let missed_call = content.missed_call_cost;
    let mut value = outcome.style as f32 + 1.2 * (connection - song.connection) as f32;
    if song.ends_phrase() {
        value += phrase_after(content, song, plan, &outcome).bonus(content) as f32;
    } else {
        // An empty floor costs the partner; a first Flourish or a new position builds a bonus.
        if outcome.floor.is_none() {
            value -= 2.0;
        }
        if plan.flourish.is_some() && song.phrase.flourished_by >> role & 1 == 0 {
            value += 0.7;
        }
        let danced_from = song.phrase.positions_danced_from;
        if outcome
            .from
            .is_some_and(|from| danced_from != 0 && danced_from >> from & 1 == 0)
        {
            value += 0.7 * content.phrase_bonuses.variety_per_extra_position as f32;
        }
    }
    if song.is_last() {
        return value;
    }
    if let Some(call) = plan.call {
        let danger = match connection {
            low if low <= missed_call => 6.0,
            lower if lower <= 2 * missed_call => 2.0,
            _ => 1.0,
        };
        let odds = partner.odds(outcome.floor, plan.move_card);
        let answered = odds.answers[call as usize].clamp(0.02, 0.98);
        let believed = (answered / (1.0 - answered)).ln() + misjudged[call as usize];
        let answered = 1.0 / (1.0 + (-believed).exp());
        let pays = content.answer_pays(call, song.index, outcome.afinque) as f32;
        value += answered * pays - (1.0 - answered) * CAUTION * missed_call as f32 * danger;
    }
    if connection <= missed_call {
        value -= 2.0;
    }
    value
}

fn weigh_lesson(content: &Content, song: &Song, lesson: &Lesson, turns_left: usize) -> f32 {
    let looks_worth = |index: CardIndex| {
        let card = content.card(index);
        match card.kind {
            Kind::Move => card.style as f32,
            Kind::Flourish if card.pose && turns_left <= 4 => card.style as f32 + 0.5 + 1.0,
            Kind::Flourish => card.style as f32 + 0.5,
            Kind::Recovery if song.connection <= 2 * content.missed_call_cost => 2.0,
            Kind::Recovery | Kind::Position => 0.6,
        }
    };
    let mut value = 0.0;
    if let Some(bought) = lesson.buy {
        let cost = content.lesson_costs[bought.tier as usize] as f32;
        let thrift = if song.index >= 6 { 0.5 } else { 1.0 };
        let taste = if bought.tier == Tier::Beginner {
            -0.3
        } else {
            0.5
        };
        value += looks_worth(bought.card) - 0.9 * cost * thrift + taste;
    }
    if let Some(card) = lesson.learn {
        value += looks_worth(card) - 1.4;
    }
    value
}
