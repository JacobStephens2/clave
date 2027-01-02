//! The game's own content, read from the JSON that `contentForLevel(level).content` gives.

use serde_json::Value;

/// A card, as its place in the content's card list.
pub type CardIndex = u8;
/// Open, Closed, Half-Open or Half-Closed, as 0 to 3. A set of them is a bit mask.
pub type PositionIndex = u8;

/// As many cards and calls as the weights leave places for (feature.rs).
pub const MAX_CARDS: usize = 25;
pub const MAX_CALLS: usize = 7;
pub const SONG_LENGTH: usize = 16;
pub const PHRASE_LENGTH: usize = 8;
/// From this Style on a Move is "strong", which the features count apart.
pub const STRONG_STYLE: i32 = 3;

const POSITIONS: [&str; 4] = ["Open", "Closed", "Half-Open", "Half-Closed"];

#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    Position,
    Move,
    Flourish,
    Recovery,
}

#[derive(Clone, Copy)]
pub struct Card {
    pub kind: Kind,
    /// Which position a Position card is.
    pub position: PositionIndex,
    /// The positions a Move or Flourish may be danced from.
    pub danced_from: u8,
    pub style: i32,
    pub pose: bool,
    /// What stumbling on a Recovery costs.
    pub connection_cost: i32,
}

/// What a call asks for, or what a song card pays for.
#[derive(Clone, Copy)]
pub enum Condition {
    MoveStyleAtMost(i32),
    MoveStyleAtLeast(i32),
    MoveFrom(u8),
    FlourishPlayed,
    PosePlayed,
    NoPositionPlayed,
    SamePositionAsPreviousMove,
    EndsInPosition(u8),
    PositionChanged,
    PartnerPlayedMoveGame,
    PartnerPlayedMovePhrase,
    CardsPlayedAtLeast(i32),
    AnsweredCall,
}

pub struct Call {
    pub id: String,
    pub name: String,
    pub style: i32,
    pub condition: Condition,
}

pub struct Bonus {
    pub condition: Condition,
    pub style: i32,
    pub connection: i32,
}

pub struct SongCard {
    pub favoured_call: Option<u8>,
    pub bonuses: Vec<Bonus>,
}

pub struct PhraseBonuses {
    pub clean: i32,
    pub variety_per_extra_position: i32,
    pub shared_flair: i32,
    pub pose_finish: i32,
}

/// The rules, cards and song of one level.
pub struct Content {
    /// The level these rules are for, when the content names one.
    pub level: Option<String>,
    pub card_ids: Vec<String>,
    pub card_names: Vec<String>,
    pub cards: Vec<Card>,
    /// Extra Style for a Move danced from each position.
    pub move_style_from: [i32; 4],
    pub calls: Vec<Call>,
    pub song: Vec<SongCard>,
    /// The Lead's starting deck, then the Follow's.
    pub starters: [Vec<CardIndex>; 2],
    pub beginner_supply: Vec<CardIndex>,
    pub intermediate_deck: Vec<CardIndex>,
    pub advanced_deck: Vec<CardIndex>,
    pub initial_connection: i32,
    pub maximum_connection: i32,
    pub initial_style: i32,
    pub starting_money: i32,
    pub income_per_turn: i32,
    pub hand_size: usize,
    pub stumble_cost: i32,
    pub awkward_cost: i32,
    /// Taking the hold on an empty floor spares the awkward cost.
    pub awkward_free_when_hold_taken: bool,
    /// Beginner, intermediate, advanced, as `lessonCosts` names them.
    pub lesson_costs: [i32; 3],
    pub lesson_to_draw_top: [bool; 3],
    pub phrase_bonuses: PhraseBonuses,
    pub missed_call_cost: i32,
    pub in_pocket_style: i32,
    pub afinque_bonus: Vec<i32>,
}

fn whole(value: &Value) -> i32 {
    value.as_i64().expect("content: expected a whole number") as i32
}

fn whole_or_zero(value: &Value) -> i32 {
    value.as_i64().unwrap_or(0) as i32
}

fn text(value: &Value) -> &str {
    value.as_str().expect("content: expected text")
}

