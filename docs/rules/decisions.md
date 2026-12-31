game-rules.md should have the rules written in the style of a board game rulebook.

The eight card starting deck is for use with the lessons module. When the lessons module is not used, the players should start with a full deck, a lead oriented deck for the lead player and a follow oriented deck for the follow player.

The connection value starts at a mid-low value in the connection range.

The final score formula is style plus connection.

The recovery connection cost is 2. Dedicated recovery / reset cards exist. One reduces the connection penalty to 1, and one reduces the recovery connection cost to 0.

Moves match only on positions.

v1 of Clave excludes flourish state tracking, and it excludes the cierre.

v1 of Clave includes the lessons module.

## 2026-07-18 — Stumble turn timing

A stumble replaces only step 2, **Dance**. If the stumble does not reduce Connection
to 0, the active player continues to step 3 (the optional lesson) and step 4
(cleanup). This keeps “no other dance cards” scoped to the dance step and avoids a
bad-hand death spiral. Connection reaching 0 still ends the game immediately.

## 2026-07-19 — Position tags describe entry compatibility

A Move's position tags describe the couple's state at the **start** of that 8-count.
The figure may contain a normal re-grip, release, or opening-out action; those internal
changes do not require a separate Position card. Half-Open and Half-Closed remain
exact game states rather than inheriting every Open or Closed match automatically, so
each card explicitly lists every compatible state. This keeps compatibility
data-driven and lets individual handhold requirements remain tactically meaningful.

The starter deck now contains 2 Open Positions, 1 Closed Position, the four basic
turns, and 1 Cross Body Lead. Cross Body Lead is the starter's reliable bridge out of
Closed and replaces the third Open Position; the starter remains eight cards.
_The starter's contents are amended again by the 2026-10-23 Hand Twist ruling below._

## 2026-07-19 — Foundational Cross Body Lead is split by entry family

The former all-position **Cross Body Lead** is now two Beginner Move cards. **Cross
Body Lead — Open** (`mov_005`) lists Open and Half-Open; **Cross Body Lead — Closed**
(`mov_013`) lists Closed and Half-Closed. Both remain worth 2 Style. This makes the
starting handhold a visible card choice instead of hiding two distinct setups behind
one universal card.

The eight-card starter uses the Closed version, preserving its second route from
Closed alongside Follow Right Turn. Both versions are always available as Beginner
lessons, and the Lead full deck divides its former two foundational Cross Body Leads
into one Open and one Closed copy.

## 2026-07-20 — The song begins in Open Position

_Superseded by the 2026-10-19 opening-Position ruling below._

Before either player shuffles, the Lead places one Open Position from their starter
deck on the floor. It remains a Lead-owned card and is discarded normally when a
transition, stumble, or phrase ending clears it. The first turn therefore follows the
normal established-floor order: **Move, optional Position, optional Flourish**. This
starting card is not a Position played during that turn.

Only the beginning of the game receives this preset Position. A later empty floor—at
the second phrase or after a stumble—still requires an atomic matching Position + Move
opening. Opening-hand mulligans now check for a Move compatible with the visible Open
Position. The digital floor is displayed as Move → Position → Flourish to teach the
usual play sequence; an empty-floor Position may still be staged in the middle slot
before its matching Move is supplied.

## 2026-07-20 — End-of-turn cleanup discards the whole hand

At the end of every turn, the active player discards **all** cards remaining in their
hand and draws a new hand of four. There is no choice to retain cards or discard only
some of them. If the draw pile runs out, the discard pile is shuffled and drawing
continues, following the standard deck-building cleanup rhythm exemplified by
Dominion.

This ruling replaces the former optional “Freshen Up” selection. A surviving stumble
still proceeds through the optional lesson and mandatory cleanup; only the contents
of cleanup have changed. The web client commits cleanup when the player finishes the
lesson step and animates the entire remaining hand into the discard pile before the
privacy handoff appears.

## 2026-10-19 — The Lead chooses the opening Position (issue #18)

The song starts on an empty floor, with both full eight-card starter decks shuffled
and four cards dealt to each player. No Open Position is placed automatically. The
Lead's first card play chooses how to connect: a Position from their hand followed
by a matching Move. The existing atomic Position + Move opening rule applies, with
the web client staging the Position before committing the pair. The opening Position
counts toward the turn's two-Position limit; a transition and Flourish may follow.

