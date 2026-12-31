//! Reading and writing weights: the files `train` writes, and the coco.json the game ships.

use crate::content::{Content, SONG_LENGTH};
use crate::feature::COUNT;
use crate::value::Row;
use serde_json::{json, Value};

fn read_json(path: &str) -> Value {
    let bytes = std::fs::read(path).unwrap_or_else(|error| panic!("{path}: {error}"));
    serde_json::from_slice(&bytes).unwrap_or_else(|error| panic!("{path}: {error}"))
}

fn write_text(path: &str, text: &str) {
    std::fs::write(path, text).unwrap_or_else(|error| panic!("{path}: {error}"));
}

pub fn write(path: &str, content: &Content, weights: &[Row]) {
    let rows: Vec<&[f32]> = weights.iter().map(|row| row.as_slice()).collect();
    let rows = serde_json::to_string(&rows).expect("weights are numbers");
    let cards = json!(content.card_ids);
    write_text(path, &format!("{{\"cards\":{cards},\"rows\":{rows}}}\n"));
}

/// The rows of a file: what `train` wrote, bare rows, or coco.json, which has a set per level.
fn rows_of<'a>(path: &str, file: &'a Value, level: Option<&'a str>) -> &'a [Value] {
    let rows = match file {
        Value::Array(rows) => rows,
        _ if file["levels"].is_object() => {
            let level = level.or(file["default"].as_str()).unwrap_or_default();
            let rows = file["levels"][level].as_array();
            rows.unwrap_or_else(|| panic!("{path}: no weights for level {level}"))
        }
        _ => file["rows"]
            .as_array()
            .unwrap_or_else(|| panic!("{path}: no weights in this file")),
    };
    assert_eq!(rows.len(), SONG_LENGTH, "{path}: one row per 8-count");
    rows
}

fn numbers(row: &Value) -> impl Iterator<Item = f64> + '_ {
    let row = row.as_array().expect("a row of weights is a list").iter();
    row.map(|weight| weight.as_f64().expect("a weight is a number"))
}

/// Read the weights to play `content` with.
pub fn read(path: &str, content: &Content) -> Vec<Row> {
    let file = read_json(path);
    if !file["cards"].is_null() {
        let same = file["cards"] == json!(content.card_ids);
        assert!(
            same,
            "{path}: these weights were learned with another card list"
        );
    }
    let read_row = |row: &Value| {
        // Rows in coco.json leave out the zeros at the end.
        let mut weights = [0.0; COUNT];
        for (weight, number) in weights.iter_mut().zip(numbers(row)) {
            *weight = number as f32;
        }
        weights
    };
    rows_of(path, &file, content.level.as_deref())
        .iter()
        .map(read_row)
        .collect()
}

/// Replace the weights in coco.json by those of three files, for levels 1 to 3. Three decimals are
/// plenty: a point is 1, and choices closer than that rounding are worth the same.
pub fn export(paths: &[String], coco_path: &str) {
    let mut coco = read_json(coco_path);
    let mut cards = None;
    let mut levels = vec![];
    for (number, path) in (1..).zip(paths) {
        let file = read_json(path);
        if !file["cards"].is_null() {
            let same = cards.get_or_insert(file["cards"].clone()) == &file["cards"];
            assert!(
                same,
                "{path}: these weights were learned with another card list"
            );
        }
        let rows: Vec<String> = rows_of(path, &file, None)
            .iter()
            .map(|row| format!("      {}", round(row)))
            .collect();
        levels.push(format!(
            "    \"lvl_{number:03}\": [\n{}\n    ]",
            rows.join(",\n")
        ));
    }
    // Bare rows do not say which cards they are for: those of the file they replace.
    let cards = cards.unwrap_or_else(|| coco["cards"].take());
    let default = &coco["default"];
    let levels = levels.join(",\n");
    let text = format!(
        "{{\n  \"cards\": {cards},\n  \"default\": {default},\n  \"levels\": {{\n{levels}\n  }}\n}}\n"
    );
    write_text(coco_path, &text);
}

fn round(row: &Value) -> String {
    let mut weights: Vec<String> = numbers(row)
        .map(|weight| {
            let text = format!("{weight:.3}");
            let short = text.trim_end_matches('0').trim_end_matches('.');
            if short == "-0" {
                "0".to_string()
            } else {
                short.to_string()
            }
        })
        .collect();
    while weights.last().is_some_and(|weight| weight == "0") {
        weights.pop();
    }
    format!("[{}]", weights.join(","))
}
