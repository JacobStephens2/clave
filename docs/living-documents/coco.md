# How Coco thinks

Coco is the partner you dance with when you play alone. This page says what Coco knows, how it
chooses, and how to teach it again when the rules or cards change.

## What Coco can see

Exactly what a person in that seat can: `chooseBotAction` takes a `PlayerSnapshot` and nothing
else. It never sees your hand, either draw pile's order, or the lessons still to come. A test
re-deals all of those and expects the same choice.

What it does know about you is public: which cards your deck started with, everything you have
learned since, and what is on the floor. So it can count every hand you might be holding.

## How it chooses

Each turn Coco lays out every way it could finish the 8-count, with every call it could make, and
gives each one a value:

- the Style it banks now, by the rulebook, plus
- what the rest of the song is expected to be worth from there.

The second part is learned. It is a weighted sum of plain facts: Connection left, the afinque
run, the hold on the floor, what each deck is made of, how many of your possible hands could
answer the call, how many would drop it. There is one row of weights for each 8-count of the
song and one set of rows for each level. Lessons are weighed the same way.

- `packages/engine/src/judgement.ts`: the facts and the sum.
- `packages/engine/src/bot.ts`: turning the best plan into one legal action at a time, the three
  skills, and `adviseCall`.
- `packages/content/src/data/coco.json`: the weights. They sit beside the rules, not in them, so a
  better-taught Coco never changes a song's content hash.

## Skills

Expert always takes the plan it values most. Social dancer and Learning misjudge each option by a
few points first. The misjudgement belongs to that option on that 8-count of that song, so a plan
begun is a plan kept, and a saved song plays on the same way.

## Coco's notes

`adviseCall` weighs every way you could have ended your own 8-count, from your own snapshot. It
returns each call's chance of an answer, what the answer would pay, and how many points the choice
is behind the best one. It cannot give away Coco's hand, because it never had it.

## Teaching Coco again

Do this after any change to a card, a payout or a rule. `tools/trainer` holds a fast copy of the
rules in Rust that plays about 15,000 songs a second. Coco starts knowing nothing, plays itself
with some deliberate wandering, fits the weights to how the songs turned out, and repeats. Its
README has the steps, including the check that its rules and its judgement still match this
engine turn for turn.