This supersedes the preset Open Position ruling above. Opening-hand mulligans check
for a matching Position and Move in hand for either role. Basic and Stumble remain
available, and leave the floor empty until someone opens. Later empty floors and
established-floor Move → Position → Flourish play are unchanged.

## 2026-10-19 — A Flourish in the Beginner supply (issue #19)

Hand Twist (`flo_003`) moves from Intermediate to Beginner so both players can buy a
Flourish from the always-available $1 supply. Its role-neutral name and Open/Half-Open
tags make it a fit for the Beginner supply; its 1 Style and play requirements stay
the same. Its two physical copies move to the Beginner supply, leaving 20 cards in
the Intermediate lessons deck. Starter and full decks keep their existing contents.
_The starter clause is superseded by the 2026-10-23 Hand Twist ruling below, which
puts one copy of Hand Twist in the starter deck; the full decks are unchanged._

## 2026-10-23 — The song card has two faces: take the song, or make a call

As a dance step ends the active player turns one face of the song card, not both:
either take its bonus, or **make a call** that stands over the partner's next 8-count.
Giving up an unmet condition costs nothing. Adjusting the hold gives the bonus up the
same way. A stumble turns neither face.

Reason: the baseline game had no decision worth making. Across 1,000 competent
simulated games the whole turn was worth **1.90** Style-plus-Connection from best play
to worst, with ~2.9 complete card sequences tied for best; the loss path had never run
(**0.0%** losses, 0.00 stumbles per game); 76% of games landed in one rating band and
the score spread was **sd/mean 0.08**. Pricing the song card against a call takes the
measured per-turn spread to 7.4–13.0 points and makes difficulty a dial the pair turns
every 8-count: 0.0% losses for cautious calling, 0.5% sensible, 28.8% bold, 99.8%
reckless.

_"A stumble turns neither face" was enforced in the engine on 2026-10-24. Count 5 pays
its +1 Connection for playing no Position card, which a stumble always satisfies, so a
stumble on count 5 was being paid the bonus — and with Reconnect in hand it was a net
Connection gain. The one guard that decides which face is turned now reads the stumble
too, so the preview the table shows and the bonus the engine pays cannot disagree._

## 2026-10-23 — The seven calls are the game's own vocabulary, and `call_` is not a card

The calls are Stay with me (0 Style), Open it up (1), Echo me (2), Change the room (3),
Stay close (4), Style it (4), and Show me something (8). They live in content as
`rules.call.options` with ids `call_001`–`call_007`. A call is a clause, not a card: no
art, no copies, no deck, and the five card-ID prefixes (`pos_`, `mov_`, `flo_`, `rec_`,
`song_`) are unchanged. `CLAUDE.md` and `AGENTS.md` now list `call_` alongside them so
the convention stays discoverable. "Style it" replaces the design drafts' "Give me a
turn", which asked for a Flourish rather than a turn.

Named plainly, because the repo holds itself to a sourcing standard: **the seven English
phrases are Clave's own vocabulary, not scene doctrine.** Lead-follow compression and
extension in `research/salsa-dance-positions-moves-footwork-and-flourishes.md`
_inspired_ Stay close and Open it up, but the source describes compression as a signal
for a backward step and extension as one for a forward step or turn setup — the
analogy is ours. **Afinque** (the locked-in groove) and the coro-pregón structure
behind the montuno are attested terms; the call names are a design conceit, and the
rulebook presents them as things a couple says to each other, not as dance terms.

## 2026-10-23 — No call crosses a phrase ending, and none is made from an empty floor

A call may not be made on the last 8-count of a phrase (8-counts 8 and 16), so nobody
is ever called into 8-count 1 or 9: the phrase ending clears the table and resets
afinque, and an ask may not survive it. A call also requires a position on the floor
when the dance step ends — you cannot ask for something from a floor you never left.
Taking the hold is how a player with no matching Move still leaves one.

