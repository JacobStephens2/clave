//! What the rest of the song is worth from where a turn would leave the couple: a weighted sum of
//! facts one seat can see, with one row of weights per 8-count. The facts about a plan are in
//! plan_value.rs and those about a lesson in lesson_value.rs.
//!
//! Every sum here is added up in a fixed order. Two choices are often worth nearly the same, so
//! another order could round differently, choose differently and train a different Coco.

use crate::content::SONG_LENGTH;
use crate::dance::Plan;
use crate::feature;
use crate::partner::SAMPLED_HANDS;
use crate::song::Lesson;

pub type Row = [f32; feature::COUNT];

pub fn no_weights() -> Vec<Row> {
    vec![[0.0; feature::COUNT]; SONG_LENGTH]
}

/// The features of one state that are not 0, in the order they were added.
pub struct Features {
    index: [u16; 160],
    value: [f32; 160],
    size: usize,
}

impl Features {
    pub fn new() -> Self {
        Features {
            index: [0; 160],
            value: [0.0; 160],
            size: 0,
        }
    }

    pub fn len(&self) -> usize {
        self.size
    }

    pub fn clear(&mut self) {
        self.size = 0;
    }

    #[inline]
    pub fn add(&mut self, index: usize, value: f32) {
        if value != 0.0 {
            self.index[self.size] = index as u16;
            self.value[self.size] = value;
            self.size += 1;
        }
    }

    #[inline]
    pub fn add_flag(&mut self, index: usize, is_true: bool) {
        self.add(index, flag(is_true));
    }

    pub fn iter(&self) -> impl Iterator<Item = (usize, f32)> + '_ {
        let index = self.index[..self.size].iter().map(|index| *index as usize);
        index.zip(self.value[..self.size].iter().copied())
    }

    pub fn weigh(&self, row: &Row) -> f32 {
        self.weigh_from(0, row)
    }

    /// The weighted sum of the features added since there were `first` of them.
    pub fn weigh_from(&self, first: usize, row: &Row) -> f32 {
        let mut sum = 0.0;
        for (index, value) in self.iter().skip(first) {
            sum += row[index] * value;
        }
        sum
    }
}

#[inline]
pub fn flag(is_true: bool) -> f32 {
    is_true as u8 as f32
}

/// Working memory for one player's choices, kept so that songs do not allocate.
pub struct Scratch {
    pub plans: Vec<Plan>,
    pub lessons: Vec<Lesson>,
    /// The value of each plan or lesson, whichever was scored last.
    pub scores: Vec<f32>,
    /// How many of the partner's possible hands to look at.
    pub most_hands: usize,
}

impl Scratch {
    pub fn new() -> Self {
        Scratch {
            plans: vec![],
            lessons: vec![],
            scores: vec![],
            most_hands: SAMPLED_HANDS,
        }
    }

    /// The highest score's place; the first one, if several are equal.
    pub fn best(&self) -> usize {
        let mut best = 0;
        for (place, score) in self.scores.iter().enumerate() {
            if *score > self.scores[best] {
                best = place;
            }
        }
        best
    }
}
