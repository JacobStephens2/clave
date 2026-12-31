//! Does this program play the same game as packages/engine, and judge it the same way? Both
//! checks read what trace.ts wrote: one 8-count per line, with the state before it (`pre`), after
//! its dance (`mid`) and after its lesson (`post`), and the choices made.

use crate::content::{CardIndex, Content};
use crate::dance::{dance, list_plans, Plan};
use crate::lesson_value::score_lessons;
use crate::plan_value::score_plans;
use crate::random::Random;
use crate::song::{
    Deck, Laid, Lesson, Phrase, Pile, Progress, Purchase, Song, Stall, StandingCall, Table, Tier,
};
use crate::value::{Row, Scratch};
use serde_json::Value;
use std::collections::BTreeMap;

fn read_trace(path: &str) -> Vec<Value> {
    let text = std::fs::read_to_string(path).unwrap_or_else(|error| panic!("{path}: {error}"));
    let parse = |line: &str| serde_json::from_str(line).expect("trace: a line is not JSON");
    text.lines().map(parse).collect()
}

fn whole(value: &Value) -> i64 {
    value
        .as_i64()
        .unwrap_or_else(|| panic!("trace: expected a whole number, not {value}"))
}

fn flag(value: &Value) -> bool {
    value
        .as_bool()
        .unwrap_or_else(|| panic!("trace: expected true or false, not {value}"))
}

/// A trace writes -1 for no card, no position and no call.
fn index_or_none(value: &Value) -> Option<u8> {
    u8::try_from(whole(value)).ok()
}

fn read_pile(value: &Value) -> Pile {
    let cards = value.as_array().expect("trace: a pile is a list").iter();
    Pile::of(
        &cards
            .map(|card| whole(card) as CardIndex)
            .collect::<Vec<_>>(),
    )
}

fn read_song(state: &Value) -> Song {
    let piles = |key: &str| [0, 1].map(|role| read_pile(&state[key][role]));
    let moves = |key: &str| [0, 1].map(|role| whole(&state[key][role]) as u32);
    let laid = |card: &str, owner: &str| {
        let owner = whole(&state[owner]) as u8;
        index_or_none(&state[card]).map(|card| Laid { card, owner })
    };
    let table = Table {
        position: laid("tp", "tpo"),
        move_card: laid("tm", "tmo"),
        flourish: laid("tf", "tfo"),
    };
    let (hand, draw_pile, discard_pile) = (piles("hand"), piles("draw"), piles("disc"));
    let mut decks = [Deck::EMPTY; 2];
    for role in 0..2 {
        for pile in [&hand[role], &draw_pile[role], &discard_pile[role]] {
            pile.cards().iter().for_each(|card| decks[role].add(*card));
        }
    }
    for laid in [table.position, table.move_card, table.flourish]
        .into_iter()
        .flatten()
    {
        decks[laid.owner as usize].add(laid.card);
    }
    Song {
        index: whole(&state["i"]) as usize,
        progress: match whole(&state["over"]) {
            0 => Progress::Playing,
            1 => Progress::Completed,
            _ => Progress::Lost,
        },
        hand,
        draw_pile,
        discard_pile,
        decks,
        money: [0, 1].map(|role| whole(&state["money"][role]) as i32),
        table,
        connection: whole(&state["conn"]) as i32,
        style: whole(&state["style"]) as i32,
        afinque: whole(&state["af"]) as usize,
        phrase: Phrase {
            stumbled: flag(&state["stum"]),
            dropped_call: flag(&state["drop"]),
            positions_danced_from: whole(&state["pm"]) as u8,
            flourished_by: whole(&state["fl"]) as u8,
            learned_by: whole(&state["learned"]) as u8,
            pose_on_final_count: flag(&state["pose"]),
            moves: moves("hp"),
        },
        private_lesson_taken: flag(&state["taken"]),
        moves: moves("hg"),
        previous_move_from: index_or_none(&state["prev"]),
        standing_call: index_or_none(&state["call"]).map(|call| StandingCall {
            call,
            in_pocket: flag(&state["pocket"]),
        }),
        intermediate: Stall {
            display: read_pile(&state["idisp"]),
            deck: read_pile(&state["ideck"]),
        },
        advanced: Stall {
            display: read_pile(&state["adisp"]),
            deck: read_pile(&state["adeck"]),
        },
        just_learned: [0, 1].map(|role| index_or_none(&state["sure"][role])),
    }
}