fn list(value: &Value) -> &[Value] {
    value.as_array().expect("content: expected a list")
}

fn position_index(value: &Value) -> PositionIndex {
    let name = text(value);
    let index = POSITIONS.iter().position(|position| *position == name);
    index.unwrap_or_else(|| panic!("content: unknown position {name}")) as PositionIndex
}

fn position_mask(value: &Value) -> u8 {
    if value == "any" {
        return 0b1111;
    }
    let positions = list(value).iter();
    positions.fold(0, |mask, position| mask | 1 << position_index(position))
}

fn read_condition(value: &Value) -> Condition {
    let amount = || whole(&value["value"]);
    match text(&value["op"]) {
        "moveStyleAtMost" => Condition::MoveStyleAtMost(amount()),
        "moveStyleAtLeast" => Condition::MoveStyleAtLeast(amount()),
        "moveFrom" => Condition::MoveFrom(position_mask(&value["positions"])),
        "flourishPlayed" => Condition::FlourishPlayed,
        "posePlayed" => Condition::PosePlayed,
        "noPositionPlayed" => Condition::NoPositionPlayed,
        "samePositionAsPreviousMove" => Condition::SamePositionAsPreviousMove,
        "endsInPosition" => Condition::EndsInPosition(1 << position_index(&value["position"])),
        "positionChanged" => Condition::PositionChanged,
        "partnerPlayedMoveGame" => Condition::PartnerPlayedMoveGame,
        "partnerPlayedMovePhrase" => Condition::PartnerPlayedMovePhrase,
        "cardsPlayedAtLeast" => Condition::CardsPlayedAtLeast(amount()),
        "answeredCall" => Condition::AnsweredCall,
        other => panic!("content: unknown condition {other}"),
    }
}

fn read_card(value: &Value) -> Card {
    let kind = match text(&value["type"]) {
        "position" => Kind::Position,
        "move" => Kind::Move,
        "flourish" => Kind::Flourish,
        "recovery" => Kind::Recovery,
        other => panic!("content: unknown card type {other}"),
    };
    let is_position = kind == Kind::Position;
    let is_danced = matches!(kind, Kind::Move | Kind::Flourish);
    Card {
        kind,
        position: if is_position {
            position_index(&value["position"])
        } else {
            0
        },
        danced_from: if is_danced {
            position_mask(&value["positions"])
        } else {
            0
        },
        style: if is_danced { whole(&value["style"]) } else { 0 },
        pose: value["pose"].as_bool().unwrap_or(false),
        connection_cost: whole_or_zero(&value["connectionCost"]),
    }
}

impl Content {
    pub fn read(path: &str) -> Content {
        let bytes = std::fs::read(path).unwrap_or_else(|error| panic!("{path}: {error}"));
        let json = serde_json::from_slice(&bytes);
        Content::from_json(&json.unwrap_or_else(|error| panic!("{path}: {error}")))
    }