Two invariants follow and are asserted in the engine's property walk: no call stands
over the dance step that begins 8-count 1 or 9, and no standing call ever faces an
empty floor. A walk of 4,622 states across four policies violated neither, and found
no state in which a call stood over an empty floor. The floor test belongs to the
moment the call is *made*, not the moment it is answered: a player who danced the basic
may still call, which is legitimate and rather good play ("I had nothing, but I am
still asking you for something") as long as the couple is in a position.

## 2026-10-23 — A dropped call costs 1 Connection, and a Recovery card covers it

A call that goes unanswered **drops** at the end of the answerer's dance step: the
couple loses **1 Connection**, afinque breaks, and the phrase is no longer clean. A
stumble drops the call too, at no cost beyond the stumble's own. Instead, at any point
in the dance step the answerer may **cover** the call by discarding a Recovery card
from hand: the call is cleared, no Connection is lost, the phrase stays clean, and
afinque still breaks. A Recovery card's printed Connection cost applies to stumbles
only. Covering is its own action, taken during the dance step, so covering a call and
making one are never the same decision.

If a dropped call takes Connection to 0 the game is lost immediately, on the same
terminal path a stumble uses: the final score is Style alone, there is no rating, the
phrase is not scored, and the standing call is cleared rather than left over a dead
game.

Reason: this is the first involuntary Connection cost in the game's history. The
baseline measured **0.0%** losses and 0.00 stumbles over 1,000 competent games —
Connection was a one-way ratchet. Priced at 1, every measured loss is now a dropped
call while stumbles stay at 0.00 for every competent dial, and Recovery cards go from
never bought by any policy in 1,800 games to 1.8–3.5 copies per game. Taking the
Recovery valve away moves bold play from 28.8% losses to 79%, which is why the cover
is a rule and not a nicety.

## 2026-10-23 — Afinque: links, the bonus table, and the phrase reset

Afinque is one shared count of calls answered in a row, either player's. Each answer
adds a link, to a maximum of five, and pays that answer extra Style from the table
+0 / +0 / +1 / +1 / +2 (content `rules.call.afinqueBonus`). It breaks to zero on a
dropped call, a covered call, a stumble, or any 8-count in which no Move was danced,
and it resets to zero at every phrase ending. Declining to call does not break it — the
chain survives as long as the partner dances a Move, which is the pair's free stopping
point.

Reason: the table pays nothing until the third link so that a chain is something the
pair builds rather than a bonus for a single answer. Measured, the longest run is
5.0 links for a cautious pair and 3.1 for a bold one, and all calling together stays
23–41% of final Style — inside the 45% ceiling that keeps the dance, rather than the
conversation about it, the game. Stay with me stays at 0 Style for the same reason: at
1 Style a cautious pair that answers nothing else scored 76.3 against 62.2, at an
unchanged 0.0% loss rate — fourteen free points for the pair that takes no risk.

At the other end of the ladder, **Show me something is deliberately priced at 8** —
raised from 6 on re-measurement. It is the one ask a deck of $1 Beginner Moves cannot
answer (0.0% answerable for that deck against 14% for one that buys Intermediate and
Advanced Moves), so it is where the lessons module is paid for: at 6 Style the best
deck beat buy-the-$1-Move-every-turn by 7.8%, at 8 by 11.1%. A tuner should not move
this number casually — it carries the deckbuilding target on its own, and the call's
whole share of final Style stays at 23–41% either way.

## 2026-10-23 — Taking and adjusting the hold

Before playing any other card in an 8-count, a player may play one Position card from
hand: **taking the hold** on an empty floor, or **adjusting the hold** on an
established one (the replaced card goes to its owner's discard pile; the same position
is refused). It counts toward the turn's two Positions, it gives up this 8-count's song
bonus, and a Move, a transition, and a Flourish may follow as usual. Adjusting counts
as changing the position; taking an empty floor does not.

Reason: before this, what a player could be asked for was decided entirely by the floor
their partner happened to leave. With the hold rules switched off, Stay close is
answerable on 7–11% of 8-counts, on 9–11% of 8-counts no call at all can be answered,
and the dead-turn rate is 10–11%; with them those measure 33–34%, 4–5% and 6–9%, and a
sensible pair scores 60.3 instead of 52.5. The forfeited song bonus is what keeps it
from being free. Not claimed: the hold does **not** fix the count-9 dead turn (33% with
the hold against 31% without — the empty-floor opening already plays a Position and a
matching Move together there).

## 2026-10-23 — The five-rung resolution ladder

Every 8-count ends on exactly one rung — **perfect**, **clean**, **awkward**,
**recovered**, or **break** — tested in that precedence order: break, recovered,
perfect, awkward, clean. Rungs carry no scoring of their own; the Connection and
afinque effects in the rulebook's table belong to the rules that cause them (the drop,
the cover, the stumble). History entries keep the existing `outcome` field with its
existing meaning and gain `rung` beside it, so stored games stay readable.

