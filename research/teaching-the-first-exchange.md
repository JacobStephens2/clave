# Teaching Clave’s first exchange

**Teach one decision across both turns.** Let the Lead see a matching pair, choose
between a song bonus and a call, then see the Follow answer from the position they
inherited. Give the pair a chance to try again with different choices.

## Where the opening hint goes wrong

At [revision 3390114](https://github.com/JacobStephens2/clave/blob/3390114a3c7c93d87c392550d1a9a8f4c59cfee8/packages/client/src/turn-intent.ts#L577-L586),
the hint recommends staging any highlighted Position. The [drop handler](https://github.com/JacobStephens2/clave/blob/3390114a3c7c93d87c392550d1a9a8f4c59cfee8/packages/client/src/turn-intent.ts#L380-L398)
stages a Position only when a matching Move is in hand. Another highlighted
Position can immediately take the hold, giving up the [song bonus](../docs/rules/game-rules.md#64-the-hold).

I enumerated every four-card subset of the eight [starter card instances](../packages/content/src/data/cards.json),
counting the two Open cards separately. After both hands were confirmed, I set
each subset as the Lead’s hand and the complement as the draw pile. I classified
the [Lead snapshot](../packages/engine/src/snapshot.ts) using the
[client’s actual offers](../packages/client/src/turn-intent.ts) with no card staged.

| Choices on an empty floor | Hands |
| --- | ---: |
| Every Position can stage a pair | 51 |
| Some Positions stage a pair and others immediately take the hold | 11 |
| Only the hold is available from a Position | 3 |
| No Position in hand | 5 |

These counts describe possible deals before a mulligan. They say nothing about how
often people make a mistake. In the 11 mixed hands, name one valid pair and
distinguish **Stage Position** from **Take the hold** before the player commits.
In the remaining eight hands without a pair, explain the [one redraw](../docs/rules/game-rules.md#4-setup)
when it is available.

## A reproducible choice for two partners

_Superseded: this deal and its scores are from the rules before the 2026-12-31 rulings; the First dance now uses testSeed(73)._

I ran both paths through [the engine](../packages/engine/src/game.ts) with
[testSeed(151)](../packages/client/tests/test-seed.ts) and the default
[song](../packages/content/src/data/song-lloraras.json). Confirm both hands.
The Lead has Open twice, Closed and Follow Left Turn. Stage Open, play Follow
Left Turn, make the choice below and skip the lesson. The Follow plays Follow
Right Turn from Open, then takes the song. Neither player adds a Flourish.

| Lead’s choice | Shared Style after the Follow dances | Connection | Afinque |
| --- | ---: | ---: | ---: |
| Take the song | 3 | 5 | 0 links |
| Call ★ Stay with me | 4 | 4 | 1 link |

Both Moves score one Style each. The Follow earns another from the second song
card. The Lead can bank Connection or give it up for a call. Answering that
favoured call earns one extra Style and starts afinque. The first link itself
pays zero. If the Follow dances the basic instead, the call drops and costs
Connection. [Call and answer rules](../docs/rules/game-rules.md#71-the-call-and-the-answer)
and [afinque](../docs/rules/game-rules.md#72-afinque) explain the tradeoff.

## What to try with players

- **Keep the guidance optional.** In a study of over 45,000 players, contextual
  guidance improved progress in Foldit. The two simpler games showed no similar
  benefit. The experiment found little support for forcing players through one
  sequence. [Andersen et al., CHI 2012, pp. 66–67](https://grail.cs.washington.edu/wp-content/uploads/2015/08/andersen2012tio.pdf#page=8)
  and [Apple’s game onboarding guidance](https://developer.apple.com/app-store/onboarding-for-games/)
  suggest trying a short, replayable exchange alongside free play.
- **Explain what passes between players.** Show the public position, named call
  and what would answer it. Keep any suggested cards on their owner’s screen.
  Ask the Follow to explain what the Lead left them before looking at their own
  cards. This tests [Clave’s communication rules](../docs/rules/game-rules.md#9-talking)
  and [Xbox’s objective clarity guidance](https://learn.microsoft.com/en-us/xbox/accessibility/xbox-accessibility-guidelines/109).
- **Check understanding with the sound off and without dragging.** Can each
  partner tap their way through the exchange and explain why the score changed?
  Use the [existing status announcement](../packages/client/src/components/SnapshotCues.tsx)
  for score feedback. W3C covers [alternatives to dragging](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)
  and [announcing results without moving focus](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).

The deal checks and replay verify mechanics. Whether new players understand the
tradeoff or want a rematch remains a question for a human playtest.

## Automated playtest across six strategies

I used the [envelope API](../packages/engine/src/envelope.ts) at
[3390114](https://github.com/JacobStephens2/clave/commit/3390114a3c7c93d87c392550d1a9a8f4c59cfee8)
for the first four strategies. I repeated them and added two more using the new
private answer hint. Each strategy played the same 200 deals, using
[testSeed](../packages/client/tests/test-seed.ts) with labels 1 through 200.
Both players kept their hands and followed the same strategy using only the active
player's snapshot. Run `npm run build:test-deps` followed by
`npx tsx scripts/playtest-first-dance.ts` to [repeat the test](../scripts/playtest-first-dance.ts).

| Policy | Songs completed | Mean score on completion | Perfect turns |
| --- | ---: | ---: | ---: |
| Dance the basic every turn and skip lessons | 200 | 11.0 | 0 |
| Play the first legal Move or opening pair, otherwise adjust or take the hold if available. Add the first legal Flourish and take the song | 200 | 45.5 | 0 |
| Same, buying the first affordable private Move lesson whenever possible | 200 | 56.1 | 0 |
| Same purchases, making the favoured call whenever legal instead of taking the song | 0 | — | 664 |
| Same calls, following the private hint when an answer exists | 7 | 81.1 | 1,221 |
| Same hints, calling only when Connection is above two | 200 | 60.6 | 1,036 |

Perfect turns include answers in games that ended early. Only seven completions
contribute to the 81.1 mean. No strategy signalled, covered or bought group classes.
Only a hint could prompt a Move after adjusting the hold. The script checks that
every suggested sequence can be played and that it answers the call.

Following the hint helped the pair answer calls, but repeatedly trading away song
bonuses still cost them most games. Holding back on calls when Connection ran low
kept the pair dancing. That led to showing the current Connection and drop cost
together when choosing a call. These results do not estimate a human loss rate or
establish that a balance change would improve the game.
