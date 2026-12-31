//! Learning by self-play. Each iteration plays many songs with the weights so far and some
//! deliberate wandering, then fits every 8-count's weights to how those songs turned out.

use crate::content::{Content, SONG_LENGTH};
use crate::dance::{dance, resolve};
use crate::feature::COUNT;
use crate::lesson_value::{add_lesson_features, score_lessons};
use crate::partner::Partner;
use crate::plan_value::{add_plan_features, lost_value, odds_after, score_plans};
use crate::play::{play_songs, Trained};
use crate::random::Random;
use crate::song::{Lesson, Song, Tier};
use crate::value::{no_weights, Features, Row, Scratch};
use rayon::prelude::*;

/// Batches run side by side. Fixed, so that a seed trains the same weights on any machine.
const BATCHES: usize = 16;
/// The 8-counts with weights to fit: after the last one, nothing is left to expect.
const FITTED: usize = SONG_LENGTH - 1;
/// Keeps weights small that the songs say little about.
const RIDGE: f64 = 8.0;
/// How much of the weights before it and of each new fit go into the weights after it.
const KEEP: f32 = 0.35;
const STEP: f32 = 0.65;

pub fn train(content: &Content, iterations: usize, songs: usize, seed: u64) -> Vec<Row> {
    let mut weights = no_weights();
    for iteration in 0..iterations {
        let first = iteration == 0;
        let wander = if first {
            0.5
        } else {
            (0.3 * 0.75f32.powi(iteration as i32)).max(0.06)
        };
        // Early weights are poor, so at first a turn learns only from how its song really ended.
        let trust_in_ending = if iteration < 2 { 1.0 } else { 0.7 };
        let play_batch = |batch: usize| {
            let mut fit = Fit::new();
            let mut scratch = Scratch::new();
            let mut random = Random::new(seed ^ ((iteration * 1000 + batch) as u64) << 20);
            for _ in 0..songs / BATCHES {
                let (turns, score) =
                    play_wandering(content, &weights, wander, &mut scratch, &mut random);
                fit.learn(&turns, &weights, score, trust_in_ending);
            }
            fit
        };
        let batches: Vec<Fit> = (0..BATCHES).into_par_iter().map(play_batch).collect();
        let fit = batches
            .into_iter()
            .reduce(Fit::add)
            .expect("there are batches");
        let fitted: Vec<Row> = (0..FITTED)
            .into_par_iter()
            .map(|index| fit.solve(index))
            .collect();
        for (row, fitted) in weights.iter_mut().zip(&fitted) {
            for (weight, fitted) in row.iter_mut().zip(fitted) {
                *weight = if first {
                    *fitted
                } else {
                    KEEP * *weight + STEP * fitted
                };
            }
        }
        let player = Trained(&weights);
        let tally = play_songs(content, &player, &player, 3000, 777);
        println!(
            "iteration {}: {:.1} points while wandering; then {}",
            iteration + 1,
            fit.points / fit.songs as f64,
            tally.summary()
        );
    }
    weights
}

/// One turn of a training song.
struct Turn {
    index: usize,
    /// The state the turn left behind.
    features: Features,
    /// The Style the song had banked by then, phrase bonuses included.
    banked: f32,
}

/// Dance one song, now and then trying something other than the best choice. Returns its turns and
/// its final score.
fn play_wandering(
    content: &Content,
    weights: &[Row],
    wander: f32,
    scratch: &mut Scratch,
    random: &mut Random,
) -> (Vec<Turn>, f32) {
    let mut song = Song::new(content, random);
    let mut turns = Vec::with_capacity(SONG_LENGTH);
    while song.is_playing() {
        score_plans(content, &song, weights, scratch);
        let best = scratch.best();
        let mut choice = if random.fraction() < wander {
            try_plan(scratch, random)
        } else {
            best
        };
        if scratch.scores[choice] <= lost_value(&song) {
            choice = best;
        }
        let plan = scratch.plans[choice];
        if song.is_last() {
            dance(content, &mut song, &plan);
            if song.is_playing() {
                song.take_lesson(content, &Lesson::NONE, random);
            }
            break;
        }

        let index = song.index;
        let mut features = Features::new();
        let mut banked = song.style;
        let outcome = resolve(content, &song, &plan);
        if !outcome.lost {
            let mut partner = Partner::new(content, &song, scratch.most_hands);
            let odds = odds_after(&song, &plan, &outcome, &mut partner);
            banked += add_plan_features(content, &song, &plan, &outcome, &odds, &mut features).0;
        }
        dance(content, &mut song, &plan);
        if !song.is_playing() {
            break;
        }

        score_lessons(content, &song, weights, scratch);
        let choice = if random.fraction() < wander {
            try_lesson(scratch, random)
        } else {
            scratch.best()
        };
        let lesson = scratch.lessons[choice];
        add_lesson_features(content, &song, &lesson, &mut features);
        turns.push(Turn {
            index,
            features,
            banked: banked as f32,
        });
        song.take_lesson(content, &lesson, random);
    }
    (turns, song.final_score() as f32)
}