Reason, with its limit stated: this is the transcript layer the phrase strip and the
end-of-song recap read, and the concept brief's promise that imperfect outcomes get
"their own texture and scoring" is half kept here — the texture is the ladder, the
scoring is the drop and the cover. All five rungs occur in play: perfect 0–78.9%, clean
12.1–94.0%, awkward 5.1–23.0%, recovered 0–19.6%, break 0% for every competent dial and
16.1% for random play.

## 2026-10-23 — A clean phrase requires no stumble and no dropped call

The Clean phrase bonus (+3 Style) now requires that neither player stumbled **and**
that no call was dropped this phrase. A covered call leaves the phrase clean.

Reason: it fired in **100.0%** of phrases for every competent policy — a participation
prize. Re-conditioned it measures 37.0% for a sensible pair, 84.5% for a cautious one
and 9.2% for a bold one, inside the 35–75% band set for ordinary play. The collision is
deliberate and bounded: **Clean** is also the name of an 8-count rung (a Move danced,
no call standing). The rung describes one 8-count, the bonus tests a whole phrase, and
a phrase can score the bonus without containing a single Clean rung — rulebook 6.5 says
so where a player will read it.

## 2026-10-23 — Hand Twist joins the starter in place of Lead Left Turn

The eight-card starter deck is now 2 × Open Position, 1 × Closed Position, Follow Right
Turn, Follow Left Turn, Lead Right Turn, Cross Body Lead — Closed, and **Hand Twist**.
Lead Left Turn leaves the starter and stays a $1 Beginner lesson. This supersedes
"Starter and full decks keep their existing contents" in the 2026-10-19 ruling on a
Flourish in the Beginner supply, for the starter only: the no-lessons variant's full
decks (rulebook §11) are unchanged.

Reason: Lead Left Turn and Lead Right Turn are mechanically identical in v1 (Open and
Half-Open, 1 Style), so the starter spent two of its eight cards on the same card —
while no player could flourish at all before buying one, which measured as **0.0%**
shared flair and a pose finish in ~**1.2%** of phrases. With the swap a Flourish is in
50.0% of opening hands, shared flair rises to 78–96%, and the two cuerpo horn cards
stop being dead (counts 3 and 7 fire in 50% and 45% of games, from 0.0%). The
opening-hand integers were recomputed by enumerating every starting hand, not
estimated: 88.6% of opening hands can open the floor and 7.1% hold no Position at all,
so the §4 mulligan still does the work it was added for.

The over-correction is recorded rather than tuned away: at 78–96% the Shared flair
bonus is nearly a participation prize again, and no number in the content moves that
rate — the rate is set by a Flourish being in half of all opening hands and by four
song cards paying for one. If the couch gate agrees it has stopped being a decision,
the cheap answer is `phraseBonuses.sharedFlair` back to 1, which is a JSON-only
change.

## 2026-10-23 — Private lessons go on top of the draw pile

A private lesson (Intermediate or Advanced) goes on **top** of the buyer's draw pile —
you just learned it, and you dance it next turn. A Beginner group class still goes to
the discard pile, and so does a Move copied from a partner. The destinations are
content, per tier (`rules.lessonToDrawTop`).

Reason: the measured baseline never bought a private lesson at all — 0.00 per game for
the greedy policy. A card bought at $2 or $3 that resurfaces an unknown number of turns
later cannot compete with a $1 Move in a 16-8-count song, so the whole lessons module
collapsed to buying the cheapest Move every turn: the best deck beat that strategy by
2.2%. Learning it for next turn is both the stronger play and the truer fiction, and
the best deck now beats $1-spam by 11.1%.

