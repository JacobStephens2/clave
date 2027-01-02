//! Whole songs danced by two players, and what came of them.

use crate::content::Content;
use crate::dance::{dance, Plan};
use crate::lesson_value::score_lessons;
use crate::plan_value::score_plans;
use crate::random::Random;
use crate::song::{Lesson, Progress, Song, LEAD};
use crate::value::{Row, Scratch};
use rayon::prelude::*;

pub trait Player: Sync {
    fn plan(
        &self,
        content: &Content,
        song: &Song,
        scratch: &mut Scratch,
        random: &mut Random,
    ) -> Plan;

    fn lesson(
        &self,
        content: &Content,
        song: &Song,
        scratch: &mut Scratch,
        random: &mut Random,
    ) -> Lesson;
}

/// Coco at its best: always the choice its weights value most.
pub struct Trained<'a>(pub &'a [Row]);

impl Player for Trained<'_> {
    fn plan(&self, content: &Content, song: &Song, scratch: &mut Scratch, _: &mut Random) -> Plan {
        score_plans(content, song, self.0, scratch);
        scratch.plans[scratch.best()]
    }

    fn lesson(
        &self,
        content: &Content,
        song: &Song,
        scratch: &mut Scratch,
        _: &mut Random,
    ) -> Lesson {
        if song.is_last() {
            return Lesson::NONE;
        }
        score_lessons(content, song, self.0, scratch);
        scratch.lessons[scratch.best()]
    }
}

/// What a pair did over many songs.
#[derive(Clone)]
pub struct Tally {
    /// Final scores, lowest first once the tally is complete. A lost dance scores 0.
    pub scores: Vec<i32>,
    pub lost: usize,
    /// Songs in which each card was on the floor, or paid for a stumble or a cover.
    pub songs_with_card: Vec<usize>,
    /// Times each call was made.
    pub calls: Vec<usize>,
}

impl Tally {
    fn new(content: &Content) -> Tally {
        Tally {
            scores: vec![],
            lost: 0,
            songs_with_card: vec![0; content.cards.len()],
            calls: vec![0; content.calls.len()],
        }
    }

    fn add(&mut self, other: &Tally) {
        self.scores.extend(&other.scores);
        self.lost += other.lost;
        for (count, more) in self.songs_with_card.iter_mut().zip(&other.songs_with_card) {
            *count += more;
        }
        for (count, more) in self.calls.iter_mut().zip(&other.calls) {
            *count += more;
        }
    }

    pub fn mean(&self) -> f64 {
        self.scores.iter().map(|score| *score as f64).sum::<f64>() / self.scores.len() as f64
    }

    pub fn deviation(&self) -> f64 {
        let squares = self
            .scores
            .iter()
            .map(|score| (*score as f64).powi(2))
            .sum::<f64>();
        (squares / self.scores.len() as f64 - self.mean().powi(2)).sqrt()
    }

    /// The score that `share` of the songs do not beat.
    pub fn quantile(&self, share: f64) -> i32 {
        self.scores[((self.scores.len() - 1) as f64 * share) as usize]
    }

    /// One line: mean, spread and losses.
    pub fn summary(&self) -> String {
        format!(
            "{} songs: mean {:.2}, deviation {:.1}, p10 {}, median {}, p90 {}, lost {:.2}%",
            self.scores.len(),
            self.mean(),
            self.deviation(),
            self.quantile(0.1),
            self.quantile(0.5),
            self.quantile(0.9),
            100.0 * self.lost as f64 / self.scores.len() as f64,
        )
    }

    /// How much of the game the pair used, least used card first.
    pub fn usage(&self, content: &Content) -> String {
        let mut lines = vec!["calls, as a share of all calls made:".to_string()];
        let calls = self.calls.iter().sum::<usize>().max(1) as f64;
        for (call, times) in content.calls.iter().zip(&self.calls) {
            lines.push(format!(
                "  {:5.1}%  {}",
                100.0 * *times as f64 / calls,
                call.name
            ));
        }
        lines.push("cards, as a share of songs with the card on the floor:".to_string());
        let mut cards: Vec<_> = self
            .songs_with_card
            .iter()
            .zip(&content.card_names)
            .collect();
        cards.sort();
        for (songs, name) in cards {
            let share = 100.0 * *songs as f64 / self.scores.len() as f64;
            lines.push(format!("  {share:5.1}%  {name}"));
        }
        lines.join("\n")
    }
}

/// Batches run side by side. Fixed, so that a seed deals the same songs on any machine.
const BATCHES: usize = 32;

/// Dance about `songs` songs (a whole number per batch) and tally them.
pub fn play_songs(
    content: &Content,
    lead: &dyn Player,
    follow: &dyn Player,
    songs: usize,
    seed: u64,
) -> Tally {
    let songs = songs / BATCHES;
    let play_batch = |batch: usize| {
        let mut tally = Tally::new(content);
        let mut scratch = Scratch::new();
        for number in batch * songs..(batch + 1) * songs {
            let song_seed = seed.wrapping_mul(1_000_003) + number as u64;
            play_song(content, [lead, follow], song_seed, &mut scratch, &mut tally);
        }
        tally
    };
    let batches: Vec<Tally> = (0..BATCHES).into_par_iter().map(play_batch).collect();
    let mut total = Tally::new(content);
    for batch in &batches {
        total.add(batch);
    }
    total.scores.sort();
    total
}

fn play_song(
    content: &Content,
    players: [&dyn Player; 2],
    seed: u64,
    scratch: &mut Scratch,
    tally: &mut Tally,
) {
    // The players' own wobble never changes how the cards are shuffled.
    let mut shuffles = Random::new(seed);
    let mut whims = Random::new(seed ^ 0xABCDEF);
    let mut song = Song::new(content, &mut shuffles);
    let mut seen = 0u32;
    while song.is_playing() {
        let player = if song.role() == LEAD {
            players[0]
        } else {
            players[1]
        };
        let plan = player.plan(content, &song, scratch, &mut whims);
        dance(content, &mut song, &plan);
        for card in plan.cards() {
            seen |= 1 << card;
        }
        if !song.is_playing() {
            break;
        }
        if let Some(call) = plan.call {
            tally.calls[call as usize] += 1;
        }
        let lesson = player.lesson(content, &song, scratch, &mut whims);
        song.take_lesson(content, &lesson, &mut shuffles);
    }
    for (card, songs) in tally.songs_with_card.iter_mut().enumerate() {
        *songs += (seen >> card & 1) as usize;
    }
    tally.lost += (song.progress == Progress::Lost) as usize;
    tally.scores.push(song.final_score());
}