fn read_plan(plan: &Value) -> Plan {
    Plan {
        stumble: whole(&plan["st"]) == 1,
        recovery: index_or_none(&plan["rec"]),
        cover: index_or_none(&plan["cover"]),
        hold: index_or_none(&plan["hold"]),
        open: index_or_none(&plan["open"]),
        move_card: index_or_none(&plan["move"]),
        transition: index_or_none(&plan["tr"]),
        flourish: index_or_none(&plan["fl"]),
        call: index_or_none(&plan["call"]),
    }
}

fn read_lesson(lesson: &Value) -> Lesson {
    let tiers = [Tier::Beginner, Tier::Intermediate, Tier::Advanced];
    let tier = tiers[whole(&lesson["src"]) as usize];
    Lesson {
        buy: index_or_none(&lesson["b"]).map(|card| Purchase { card, tier }),
        learn: index_or_none(&lesson["l"]),
    }
}

/// Everything two states must agree on, by name. The two programs shuffle differently, so after a
/// lesson has drawn a hand only the sizes of the piles and all a player's cards together compare.
fn facts(song: &Song, has_drawn: bool) -> Vec<(&'static str, String)> {
    let mut facts = vec![
        ("style", format!("{:?}", song.style)),
        ("connection", format!("{:?}", song.connection)),
        ("progress", format!("{:?}", song.progress)),
    ];
    if !song.is_playing() {
        return facts;
    }
    let sorted = |piles: &[&Pile]| {
        let mut cards: Vec<_> = piles
            .iter()
            .flat_map(|pile| pile.cards().to_vec())
            .collect();
        cards.sort();
        format!("{cards:?}")
    };
    facts.extend([
        ("8-count", format!("{:?}", song.index)),
        ("money", format!("{:?}", song.money)),
        ("table", format!("{:?}", song.table)),
        ("afinque", format!("{:?}", song.afinque)),
        ("phrase", format!("{:?}", song.phrase)),
        (
            "private lesson taken",
            format!("{:?}", song.private_lesson_taken),
        ),
        ("moves", format!("{:?}", song.moves)),
        (
            "previous move from",
            format!("{:?}", song.previous_move_from),
        ),
        ("decks", format!("{:?}", song.decks)),
        (
            "intermediate display",
            format!("{:?}", song.intermediate.display.cards()),
        ),
        (
            "intermediate deck",
            format!("{:?}", song.intermediate.deck.cards()),
        ),
        (
            "advanced display",
            format!("{:?}", song.advanced.display.cards()),
        ),
        ("advanced deck", format!("{:?}", song.advanced.deck.cards())),
    ]);
    if has_drawn {
        facts.push(("standing call", format!("{:?}", song.standing_call)));
        facts.push(("just learned", format!("{:?}", song.just_learned)));
    }
    for role in 0..2 {
        let piles = [
            &song.hand[role],
            &song.draw_pile[role],
            &song.discard_pile[role],
        ];
        facts.push(("pile sizes", format!("{:?}", piles.map(|pile| pile.len()))));
        facts.push(("a player's cards", sorted(&piles)));
        if !has_drawn {
            facts.push(("piles", format!("{:?}", piles.map(|pile| sorted(&[pile])))));
        }
    }
    facts
}

/// Counts what went wrong, and prints the first few.
#[derive(Default)]
struct Problems(usize);

impl Problems {
    fn report(&mut self, line: usize, problem: String) {
        self.0 += 1;
        if self.0 <= 10 {
            println!("line {}: {problem}", line + 1);
        }
    }