## 2026-10-23 — Ponche (`flo_005`), a Beginner Pose worth no Style

Ponche is a new Beginner Flourish: any position, **0 Style**, **Pose**, $1 from the
Beginner supply, 2 copies in the physical prototype. It scores nothing itself — it
makes the 8-count a pose, which is what the pose finish bonus and song card 16's first
branch look for.

Basis, with the conceit named: ponche is attested in
`research/salsa-dance-positions-moves-footwork-and-flourishes.md` as a phrase-ending
accent dancers mark on beat 8, and the source attributes it to **Cuban timba**. Clave's
one song is Oscar D'León's 1975 _Llorarás_ — salsa dura — so the card is admitted here
**by analogy**: a timba phrase-marker standing in for the full stop this arrangement
plainly has. Its `any` position tag follows the reasoning the 2026-07-19 veracity audit
used for the Arm Overheads, and deliberately not the one it used for Dip, which stays
Closed-only.

0 Style is a balance decision. At 1 Style the card would have matched Hand Twist's
tier, price and Style with strictly wider positions and the Pose flag — strictly
dominating the card this same change puts in the starter. At 0 it buys the finish, not
the points. The measured rate, against a baseline of **1.2%** of phrases, is **24–35%** of final
phrases for a pair that buys Ponche in time: it is a $1 group class, so it lands in the
discard pile and has to cycle back, which makes the finish a draw to plan for rather
than a certainty. Whether that is now too hard instead is a question for the couch
gate, not the simulator.

## 2026-10-23 — The montuno gets louder: the song-deck retune

Starting values for this change (the full table lives in `docs/cards/v1-card-list.md`,
where they are easy to re-tune): the two cuerpo horn cards, counts 3 and 7, fall to +1
Style. The montuno rises — count 9 to +1 Style and +1 Connection, count 10 to +4, 11 to
+6, 12 to +4, 13 to +3 Style and +1 Connection, 14 to +4, and 16 to +7 for a Pose or +3
for a Flourish. Count 15, "Response", now reads "+4 Style if you answer the call
standing over you", the one new condition op (`answeredCall`). Every song card except
counts 8 and 16 prints a favoured call, and the phrase-end pose finish bonus rises from
+3 to +4. Counts 1–7's favoured calls must be answerable from the starter deck — a
content test enforces it, so the song can never instruct a new pair into a guaranteed
Connection loss.

Reason: the crescendo was in the song's structure but not in its numbers. Measured,
phrase-2 Style was 1.24× phrase 1, no bonus paid more than +2, and five of the sixteen
cards fired in 0.0–0.6% of games — count 3 was impossible to satisfy in any game at
all. About 80% of an 8-count's Style is the cards in hand, which do not improve 1.5×
between phrases, so the only lever is the ~20% the song controls. After the retune,
song-bonus Style goes from 2.5 in the cuerpo to 12.1 in the montuno (4.8×), phrase 2
reaches 1.62× phrase 1 with calling turned off, count 16 becomes the biggest 8-count in
the song (4.6 Style against a next-best 4.4 on count 12), and 13 of 16 bonuses fire in
at least 15% of games — count 3 from 0.0% to 50%. The horn cards fall rather than rise
because the starter's new Flourish would otherwise lift phrase 1 and flatten the very
curve this is building. Count 11 is +6 rather than +5 for the same reason Show me
something is 8: a Move worth 3+ Style only exists on an Intermediate or Advanced card,
so this card and that call are the two clauses a $1-spam deck can never satisfy, and
together they are what makes the best deck beat it by 11.1%. Two counts still miss:
count 4 fires in 2% of games and count 9 in 14%, and raising what they pay moves
neither (count 4 measures 2% at +1, +2, +3 and +4) — both are limited by what a
four-card hand can reach, not by what the card pays.

## 2026-10-23 — The rating ladder re-fit

The rating minima are **0 / 36 / 50 / 60 / 70 / 82**. The six names and their lines are
unchanged.