    fn from_json(json: &Value) -> Content {
        let rules = &json["rules"];
        let decks = &json["decks"];
        let call_rules = &rules["call"];
        let phrase_bonuses = &rules["phraseBonuses"];
        let card_list = list(&json["cards"]);
        let call_list = list(&call_rules["options"]);
        assert!(
            card_list.len() <= MAX_CARDS,
            "content: more than {MAX_CARDS} cards"
        );
        assert!(
            call_list.len() <= MAX_CALLS,
            "content: more than {MAX_CALLS} calls"
        );
        assert_eq!(
            list(&json["song"]["cards"]).len(),
            SONG_LENGTH,
            "content: song length"
        );

        let column = |name: &str| -> Vec<String> {
            card_list
                .iter()
                .map(|card| text(&card[name]).to_string())
                .collect()
        };
        let card_ids = column("id");
        let card_index = |id: &Value| -> CardIndex {
            let index = card_ids.iter().position(|known| known == text(id));
            index.unwrap_or_else(|| panic!("content: unknown card {id}")) as CardIndex
        };
        let deck = |entries: &Value| -> Vec<CardIndex> {
            let copies =
                |entry: &Value| vec![card_index(&entry["cardId"]); whole(&entry["count"]) as usize];
            list(entries).iter().flat_map(copies).collect()
        };
        let lead_starter = deck(&decks["starter"]);
        let follow_starter = match &decks["starterFollow"] {
            Value::Null => lead_starter.clone(),
            entries => deck(entries),
        };

        let mut move_style_from = [0; 4];
        for card in card_list.iter().filter(|card| card["type"] == "position") {
            move_style_from[position_index(&card["position"]) as usize] =
                whole_or_zero(&card["moveStyle"]);
        }

        let calls: Vec<Call> = call_list
            .iter()
            .map(|call| Call {
                id: text(&call["id"]).to_string(),
                name: text(&call["name"]).to_string(),
                style: whole(&call["style"]),
                condition: read_condition(&call["condition"]),
            })
            .collect();
        let song = list(&json["song"]["cards"]).iter().map(|card| SongCard {
            favoured_call: card["favouredCall"].as_str().map(|id| {
                let index = calls.iter().position(|call| call.id == id);
                index.unwrap_or_else(|| panic!("content: unknown call {id}")) as u8
            }),
            bonuses: list(&card["bonuses"])
                .iter()
                .map(|bonus| Bonus {
                    condition: read_condition(&bonus["condition"]),
                    style: whole_or_zero(&bonus["effect"]["style"]),
                    connection: whole_or_zero(&bonus["effect"]["connection"]),
                })
                .collect(),
        });

        let tiers = ["beginner", "intermediate", "advanced"];
        Content {
            level: json["level"].as_str().map(str::to_string),
            cards: card_list.iter().map(read_card).collect(),
            card_names: column("name"),
            move_style_from,
            song: song.collect(),
            starters: [lead_starter, follow_starter],
            beginner_supply: list(&decks["beginnerSupply"])
                .iter()
                .map(&card_index)
                .collect(),
            intermediate_deck: deck(&decks["intermediate"]),
            advanced_deck: deck(&decks["advanced"]),
            initial_connection: whole(&rules["initialConnection"]),
            maximum_connection: whole(&rules["maximumConnection"]),
            initial_style: whole(&rules["initialStyle"]),
            starting_money: whole(&rules["startingMoney"]),
            income_per_turn: whole(&rules["incomePerTurn"]),
            hand_size: whole(&rules["handSize"]) as usize,
            stumble_cost: whole(&rules["stumble"]["defaultConnectionCost"]),
            awkward_cost: whole_or_zero(&rules["awkwardConnectionCost"]),
            awkward_free_when_hold_taken: rules["awkwardFreeWhenHoldTaken"]
                .as_bool()
                .unwrap_or(false),
            lesson_costs: tiers.map(|tier| whole(&rules["lessonCosts"][tier])),
            lesson_to_draw_top: tiers
                .map(|tier| rules["lessonToDrawTop"][tier].as_bool().unwrap_or(false)),
            phrase_bonuses: PhraseBonuses {
                clean: whole(&phrase_bonuses["clean"]),
                variety_per_extra_position: whole(&phrase_bonuses["varietyPerExtraPosition"]),
                shared_flair: whole(&phrase_bonuses["sharedFlair"]),
                pose_finish: whole(&phrase_bonuses["poseFinish"]),
            },
            missed_call_cost: whole(&call_rules["missConnectionCost"]),
            in_pocket_style: whole(&call_rules["inPocketStyle"]),
            afinque_bonus: list(&call_rules["afinqueBonus"])
                .iter()
                .map(whole)
                .collect(),
            calls,
            card_ids,
        }
    }

    #[inline]
    pub fn card(&self, card: CardIndex) -> &Card {
        &self.cards[card as usize]
    }

    /// The Style an answer to `call`, made on 8-count `song_index`, pays the couple whose afinque
    /// run is `links` before it.
    #[inline]
    pub fn answer_pays(&self, call: u8, song_index: usize, links: usize) -> i32 {
        let run = (links + 1).min(self.afinque_bonus.len());
        let in_pocket = self.song[song_index].favoured_call == Some(call);
        self.calls[call as usize].style
            + self.afinque_bonus[run - 1]
            + if in_pocket { self.in_pocket_style } else { 0 }
    }
}
