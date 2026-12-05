# Prediction History

The scorecard uses saved forecasts, not newly rebuilt predictions for past games. Each
archive records its model version, source metadata, time it was known to exist, and
timestamp evidence. `archivedAt` is the preservation time; it is not a claim that the
forecast was first made then. The first archive uses a local Git commit timestamp.
That is local provenance, not independently verified publication.

For each game, “Latest saved before each kickoff” selects the newest archived forecast
known strictly before kickoff. “Earliest saved” shows the first such artifact. A
model rebuilt after kickoff never becomes an eligible forecast for that game.
Results join only when game ID, home team, away team, and kickoff all match. If a
game is rescheduled or identity is ambiguous, its result stays ungraded until the
mapping is reviewed.

## Import and export

Import a JSON object with `schemaVersion: 1` and a `quotes` array. A history export
can also be reimported; the importer reads its `odds` section. Quotes are stored in
this browser separately from saved picks. Export a backup before switching browser
or local app address. Importing odds does not edit forecasts or saved picks.

This example is synthetic and demonstrates the format. Replace every game, price,
timestamp, source, and identifier with the corresponding recorded evidence:

```json
{
  "schemaVersion": 1,
  "quotes": [
    {
      "id": "your-unique-immutable-quote-id",
      "gameId": "2026_07_BUF_KC",
      "home": "KC",
      "away": "BUF",
      "kickoff": "2026-10-25T17:00:00Z",
      "book": "draftkings",
      "capturedAt": "2026-10-23T11:50:00Z",
      "providerUpdatedAt": "2026-10-23T11:49:00Z",
      "source": "Your recorded source explicitly identifying DraftKings",
      "sourceUrl": "https://example.com/recorded-source",
      "phase": "pregame",
      "homeMoneyline": -150,
      "awayMoneyline": 130,
      "homeSpread": -3,
      "awaySpread": 3,
      "total": 47,
      "homeSpreadPrice": -110,
      "awaySpreadPrice": -110,
      "overPrice": -110,
      "underPrice": -110
    }
  ]
}
```

`book` must be `draftkings` or `fanduel`. American prices must be finite numbers
at least +100 or at most -100. Include both sides of a moneyline or spread market;
point spreads must be opposites. Missing market fields may be omitted or `null`.
At least one paired market or total line is required. Times must include a time
zone. A provider update cannot postdate its capture. Pregame capture must be
strictly before kickoff.

The optional provenance fields are `providerEventId`, `sourceSnapshot`,
`sourceFileSha256`, `captureEvidence`, `evidence`, and `notes`. Put additional
nonsecret provenance in `evidence`. Credentials are forbidden, including keys in
source URLs. Unknown top-level fields are rejected. An import fails as a whole
when any quote is invalid. Existing immutable quote IDs cannot be overwritten with
different payloads; import a new ID for a later observation.

Never label consensus or nflverse schedule prices as DraftKings or FanDuel. A
closing line retrieved after kickoff without verified pregame capture must use
`phase: "reported-close"`. It is shown as historical context and excluded from
audited pregame comparisons. A provider’s nested field called `close` alone is not
evidence that the app captured the quote before kickoff.

## Fair comparisons

The default selects each book’s latest eligible capture at or before the archived
forecast’s known time. Both capture and any provider update must satisfy that
cutoff. The optional kickoff comparison allows later pregame prices and is labeled
as a later-market comparison. These are separate timing questions.

Winner accuracy compares the model and book on the same matched completed games.
Games without a recorded moneyline are omitted from both sides. Actual ties are
excluded from the two-way comparison. A tied favorite or model abstention is omitted
from both winner-accuracy denominators, but valid 50% probabilities remain eligible
for probability scoring.

For American odds, positive `a` implies `100 / (a + 100)` and negative `a` implies
`-a / (100 - a)`. The two probabilities are normalized within the same book and
quote to remove that book’s margin. The model is conditioned on a decisive result:
`homeWin / (homeWin + awayWin)`. Binary Brier is the mean squared difference between
that home-win probability and the observed home-win outcome; lower is better. This
single-outcome binary score differs from the sum-over-three-outcomes Brier in the
model’s training report.

Average team-score error includes both team scores from each eligible final.
Spread and total results equal to their lines are pushes. An exactly-on-line model
pick is an abstention, not a successful prediction. Weekly samples are small and do
not establish long-term performance or profitability.
