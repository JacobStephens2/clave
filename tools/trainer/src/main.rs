//! Teaches Coco, the game's solo partner, by self-play. See README.md.

mod average;
mod content;
mod dance;
mod feature;
mod lesson_value;
mod parity;
mod partner;
mod plan_value;
mod play;
mod random;
mod song;
mod train;
mod value;
mod weights;

use average::{Average, AVERAGE_TEMPERATURE};
use content::Content;
use play::{play_songs, Trained};
use std::process::ExitCode;
use std::str::FromStr;
use std::time::Instant;
use value::Row;

const USAGE: &str = "usage:
  train <content.json> <out.json> [iterations songs seed]
  report <content.json> <weights.json>
  average <content.json> [temperature]
  export <weights1> <weights2> <weights3> <coco.json>
  parity <content.json> <trace.jsonl>
  agree <content.json> <weights.json> <trace.jsonl>";

/// The argument at `place`, or `default` when it is left out.
fn number<T: FromStr>(arguments: &[String], place: usize, default: T) -> T {
    match arguments.get(place) {
        None => default,
        Some(text) => text
            .parse()
            .unwrap_or_else(|_| panic!("{text} is not a number")),
    }
}

fn report(content: &Content, weights: &[Row]) {
    let player = Trained(weights);
    let started = Instant::now();
    let tally = play_songs(content, &player, &player, 20_000, 999);
    let speed = tally.scores.len() as f32 / started.elapsed().as_secs_f32();
    println!("{} ({speed:.0} songs a second)", tally.summary());
    println!("{}", tally.usage(content));
}

fn main() -> ExitCode {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = arguments.iter().map(String::as_str).collect();
    let passed = match words[..] {
        ["train", content, out, ..] if words.len() <= 6 => {
            let content = Content::read(content);
            let iterations = number(&arguments, 3, 9);
            let songs = number(&arguments, 4, 30_000);
            let weights = train::train(&content, iterations, songs, number(&arguments, 5, 1));
            weights::write(out, &content, &weights);
            report(&content, &weights);
            true
        }
        ["report", content, weights] => {
            let content = Content::read(content);
            report(&content, &weights::read(weights, &content));
            true
        }
        ["average", content, ..] if words.len() <= 3 => {
            let content = Content::read(content);
            let player = Average {
                temperature: number(&arguments, 2, AVERAGE_TEMPERATURE),
            };
            println!(
                "{}",
                play_songs(&content, &player, &player, 16_000, 5).summary()
            );
            true
        }
        ["export", _, _, _, coco] => {
            weights::export(&arguments[1..4], coco);
            true
        }
        ["parity", content, trace] => parity::check_rules(&Content::read(content), trace),
        ["agree", content, weights, trace] => {
            let content = Content::read(content);
            parity::check_judgement(&content, &weights::read(weights, &content), trace)
        }
        _ => {
            eprintln!("{USAGE}");
            false
        }
    };
    if passed {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