/// Any plan, though rarely one without a Move, or else the best plan with any call.
fn try_plan(scratch: &Scratch, random: &mut Random) -> usize {
    let best = scratch.best();
    let any = (0..6).find_map(|_| {
        let place = random.below(scratch.plans.len());
        let plan = &scratch.plans[place];
        let try_it = !plan.stumble && (plan.move_card.is_some() || random.fraction() < 0.2);
        try_it.then_some(place)
    });
    if random.fraction() >= 0.6 {
        return any.unwrap_or(best);
    }
    let same_cards = |place: &usize| scratch.plans[*place].plays_as(&scratch.plans[best]);
    let calls: Vec<usize> = (0..scratch.plans.len()).filter(same_cards).collect();
    calls[random.below(calls.len())]
}

/// Any lesson, though more often than not one that buys a private lesson, if there is any.
fn try_lesson(scratch: &Scratch, random: &mut Random) -> usize {
    let lessons = &scratch.lessons;
    let mut place = random.below(lessons.len());
    if random.fraction() < 0.6 {
        for _ in 0..12 {
            if lessons[place]
                .buy
                .is_some_and(|bought| bought.tier != Tier::Beginner)
            {
                break;
            }
            place = random.below(lessons.len());
        }
    }
    place
}

/// The least-squares problem of each 8-count: which weights best predict the points still to come
/// from the features of the state? Kept as its normal equations, `products * weights = targets`.
struct Fit {
    products: Vec<f64>,
    targets: Vec<f64>,
    songs: usize,
    points: f64,
}

impl Fit {
    fn new() -> Fit {
        Fit {
            products: vec![0.0; FITTED * COUNT * COUNT],
            targets: vec![0.0; FITTED * COUNT],
            songs: 0,
            points: 0.0,
        }
    }

    fn add(mut self, other: Fit) -> Fit {
        for (sum, more) in self.products.iter_mut().zip(&other.products) {
            *sum += more;
        }
        for (sum, more) in self.targets.iter_mut().zip(&other.targets) {
            *sum += more;
        }
        self.songs += other.songs;
        self.points += other.points;
        self
    }

    /// Learn from one song, last turn first.
    fn learn(&mut self, turns: &[Turn], weights: &[Row], score: f32, trust_in_ending: f32) {
        self.songs += 1;
        self.points += score as f64;
        let mut ending = score;
        for Turn {
            index,
            features,
            banked,
        } in turns.iter().rev()
        {
            let to_come = (ending - banked) as f64;
            if trust_in_ending < 1.0 {
                // For the turns before, soften one song's luck with what the weights expect.
                let expected = banked + features.weigh(&weights[*index]);
                ending = trust_in_ending * ending + (1.0 - trust_in_ending) * expected;
            }
            let products = &mut self.products[index * COUNT * COUNT..][..COUNT * COUNT];
            let targets = &mut self.targets[index * COUNT..][..COUNT];
            for (a, value) in features.iter() {
                let value = value as f64;
                let row = &mut products[a * COUNT..][..COUNT];
                for (b, other) in features.iter() {
                    row[b] += value * other as f64;
                }
                targets[a] += value * to_come;
            }
        }
    }

    /// The weights of one 8-count, by Cholesky decomposition of its products.
    fn solve(&self, index: usize) -> Row {
        let mut lower = self.products[index * COUNT * COUNT..][..COUNT * COUNT].to_vec();
        let mut solution = self.targets[index * COUNT..][..COUNT].to_vec();
        let at = |row: usize, column: usize| row * COUNT + column;
        for i in 0..COUNT {
            lower[at(i, i)] += RIDGE;
        }
        for j in 0..COUNT {
            for i in j..COUNT {
                let mut rest = lower[at(i, j)];
                for k in 0..j {
                    rest -= lower[at(i, k)] * lower[at(j, k)];
                }
                lower[at(i, j)] = if i == j {
                    rest.max(1e-9).sqrt()
                } else {
                    rest / lower[at(j, j)]
                };
            }
        }
        for i in 0..COUNT {
            for k in 0..i {
                solution[i] -= lower[at(i, k)] * solution[k];
            }
            solution[i] /= lower[at(i, i)];
        }
        for i in (0..COUNT).rev() {
            for k in i + 1..COUNT {
                solution[i] -= lower[at(k, i)] * solution[k];
            }
            solution[i] /= lower[at(i, i)];
        }
        let mut row = [0.0; COUNT];
        for (weight, solved) in row.iter_mut().zip(&solution) {
            *weight = *solved as f32;
        }
        row
    }
}
