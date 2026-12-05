// Forecasts stay frozen. Results and prices are joined only by the full game identity.
const BOOKS = new Set(['draftkings', 'fanduel']);
const QUOTE_FIELDS = new Set(['id', 'gameId', 'home', 'away', 'kickoff', 'book', 'capturedAt', 'providerUpdatedAt', 'sourceUrl', 'source', 'phase', 'homeMoneyline', 'awayMoneyline', 'homeSpread', 'awaySpread', 'total', 'homeSpreadPrice', 'awaySpreadPrice', 'overPrice', 'underPrice', 'providerEventId', 'sourceSnapshot', 'sourceFileSha256', 'captureEvidence', 'evidence', 'notes']);
const datePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const clone = value => JSON.parse(JSON.stringify(value));
const present = value => value !== null && value !== undefined;
const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function fail(message) { throw new TypeError(message); }
function object(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${name} must be an object.`);
  return value;
}
function text(value, name, max = 1000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(`${name} must be nonempty text.`);
  return value.trim();
}
function timestamp(value, name) {
  if (typeof value !== 'string' || !datePattern.test(value) || !Number.isFinite(Date.parse(value))) fail(`${name} needs an ISO timestamp with a time zone.`);
  return value;
}
function number(value, name, min = -Infinity, max = Infinity) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(`${name} is outside its valid range.`);
  return value;
}
function integer(value, name, min, max) {
  number(value, name, min, max);
  if (!Number.isInteger(value)) fail(`${name} must be a whole number.`);
  return value;
}
function identity(game) {
  return [game.id ?? game.gameId, game.home, game.away, Date.parse(game.kickoff)].join('|');
}
function checkGame(game, name, idField = 'id') {
  object(game, name);
  text(game[idField], `${name} ID`, 150);
  text(game.home, `${name} home team`, 15);
  text(game.away, `${name} away team`, 15);
  if (game.home === game.away) fail(`${name} must have two different teams.`);
  timestamp(game.kickoff, `${name} kickoff`);
}
function checkPrediction(prediction, name) {
  object(prediction, name);
  number(prediction.homeScore, `${name} home score`, 0, 200);
  number(prediction.awayScore, `${name} away score`, 0, 200);
  for (const key of ['homeWin', 'awayWin', 'tie']) number(prediction[key], `${name} ${key}`, 0, 1);
  const sum = prediction.homeWin + prediction.awayWin + prediction.tie;
  if (Math.abs(sum - 1) > 0.00001) fail(`${name} probabilities must sum to one.`);
}

/** Validate without changing the original artifact; invalid imports fail as a whole. */
export function validateArchive(value) {
  object(value, 'Forecast archive');
  if (value.schemaVersion !== 1) fail('Unsupported forecast archive version.');
  text(value.snapshotId, 'Snapshot ID', 200);
  timestamp(value.archivedAt, 'Archive time');
  timestamp(value.forecastKnownAt, 'Forecast known time');
  if (Date.parse(value.forecastKnownAt) > Date.parse(value.archivedAt)) fail('A forecast cannot be known after it was archived.');
  object(value.forecastKnownAtEvidence, 'Forecast timestamp evidence');
  text(value.forecastKnownAtEvidence.type, 'Forecast evidence type', 100);
  object(value.sourceMeta, 'Forecast source metadata');
  text(value.sourceMeta.modelVersion, 'Forecast model version', 200);
  if (present(value.sourceMeta.fetchedAt)) {
    timestamp(value.sourceMeta.fetchedAt, 'Forecast source retrieval time');
    if (Date.parse(value.sourceMeta.fetchedAt) > Date.parse(value.forecastKnownAt)) fail('Forecast source data cannot be retrieved after the forecast was known.');
  }
  if (!Array.isArray(value.models) || !value.models.length) fail('An archive must identify its models.');
  const modelIds = new Set();
  for (const model of value.models) {
    object(model, 'Archived model');
    text(model.id, 'Model ID', 100);
    if (modelIds.has(model.id)) fail('Duplicate archived model ID.');
    modelIds.add(model.id);
    if (present(model.version)) text(model.version, 'Model version', 200);
  }
  if (!Array.isArray(value.games)) fail('Archived games must be an array.');
  const ids = new Set();
  for (const game of value.games) {
    checkGame(game, 'Archived game');
    integer(game.season, 'Game season', 1900, 2300);
    integer(game.week, 'Game week', 1, 30);
    if (ids.has(game.id)) fail('Duplicate game ID in forecast archive.');
    ids.add(game.id);
    object(game.predictions, 'Archived predictions');
    const predictionIds = Object.keys(game.predictions);
    if (!predictionIds.length) fail('An archived game needs a forecast.');
    for (const id of predictionIds) {
      if (!modelIds.has(id)) fail('An archived prediction references an unknown model.');
      checkPrediction(game.predictions[id], `Prediction ${game.id}/${id}`);
    }
  }
  return clone(value);
}

function american(value, name) {
  if (!present(value)) return null;
  number(value, name, -100000, 100000);
  if (Math.abs(value) < 100) fail(`${name} must be American odds of at least +100 or at most -100.`);
  return value;
}
function paired(value, first, second, checker) {
  if (present(value[first]) !== present(value[second])) fail(`${first} and ${second} must be provided together.`);
  if (present(value[first])) {
    checker(value[first], first);
    checker(value[second], second);
  }
}
function sourceUrl(value) {
  let url;
  try { url = new URL(value); } catch { fail('Quote source needs a valid HTTPS URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password) fail('Quote source needs a credential-free HTTPS URL.');
  for (const key of url.searchParams.keys()) if (/key|token|secret|password|credential/i.test(key)) fail('Do not import keys or credentials in source URLs.');
  return url.href;
}

function noCredentials(value) {
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (/api.?key|access.?token|authorization|password|secret|credential/i.test(key)) fail('Do not import credentials or secret fields with odds.');
      noCredentials(item);
    }
  } else if (typeof value === 'string' && /(?:\bBearer\s+[A-Za-z0-9._-]{12,}|\bsb_secret_[A-Za-z0-9_-]+|\bsbp_[A-Za-z0-9_-]{15,}|\bGOCSPX-[A-Za-z0-9_-]+)/.test(value)) fail('Do not import credentials or secrets with odds.');
}

export function validateQuote(value) {
  object(value, 'Book quote');
  noCredentials(value);
  for (const key of Object.keys(value)) if (!QUOTE_FIELDS.has(key)) fail(`Unsupported quote field: ${key}. Import only odds and provenance.`);
  // Check numeric inputs before JSON cloning: JSON would silently turn NaN/Infinity into null.
  const quote = {...value};
  text(quote.id, 'Quote ID', 250);
  checkGame(quote, 'Quoted game', 'gameId');
  if (!BOOKS.has(quote.book)) fail('Quotes must identify DraftKings or FanDuel explicitly.');
  quote.source = text(quote.source, 'Quote source', 300);
  quote.sourceUrl = sourceUrl(text(quote.sourceUrl, 'Quote source URL', 2000));
  if (/consensus|nflverse/i.test(`${quote.source} ${quote.sourceUrl}`)) fail('Consensus or nflverse prices cannot be relabeled as a specific sportsbook.');
  timestamp(quote.capturedAt, 'Quote capture time');
  if (present(quote.providerUpdatedAt)) timestamp(quote.providerUpdatedAt, 'Provider update time');
  else quote.providerUpdatedAt = null;
  if (!['pregame', 'reported-close'].includes(quote.phase)) fail('Quote phase must be pregame or reported-close.');
  if (quote.phase === 'pregame') {
    if (Date.parse(quote.capturedAt) >= Date.parse(quote.kickoff)) fail('A pregame quote must be captured before kickoff.');
    if (quote.providerUpdatedAt && Date.parse(quote.providerUpdatedAt) > Date.parse(quote.capturedAt)) fail('Provider update time cannot be later than quote capture.');
  }
  paired(quote, 'homeMoneyline', 'awayMoneyline', american);
  paired(quote, 'homeSpread', 'awaySpread', (v, name) => number(v, name, -100, 100));
  if (present(quote.homeSpread) && Math.abs(quote.homeSpread + quote.awaySpread) > 0.000001) fail('The two point spreads must be exact opposites.');
  if (present(quote.total)) number(quote.total, 'Game total', 0, 200);
  paired(quote, 'homeSpreadPrice', 'awaySpreadPrice', american);
  paired(quote, 'overPrice', 'underPrice', american);
  if (present(quote.homeSpreadPrice) && !present(quote.homeSpread)) fail('Spread prices need a spread line.');
  if (present(quote.overPrice) && !present(quote.total)) fail('Total prices need a total line.');
  if (!present(quote.homeMoneyline) && !present(quote.homeSpread) && !present(quote.total)) fail('A quote must include at least one paired market or total line.');
  for (const key of ['homeMoneyline', 'awayMoneyline', 'homeSpread', 'awaySpread', 'total', 'homeSpreadPrice', 'awaySpreadPrice', 'overPrice', 'underPrice']) if (!present(quote[key])) quote[key] = null;
  return clone(quote);
}

export function validateQuoteImport(value) {
  object(value, 'Odds import');
  if (value.schemaVersion !== 1 || !Array.isArray(value.quotes)) fail('Odds imports need schemaVersion 1 and a quotes array.');
  if (value.quotes.length > 20000) fail('Import at most 20,000 quotes at a time.');
  return {schemaVersion: 1, quotes: mergeQuotes([], value.quotes)};
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

/** Never overwrite an existing immutable quote ID with a different payload. */
export function mergeQuotes(existing, incoming) {
  if (!Array.isArray(existing) || !Array.isArray(incoming)) fail('Quote collections must be arrays.');
  const byId = new Map();
  for (const original of [...existing, ...incoming]) {
    const quote = validateQuote(original);
    if (byId.has(quote.id) && canonical(byId.get(quote.id)) !== canonical(quote)) fail(`Quote ID ${quote.id} already exists with different data.`);
    byId.set(quote.id, quote);
  }
  return [...byId.values()].sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt) || a.id.localeCompare(b.id));
}

/** Select stored forecasts, never currentData.predictions. Actuals require all identity fields. */
export function historyRows(archives, currentData, {season, week, model = 'ridge', snapshotId = 'earliest'} = {}) {
  if (!Array.isArray(archives)) fail('Forecast history must be an array of archives.');
  const current = new Map();
  const duplicateIds = new Set();
  for (const game of currentData?.games ?? []) {
    if (current.has(game.id)) duplicateIds.add(game.id);
    current.set(game.id, game);
  }
  let rows = [];
  const seenSnapshots = new Map();
  for (const input of archives) {
    const archive = validateArchive(input);
    const payload = canonical(archive);
    if (seenSnapshots.has(archive.snapshotId)) {
      if (seenSnapshots.get(archive.snapshotId) !== payload) fail('A forecast snapshot ID cannot identify different archived payloads.');
      continue;
    }
    seenSnapshots.set(archive.snapshotId, payload);
    if (!['earliest', 'latest', 'all'].includes(snapshotId) && archive.snapshotId !== snapshotId) continue;
    for (const game of archive.games) {
      if ((present(season) && game.season !== Number(season)) || (present(week) && game.week !== Number(week))) continue;
      if (!own(game.predictions, model)) continue;
      const actualGame = current.get(game.id);
      const matches = actualGame && !duplicateIds.has(game.id) && identity(actualGame) === identity(game);
      const final = matches && Number.isInteger(actualGame.homeScore) && Number.isInteger(actualGame.awayScore) && actualGame.homeScore >= 0 && actualGame.awayScore >= 0;
      const pregame = Date.parse(archive.forecastKnownAt) < Date.parse(game.kickoff);
      rows.push({
        id: `${archive.snapshotId}:${game.id}:${model}`, gameId: game.id,
        snapshotId: archive.snapshotId, season: game.season, week: game.week,
        home: game.home, away: game.away, kickoff: game.kickoff, venue: game.venue ?? null,
        neutralSite: game.neutralSite ?? game.neutral ?? null,
        model, modelVersion: archive.models.find(item => item.id === model)?.version ?? archive.sourceMeta.modelVersion,
        prediction: clone(game.predictions[model]), forecastKnownAt: archive.forecastKnownAt,
        archivedAt: archive.archivedAt, pregame,
        evidence: clone(archive.forecastKnownAtEvidence), sourceMeta: clone(archive.sourceMeta),
        actual: final ? {homeScore: actualGame.homeScore, awayScore: actualGame.awayScore} : null,
        resultStatus: !actualGame ? 'missing' : !matches ? 'identity-mismatch' : final ? 'final' : 'scheduled'
      });
    }
  }
  if (snapshotId === 'earliest' || snapshotId === 'latest') {
    const chosen = new Map();
    for (const row of rows.filter(row => row.pregame)) {
      const key = `${row.gameId}:${row.model}`;
      const old = chosen.get(key);
      const difference = old ? Date.parse(row.forecastKnownAt) - Date.parse(old.forecastKnownAt) : 0;
      if (!old || (snapshotId === 'latest' ? difference > 0 : difference < 0) || (difference === 0 && row.snapshotId.localeCompare(old.snapshotId) < 0)) chosen.set(key, row);
    }
    rows = [...chosen.values()];
  }
  return rows.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff) || a.gameId.localeCompare(b.gameId) || a.id.localeCompare(b.id));
}

/** Default comparison uses only prices observable no later than the frozen forecast. */
export function quoteForRow(row, quotes, {book, timing = 'forecast'} = {}) {
  if (!BOOKS.has(book)) fail('Choose DraftKings or FanDuel for comparison.');
  if (!['forecast', 'kickoff'].includes(timing)) fail('Odds timing must be forecast or kickoff.');
  if (!row.pregame) return null;
  const cutoff = Date.parse(timing === 'forecast' ? row.forecastKnownAt : row.kickoff);
  return quotes.filter(quote => quote.book === book && quote.gameId === row.gameId && quote.home === row.home && quote.away === row.away && Date.parse(quote.kickoff) === Date.parse(row.kickoff) && quote.phase === 'pregame' && Date.parse(quote.capturedAt) < Date.parse(row.kickoff) && Date.parse(quote.capturedAt) <= cutoff && (!quote.providerUpdatedAt || Date.parse(quote.providerUpdatedAt) <= cutoff))
    .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt) || Date.parse(b.providerUpdatedAt ?? b.capturedAt) - Date.parse(a.providerUpdatedAt ?? a.capturedAt) || a.id.localeCompare(b.id))[0] ?? null;
}

function implied(price) { return price > 0 ? 100 / (100 + price) : -price / (100 - price); }
function side(difference) { return difference > 0 ? 'home' : difference < 0 ? 'away' : 'tie'; }
function outcome(difference, positive, negative) { return difference > 0 ? positive : difference < 0 ? negative : 'push'; }
function modelSide(prediction) {
  const best = Math.max(prediction.homeWin, prediction.awayWin, prediction.tie);
  if (prediction.homeWin === best && prediction.awayWin === best) return null;
  return prediction.tie === best ? 'tie' : prediction.homeWin === best ? 'home' : 'away';
}

export function compareRow(row, quotes, book, options = {}) {
  const quote = quoteForRow(row, quotes, {book, ...options});
  const actualWinner = row.actual ? side(row.actual.homeScore - row.actual.awayScore) : null;
  const predictedWinner = modelSide(row.prediction);
  const decisiveMass = row.prediction.homeWin + row.prediction.awayWin;
  const modelHomeProbability = decisiveMass > 0 ? row.prediction.homeWin / decisiveMass : null;
  const modelDecisiveWinner = modelHomeProbability === null || modelHomeProbability === 0.5 ? null : modelHomeProbability > 0.5 ? 'home' : 'away';
  const hasMoneyline = quote && present(quote.homeMoneyline) && present(quote.awayMoneyline);
  const impliedHome = hasMoneyline ? implied(quote.homeMoneyline) : null;
  const impliedAway = hasMoneyline ? implied(quote.awayMoneyline) : null;
  const bookHomeProbability = hasMoneyline ? impliedHome / (impliedHome + impliedAway) : null;
  const bookWinner = hasMoneyline ? bookHomeProbability > 0.5 ? 'home' : bookHomeProbability < 0.5 ? 'away' : null : null;
  const binaryEligible = Boolean(row.pregame && row.actual && actualWinner !== 'tie' && hasMoneyline && modelHomeProbability !== null);
  const observedHome = actualWinner === 'home' ? 1 : 0;
  const actualMargin = row.actual ? row.actual.homeScore - row.actual.awayScore : null;
  const actualTotal = row.actual ? row.actual.homeScore + row.actual.awayScore : null;
  const predictedMargin = row.prediction.homeScore - row.prediction.awayScore;
  const predictedTotal = row.prediction.homeScore + row.prediction.awayScore;
  return {
    quote, actualWinner, predictedWinner, modelHomeProbability, modelDecisiveWinner, bookHomeProbability, bookWinner,
    modelCorrect: row.actual && row.pregame && predictedWinner ? predictedWinner === actualWinner : null,
    modelBinaryCorrect: binaryEligible && modelDecisiveWinner ? modelDecisiveWinner === actualWinner : null,
    bookCorrect: binaryEligible && bookWinner ? bookWinner === actualWinner : null,
    binaryEligible,
    modelBrier: binaryEligible ? (modelHomeProbability - observedHome) ** 2 : null,
    bookBrier: binaryEligible ? (bookHomeProbability - observedHome) ** 2 : null,
    spreadResult: row.actual && present(quote?.homeSpread) ? outcome(actualMargin + quote.homeSpread, 'home', 'away') : null,
    spreadPick: present(quote?.homeSpread) ? outcome(predictedMargin + quote.homeSpread, 'home', 'away') : null,
    totalResult: row.actual && present(quote?.total) ? outcome(actualTotal - quote.total, 'over', 'under') : null,
    totalPick: present(quote?.total) ? outcome(predictedTotal - quote.total, 'over', 'under') : null
  };
}

function accuracy(items, key) {
  const eligible = items.filter(item => item[key] !== null);
  const correct = eligible.filter(item => item[key]).length;
  return {games: eligible.length, correct, accuracy: eligible.length ? correct / eligible.length : null};
}
function marketSummary(items, resultKey, pickKey) {
  const settled = items.filter(item => item[resultKey] !== null);
  const eligible = settled.filter(item => item[resultKey] !== 'push' && item[pickKey] !== 'push');
  const correct = eligible.filter(item => item[resultKey] === item[pickKey]).length;
  return {games: settled.length, pushes: settled.filter(item => item[resultKey] === 'push').length, graded: eligible.length, correct, accuracy: eligible.length ? correct / eligible.length : null};
}

export function summarize(rows, quotes = [], book = 'draftkings', options = {}) {
  const pregame = rows.filter(row => row.pregame);
  const completed = pregame.filter(row => row.actual);
  const comparisons = pregame.map(row => compareRow(row, quotes, book, options));
  const matches = comparisons.filter(item => item.binaryEligible);
  const pairedWinner = matches.filter(item => item.bookWinner !== null && item.predictedWinner !== null && item.modelDecisiveWinner !== null);
  const homeErrors = completed.map(row => Math.abs(row.prediction.homeScore - row.actual.homeScore));
  const awayErrors = completed.map(row => Math.abs(row.prediction.awayScore - row.actual.awayScore));
  const modelResults = comparisons.filter(item => item.modelCorrect !== null);
  const overallWinner = accuracy(modelResults, 'modelCorrect');
  const modelMatched = accuracy(pairedWinner, 'modelBinaryCorrect');
  const bookMatched = accuracy(pairedWinner, 'bookCorrect');
  return {
    games: rows.length, available: rows.length, pregame: pregame.length, completed: completed.length,
    pending: pregame.filter(row => !row.actual).length,
    missing: rows.filter(row => ['missing', 'identity-mismatch'].includes(row.resultStatus)).length,
    excludedPostgame: rows.length - pregame.length,
    scoreMAE: mean([...homeErrors, ...awayErrors]), homeScoreMAE: mean(homeErrors), awayScoreMAE: mean(awayErrors),
    marginMAE: mean(completed.map(row => Math.abs((row.prediction.homeScore - row.prediction.awayScore) - (row.actual.homeScore - row.actual.awayScore)))),
    totalMAE: mean(completed.map(row => Math.abs((row.prediction.homeScore + row.prediction.awayScore) - (row.actual.homeScore + row.actual.awayScore)))),
    winner: overallWinner, modelGames: overallWinner.games, modelCorrect: overallWinner.correct,
    oddsAvailable: comparisons.filter(item => item.quote).length,
    oddsMissing: comparisons.filter(item => !item.quote).length,
    matched: {
      games: matches.length, winnerGames: pairedWinner.length,
      tiesExcluded: comparisons.filter(item => item.quote && item.actualWinner === 'tie').length,
      model: {...modelMatched, brierGames: matches.length, brier: mean(matches.map(item => item.modelBrier))},
      book: {...bookMatched, brierGames: matches.length, brier: mean(matches.map(item => item.bookBrier))},
      spread: marketSummary(comparisons, 'spreadResult', 'spreadPick'),
      total: marketSummary(comparisons, 'totalResult', 'totalPick')
    }
  };
}