Reason: the old ladder (0/20/30/40/50/60) was fitted to a game whose competent scores
clustered at 42–43, which is why 76% of games were Crowd Favorites and Soneros of the
Floor was reached 0.0% of the time. Against 1,482 completed games from four
plausible-human policies on the new rules (min 27, p10 49, median 65, p90 87) the old
minima put a third of the games in one band with only three of six bands reached often
at all. The re-fit measures 0.5 / 11.1 / 21.1 / 29.1 / 23.2 / 15.0% — no band over 40%,
five bands over 8%, and the top band still an achievement at 15.0%, with a 7.4% loss
tail that carries no rating at all.

## 2026-10-23 — Reset turn restores the call as it stood

"Reset turn" (UNDO_TURN) restores the whole 8-count, including both halves of the call:
the call the player made is un-made, and the call that stood over them comes back from
the turn checkpoint rather than being cleared, with afinque and Connection rewound to
match. A call is public state, so nothing is hidden by restoring it — and a reset that
forgot the partner's ask would hand the resetting player a free answer.

Reason: the checkpoint is the only record of the pre-turn call, and it is maintained by
hand in four places, so the undo walk (4,738 states) checks both halves explicitly.

## 2026-10-24 — The song card pays before the call over you is settled

As an 8-count ends, the order is: the call standing over you is **judged** first (song
card 15, "+4 Style if you answer the call standing over you", asks that very question),
then **your own song card pays**, then the call is **settled** — the Style an answer
earns, or the 1 Connection a drop costs. A Connection the song card pays is therefore in
hand before a dropped call spends it, and an 8-count whose own card covers the drop does
not lose the dance. Three 8-counts can show the difference: counts **5, 8 and 13** pay
Connection and can have a call standing over them. Counts 1 and 9 pay Connection too, but
no call crosses a phrase ending into them.

Reason: it keeps §7's "apply it immediately" true — the song card pays as the dance
resolves, while the drop is charged where §7.1 puts it, at the end of the dance step. The
price of choosing this way is named rather than hidden: at the Connection ceiling the
order runs against the couple, because the card's +1 is wasted at 10 before the drop takes
one back, where settling the call first would have left them at 10. Of the two, losing the
whole dance at Connection 1 is the louder, and this is the order that does not lose it.
The engine already resolved it this way; what was missing was the decision, and
`finishDance`'s own comment, which had it backwards.

## 2026-12-31 — An 8-count with no Move costs 1 Connection

An 8-count that ends with no Move danced — the basic, or an adjusted hold alone — costs the
couple **1 Connection**, charged after the song card pays. Three endings are spared, because
each has its own price already: a stumble costs what a stumble costs, a dropped call costs
only the drop, and a call covered with a Recovery card costs the card. Afinque breaks as before.

**Taking the hold is spared too.** If the floor was empty when the 8-count began and the player
put a Position on it, the 8-count costs nothing, at every level. What counts is the floor as it
stood at the start of the 8-count, before the hold went down. The basic on an empty floor still
pays, and so does adjusting a hold that was already there. The 8-count is still Awkward, still
breaks the afinque, and still gives up the song bonus.

Reason: sitting out was free, so nothing on the floor pushed a pair to dance. With this cost,
the lower start and the dearer drop below, the simulator's average pair loses 18.7% of its
songs where it lost 7.4%, inside the 15–35% set before any tuning. The hold is spared because
the floor clears between phrases: on 8-count 9 an average pair had no Move to dance on 42% of
turns. With the hold charged too, that pair loses 20.3% of its songs; with every 8-count on an
empty floor free, 9.4%. So more than half of its losses came from empty floors, which is mostly
the draw and not a choice. Now any Position in hand is a way through, but it is only a part of
the answer: with no Position either, an unlucky hand still pays, and most of those losses remain.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — The couple starts at 3 Connection

The Connection marker starts at **3**, not 4. The ceiling stays at 10.

Reason: Connection was hardly ever in danger for a pair that knew the game: the simulator's
strong pairs lost fewer than 1 song in 1,000, and now lose about 1%. One less at the start
makes the first phrase about building the hold, not spending it. A named consequence: a basic
and then a bare stumble on the first two 8-counts ends the dance.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — A dropped call costs 2 Connection

