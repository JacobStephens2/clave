# Coco's trainer

Coco, the solo partner, weighs its choices with the numbers in `packages/content/src/data/coco.json`
(see `docs/living-documents/coco.md`). This Rust program learns them: it is a fast copy of the
rules that plays itself and fits the weights to how the songs turned out. Teach Coco again after
any change to a card, a payout or a rule.

You need Rust (rustup.rs) as well as Node. Run everything from the repo root, with

    npm run build:test-deps
    cargo build --release --manifest-path tools/trainer/Cargo.toml
    trainer=tools/trainer/target/release/clave-trainer
    data=packages/content/src/data/coco.json

1. Write the content of each level, and check that the rules here are still the game's:

       npx tsx tools/trainer/trace.ts 20 lvl_002 tmp/trainer/lvl_002.jsonl
       $trainer parity tmp/trainer/lvl_002.json tmp/trainer/lvl_002.jsonl

2. Train each level (under a minute each; `[iterations songs seed]` may follow), and read its report:

       for n in 1 2 3; do $trainer train tmp/trainer/lvl_00$n.json tmp/trainer/w$n.json; done

3. Ship the weights:

       $trainer export tmp/trainer/w1.json tmp/trainer/w2.json tmp/trainer/w3.json $data
       npx prettier --write $data && npm run build:test-deps

4. Trace the new Coco as in step 1, and check that the game weighs its choices as the trainer does:

       npx tsx tools/trainer/trace.ts 20 lvl_002 tmp/trainer/lvl_002.jsonl
       $trainer agree tmp/trainer/lvl_002.json $data tmp/trainer/lvl_002.jsonl

If step 1 fails, a rule changed: bring `song.rs` and `dance.rs` in line. If step 4 fails, the facts
Coco weighs changed: `feature.rs` must agree index for index with `packages/engine/src/judgement.ts`.

`report` shows how a strong pair does and how often it uses each card and call. `average` shows the
**average pair**: two plausible people who take the points in sight, guess what the partner holds,
and wobble (`average.rs`). Nothing in it is learned, so it says how hard a level is for people.
