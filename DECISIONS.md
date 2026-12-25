# Decisions

Durable choices and the reasoning behind them. Newest last.

## D1 — The site grades process, never profit

`gradeTrade()` scores nine things the trader controlled — stop set, risk size, size
derived from the stop, planned reward, named setup, written reason, stop held,
composure, screenshot — and the profit or loss is reported in a separate box that
never touches the score.

This is the whole product. A beginner who grades themselves on profit learns to
gamble, because gambling works often enough to feel like skill. The test
`"an identical trade grades the same whether it won or lost"` in
`src/lib/grade.test.ts` is the one that must never be weakened.

## D2 — The site reads the chart picture on the trader's own device (Dec 2026)

Replaces the original D2 ("the site does not read the screenshot") and two later
designs that needed a paid AI account: the trader's own key, then a server holding
the owner's. James asked for a picture in and a grade out with no key and no
set-up, so the reader runs in the browser: two small open-source text models
(PP-OCRv4) under `src/lib/chartReader/`, about 18 MB to download once. The older
code is in git at `3590bd9`.

What makes it trustworthy is not the models, it is the cross-check. The labels
down the side of a chart give the price at every height, so a printed price is
compared with where its line sits. When they disagree the number is shown as
doubtful, never as read. The lines are then drawn on the trader's own picture, and
nothing reaches the trade until they say the lines are right.

Buy or sell is never worked out from the stop: "is the stop on the right side" could
then never be answered no.

Measured on 210 charts drawn by TradingView's open-source chart engine, with exact
answers known (`test-fixtures/render-platform.mjs`): of 525 prices, 511 read right,
none stated plainly and wrong, none invented; the rest were missed or flagged. The
fairest figure is the last 42 charts, scored once after the code was final: 99 of
105. About one in six of the right ones still carries a "check this" note, which is
the price of never stating a doubtful one plainly. Twelve are in the test suite. It has also read the price scale of one real TradingView page correctly.

Other platforms word their orders differently ("+100 @27.57", "buy 0.50 at 48.92",
"Avg cost $27.61"). On 20 drawings that imitate four such styles, never seen while
the code was being written, 39 of 55 prices were read right, 14 missed, 2 flagged and
none stated plainly and wrong. Those are imitations, not real screenshots. Photographs
of a screen are straightened first but remain poor, 10 of 44, so the page asks for a
screenshot. Text is read before the picture is turned, because turning it blurs small
digits.

## D3 — Everything stays in the trader's browser

Trades go in `localStorage`, chart pictures in IndexedDB. No account, no server, no
upload: the reader's files are served by this site, and a test fails if any other
part of the code gains a way to send something. Because the site is a static export, that is a property of how it is built
rather than a promise someone is asked to trust.

The cost is stated wherever it matters: clearing browser data deletes the journal,
and it does not follow you to another device. The CSV export exists so that is not
a trap.

## D4 — Content is data, not markup

Lessons, glossary, calculators, drill questions and setups live in `src/content/`
as typed records. Each is consumed more than once — a lesson feeds its page, the
drill filter and the search — so writing it into components would mean keeping the
same fact correct in several places.

`src/content/content.test.ts` enforces the cross-references, and includes a check
that no programming jargon has survived from the site this one replaced.

## D5 — Calculators and lessons share one function

A `Tool` carries its own `compute`, so the worked example printed in a lesson and
the calculator on `/tools/` cannot drift apart. A test asserts every tool still
reproduces the answer its lesson prints.

Consequence, learned the hard way on the first production build: a `Tool` cannot be
passed from a server component into a client component, because functions do not
cross that boundary. Pages pass a `toolId` and the client looks it up.

## D6 — Browser-storage state goes through an external store

React's `set-state-in-effect` rule flags loading `localStorage` inside `useEffect`,
and it is right to. `src/lib/clientStore.ts` exposes the theme, the drill progress
and the journal through `useSyncExternalStore`, so the first render already has the
real value instead of flashing an empty one. The theme additionally gets a
`beforeInteractive` script so `data-theme` is on the document before first paint.

`snapshot()` caches its result, because `useSyncExternalStore` re-renders forever if
the reference changes on every call.

## D7 — Judgement drills include trades that made money and were still bad

Four of the drill questions describe a trade and ask whether it was well taken. Some
of the badly-taken ones are profitable and one of the well-taken ones loses. A test
asserts that both cases exist, because a drill where every good trade wins would
teach exactly the reflex the site is trying to remove.

## D8 — Practice charts are generated, not real market data

`scripts/generate-series.mjs` produces deterministic price series from a seeded
generator. Real data was attempted and is not reachable from this machine — see
`PROVENANCE.md`. For chart markup practice this is genuinely fine: the drill grades
where the trader put the stop and target, and the reveal is only ever "what this
particular series did next". Every page rendering it says it is generated.

## D9 — This site was rebuilt from a programming tutorial, and the seams were hunted

It previously taught Python libraries. The pivot kept the design system, charts,
storage patterns and test setup, and replaced all content. Because stray references
would be a real defect in a beginner's trading site, two things guard against them:
a regex test over all content, and a dedicated copy reviewer that read every page
looking for developer language in user-facing text.

## D10 — Practice is spaced, mixed and short (Dec 2026)

"Today's five" brings a question back after 1, 2, 5, 12, 30 then 60 days, further out
each time it is right and tomorrow when it is wrong, and mixes topics. Spacing has
the strongest evidence of any study habit (a 2020 meta-analysis of 29 studies puts
spaced against massed retrieval practice at g = 0.74). There is no streak to lose:
a trader who feels they must do something every day is learning to overtrade.

No independent study was found showing that chart replay alone makes better traders,
so the site does not claim it.

## D11 — The trades on the home page lose as often as they win (Dec 2026)

A sound plan wins on two of the four and loses on two, and a test holds it to that.