A call that goes unanswered costs the couple **2 Connection**, not 1. This supersedes the
amount in the 2026-10-23 ruling on dropped calls; covering is unchanged. The order in the
2026-10-24 ruling stands too, but a song card's +1 no longer pays for a whole drop: a
couple at 1 Connection loses the dance on one, whatever the card pays.

Reason: at 1 Connection a bold ask was nearly always worth the risk, and a Recovery card was
nearly never worth holding: strong pairs used Return to Basic and Reconnect in 0–1% of songs.
At 2, asking for something your partner can really dance matters, and with one of the two now
in each starter they are used in 26–34% and 27–37%. The price falls on pairs who have not
noticed it: an average pair that still judged a drop at its old cost lost 46% of its songs,
measured on an earlier draft of these numbers.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — The seven calls pay 1, 2, 5, 5, 4, 5 and 4

In id order: Stay with me **1** (was 0), Open it up **2** (was 1), Change the room **5**
(was 3), Echo me **5** (was 2), Stay close **4** (unchanged), Style it **5** (was 4) and
Show me something **4** (was 8). The asks are the same. This supersedes the Style values in
the 2026-10-23 rulings.

Reason: at 8 Style, Show me something was 36–40% of a strong pair's calls, whoever was
listening. A flatter table makes the right ask depend on your partner and the floor. On Social
no call is now more than 26% of a strong pair's calls: Open it up is 18–25%, Change the room
16–26%, Show me something 14–19%, Stay close 8–18%, Style it 12–16%, Echo me 6–9% and Stay
with me 3–8%. Class Night is less even: most strong pairs there hardly use Stay with me (under
1%), and Change the room is 30–31% of their calls.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — Variety pays 2 Style for each extra position

The Variety phrase bonus pays **+2 Style** per position beyond the first, not +1.

Reason: moving the couple costs a card and often a lesson, and 1 Style did not cover it. Strong
pairs put Half-Open on the floor in 14–31% of songs and Half-Closed in 0–9%; now those are
26–54% and 56–66%.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — A Move danced from Half-Closed earns 4 more Style

The Half-Closed Position card now reads **+4 Style** for every Move danced from it. The
bonus belongs to the position the Move starts from, so transitioning into Half-Closed pays
nothing until someone dances there. It is not part of the Move's own printed Style: a call
or a song card that asks what a Move is worth reads the Move alone. The other three
positions still score nothing.

Reason: Half-Closed takes four Moves and costs a $2 lesson, and strong pairs put it on the
floor in only 0–9% of songs. With this and the dearer Variety bonus it is there in 56–66%.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — Song card 4 favours Stay close

Song card 4, "Make it count", now favours **Stay close** (was Open it up), as song card 5
does. Its bonus is unchanged, and both starters can answer the call.

Reason: Open it up was the favoured call on two of the first four 8-counts, and it crowded out
the other asks. With this and the ruling on the seven calls, Open it up is 18–25% of a strong
pair's calls and Stay close 8–18%.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — Change of Place (Enchufla) is worth 3 Style

Change of Place (Enchufla) goes from 2 Style to **3**.

Reason: it cost the same lesson as New York Walk and danced from the same positions for 1 Style
less, so there was no reason to learn it: it was danced in 0–3% of strong pairs' songs, and now
in 8–33%.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — Sombrero and Follow Double Turn are worth 5 Style

Sombrero and Follow Double Turn go from 4 Style to **5** each. Their positions, their $3 price
and their two copies in the Advanced deck are the same.

Reason: with both at 4 and the rest of these numbers in place, strong pairs could stop dancing
them. The best-scoring pair in an independent check danced Sombrero in 3.6% of its songs and
Follow Double Turn in 0.2%. At 5, strong pairs dance them in 9–72% and 5–80% of songs. The range
is wide because pairs still tend to favour one or the other. They remain a choice, not a need:
two pairs barred from Advanced lessons still scored 118 and 120, as well as the rest.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — The Arm Overheads are worth 2 Style

Arm Overhead (Lead) and Arm Overhead (Follow) go from 1 Style to **2** each. They still
flourish a Move danced from any position, and are still Intermediate lessons.

Reason: at 1 Style a $2 private lesson paid no more than Hand Twist, a $1 class that both
starters already hold. At 2, strong pairs have them on the floor in 25–46% (Lead) and 29–46%
(Follow) of songs.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — Dip is danced from any position, for 4 Style, as an Intermediate lesson