    fn compare(&mut self, line: usize, ours: &Song, engine: &Song, has_drawn: bool) {
        let (ours, engine) = (facts(ours, has_drawn), facts(engine, has_drawn));
        if let Some((ours, engine)) = ours
            .iter()
            .zip(&engine)
            .find(|(ours, engine)| ours != engine)
        {
            self.report(
                line,
                format!("{} is {}, engine {}", ours.0, ours.1, engine.1),
            );
        }
    }
}

/// Dance every traced 8-count by this program's rules. True if every state comes out the same and
/// every choice the engine allowed is one this program offers.
pub fn check_rules(content: &Content, trace_path: &str) -> bool {
    let trace = read_trace(trace_path);
    let mut random = Random::new(1);
    let mut problems = Problems::default();
    let mut seen = BTreeMap::<&str, usize>::new();
    let (mut plans, mut lessons) = (vec![], vec![]);
    for (number, line) in trace.iter().enumerate() {
        let mut song = read_song(&line["pre"]);
        let plan = read_plan(&line["p"]);
        list_plans(content, &song, &mut plans);
        if !plans.contains(&plan) {
            problems.report(number, format!("this plan is not offered: {plan:?}"));
        }
        let outcome = dance(content, &mut song, &plan);
        problems.compare(number, &song, &read_song(&line["mid"]), false);
        let mut lesson = Lesson::NONE;
        if song.is_playing() {
            lesson = read_lesson(&line["l"]);
            song.lessons(content, &mut lessons);
            if !lessons.contains(&lesson) {
                problems.report(number, format!("this lesson is not offered: {lesson:?}"));
            }
            song.take_lesson(content, &lesson, &mut random);
            problems.compare(number, &song, &read_song(&line["post"]), true);
        }
        let completed = song.progress == Progress::Completed;
        if completed && song.final_score() as i64 != whole(&line["fin"]) {
            problems.report(number, "the final scores differ".to_string());
        }
        for (what, happened) in [
            ("turns", true),
            ("songs completed", completed),
            ("songs lost", song.progress == Progress::Lost),
            ("stumbles", plan.stumble),
            ("covers", plan.cover.is_some()),
            ("holds", plan.hold.is_some()),
            ("transitions", plan.transition.is_some()),
            ("flourishes", plan.flourish.is_some()),
            ("calls", plan.call.is_some()),
            ("answers", outcome.answered),
            ("drops", outcome.dropped),
            ("lessons bought", lesson.buy.is_some()),
            ("moves learned", lesson.learn.is_some()),
        ] {
            *seen.entry(what).or_default() += happened as usize;
        }
    }
    println!("mismatches {} in {seen:?}", problems.0);
    problems.0 == 0
}

/// Values further apart than this are a disagreement; rounded weights account for less.
const TOLERANCE: f64 = 0.01;

/// Weigh every traced choice with `weights`. True if the best plan and the best lesson are always
/// worth what the engine's Coco said they were.
pub fn check_judgement(content: &Content, weights: &[Row], trace_path: &str) -> bool {
    let mut problems = Problems::default();
    // The engine looks at every hand the partner may hold, not at a sample.
    let mut scratch = Scratch {
        most_hands: usize::MAX,
        ..Scratch::new()
    };
    let (mut compared, mut widest) = (0, 0.0f64);
    for (number, line) in read_trace(trace_path).iter().enumerate() {
        for (what, state, value) in [("dance", "pre", "v"), ("lesson", "mid", "lv")] {
            let Some(engine) = line[value].as_f64() else {
                continue;
            };
            let song = read_song(&line[state]);
            if what == "dance" {
                score_plans(content, &song, weights, &mut scratch);
            } else {
                score_lessons(content, &song, weights, &mut scratch);
            }
            let ours = scratch.scores[scratch.best()] as f64;
            let gap = (ours - engine).abs();
            compared += 1;
            widest = widest.max(gap);
            if gap > TOLERANCE {
                problems.report(
                    number,
                    format!("best {what} is worth {ours:.3}, engine {engine:.3}"),
                );
            }
        }
    }
    println!(
        "disagreements {} in {compared} choices, widest gap {widest:.4}",
        problems.0
    );
    problems.0 == 0
}