Dip moves from the Advanced deck to the **Intermediate** deck (2 copies), may flourish a
Move danced from **any** position, and earns **4 Style**, not 3. It is still a Pose. The
Intermediate deck is now 22 cards and the Advanced deck 4. This supersedes the Closed-only
tag kept by the 2026-07-19 veracity audit and repeated in the 2026-10-23 ruling on Ponche.

Reason: a Closed-only Pose sold only in the montuno reached the floor in 0–4% of strong pairs'
songs, so the game's showiest finish was hardly ever seen; it is now 45–53%. The tag is a
balance choice, not a claim about the dance: the audit chose Closed-only and Advanced as the
safer expression, and this gives up some of that.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — Each role has its own nine-card starter deck

Both starters hold 2 × Open Position, 1 × Closed Position, Follow Right Turn and Hand Twist.
The **Lead** adds Lead Right Turn, Lead Left Turn, Cross Body Lead — Closed and Return to
Basic. The **Follow** adds Follow Left Turn, Hesitation, Cross Body Lead — Open and
Reconnect. This supersedes the shared eight-card starter of the 2026-10-23 ruling; the
no-lessons variant's full decks are unchanged. Every favoured call on counts 1–7 must be
answerable from **both** starters, and a content test enforces it.

Reason: with one shared deck the two roles were the same player twice, and Lead Left Turn,
Cross Body Lead — Open and Hesitation were danced in 0–1% of strong pairs' songs. A
Recovery card each means a new couple can cover a call from the first deal. The price: 98 of
the Lead's 126 opening hands and 102 of the Follow's can open the floor (78% and 81%, from
89%), so the mulligan in rulebook §4 has more to do.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — Three levels: Class Night, Social and Showcase

A new dance is started at one of three levels, which change three numbers and nothing else.
**Social** is the default and is the game as the rulebook prints it.

| Level       | Starting Connection | An 8-count with no Move | A dropped call |
| ----------- | ------------------- | ----------------------- | -------------- |
| Class Night | 4                   | free                    | −1             |
| **Social**  | 3                   | −1                      | −2             |
| Showcase    | 3                   | −2                      | −2             |

Taking the hold on an empty floor stays free at every level. A level is fixed for the whole
dance. Levels are content (`levels`, ids `lvl_###`), not cards.

Reason: one set of costs cannot suit a first night and a hundredth. The simulator's beginner
pair loses 6.1% of its songs on Class Night, 23.1% on Social and 29.2% on Showcase; its average
pair loses 2.8%, 18.7% and 25.3%. Before, the two lost 14.4% and 7.4%.

Status: proposed. Not adopted until Jacob confirms.

## 2026-12-31 — The rating ladder moves with the scores

The rating minima are **0 / 38 / 54 / 64 / 75 / 87** (were 0 / 36 / 50 / 60 / 70 / 82), the
same at all three levels. The six names and their lines are unchanged.

Reason: the scores moved, so each name keeps roughly the share of finished songs it had for the
same average pair: 1%, 11%, 34%, 63% and 87% of finished songs fell below the five steps, and
on Social all five are still within 3 points of that. On Class Night, where scores run higher,
they are up to 8 points lower.

Status: proposed. Not adopted until Jacob confirms.

The measurements in the 2026-12-31 rulings come from a simulator, not from people. "Strong"
pairs are trained from nothing on the rules they are measured on: five pairs on the old rules
and twelve on Social, six of them an independent check's, over 16,000 songs each, given as the lowest and highest pair. That check
also trained two more old-rules pairs, which is where the 9% for Half-Closed comes from.
Another pair could fall outside any of these ranges. Every card is on the floor in at least 5%
of each of the twelve Social pairs' songs; the lowest is Follow Double Turn, at 5.5% for one pair.
Before, seven of the 24 were under 5% for all five pairs (Lead Left Turn, Cross Body Lead —
Open, Hesitation, Enchufla, Dip, Return to Basic and Reconnect). "Average" and "beginner" are
the same two fixed players throughout, over 16,000 songs. The couch gate still has the last
word.
