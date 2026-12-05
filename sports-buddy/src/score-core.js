'use strict';

/*
 * Small, deterministic score model for the three generic Sports Buddy leagues.
 * The file is deliberately a classic script: the application loads it before
 * app.js and consumes globalThis.ScoreCore.  It also exports through CommonJS
 * when loaded by a Node based evaluator.
 */
(function installScoreCore(root) {
  const SPORTS = Object.freeze({
    // The NHL half-blend was selected on the older 2024 validation window to
    // reduce score MAE while retaining visible team separation. MLB and CFB
    // retained the full team model there; the evaluator reports that choice.
    nhl: Object.freeze({window: 20, priorWeight: 10, priorMean: 3, priorHomeAdvantage: .18, maxHomeAdvantage: .8, modelBlend: .5, manualScale: .065, poissonMax: 20, minHistory: 5}),
    mlb: Object.freeze({window: 40, priorWeight: 20, priorMean: 4.4, priorHomeAdvantage: .25, maxHomeAdvantage: .8, modelBlend: 1, manualScale: .085, poissonMax: 30, minHistory: 5}),
    cfb: Object.freeze({window: 10, priorWeight: 5, priorMean: 27, priorHomeAdvantage: 2.2, maxHomeAdvantage: 4.5, modelBlend: 1, manualScale: .5, spread: 10, minHistory: 3}),
  });

  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const copy = value => typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
  const parseDate = value => {
    if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : NaN;
    if (typeof value !== 'string' || !value.trim()) return NaN;
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : NaN;
  };
  const isoDate = value => {
    const time = parseDate(value);
    return Number.isFinite(time) ? new Date(time).toISOString() : null;
  };
  const sportConfig = sport => SPORTS[String(sport).toLowerCase()] ?? null;

  function normalizeDataset(input, sportHint) {
    if (!isObject(input)) throw new Error('A scoring dataset must be an object.');
    const sport = String(input.sport ?? sportHint ?? '').toLowerCase();
    if (!sportConfig(sport)) throw new Error(`Unsupported scoring sport: ${sport || 'unknown'}.`);
    if (!isObject(input.teams) || !Array.isArray(input.games)) throw new Error(`Invalid ${sport} scoring dataset.`);
    const cutoff = parseDate(input.cutoff);
    if (!Number.isFinite(cutoff)) throw new Error(`${sport} scoring dataset has an invalid cutoff.`);
    const teams = new Map(Object.entries(input.teams).map(([key, team]) => {
      const id = String(team?.id ?? key);
      return [id, {id, name: String(team?.name ?? id), code: String(team?.code ?? '')}];
    }));
    const games = input.games.map((game, index) => ({
      id: String(game?.id ?? `${sport}-game-${index}`),
      date: game?.date ?? null,
      season: game?.season ?? null,
      homeId: game?.homeId == null ? null : String(game.homeId),
      awayId: game?.awayId == null ? null : String(game.awayId),
      homeScore: game?.homeScore,
      awayScore: game?.awayScore,
      neutral: Boolean(game?.neutral),
      time: parseDate(game?.date),
    })).filter(game => game.homeId && game.awayId && Number.isFinite(game.time) &&
      finite(game.homeScore) && finite(game.awayScore) && game.homeScore >= 0 && game.awayScore >= 0);
    games.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
    return {sport, cutoff, cutoffLabel: isoDate(input.cutoff), retrievedAt: input.retrievedAt ?? null, sourceUrls: copy(input.sourceUrls ?? []), teams, games};
  }

  function getManual(adjustments, teamId, side) {
    if (!isObject(adjustments)) return {found: false, value: 50};
    const maps = [adjustments.strengths, adjustments.teamStrengths, adjustments.ratings, adjustments];
    for (const map of maps) {
      if (isObject(map) && Object.prototype.hasOwnProperty.call(map, teamId) && finite(Number(map[teamId]))) {
        return {found: true, value: clamp(Number(map[teamId]), 0, 100)};
      }
    }
    const key = side === 'home' ? 'homeStrength' : 'awayStrength';
    if (Object.prototype.hasOwnProperty.call(adjustments, key) && finite(Number(adjustments[key]))) {
      return {found: true, value: clamp(Number(adjustments[key]), 0, 100)};
    }
    return {found: false, value: 50};
  }

  function poissonPmf(mean, max) {
    const values = [];
    let probability = Math.exp(-mean);
    values.push(probability);
    for (let score = 1; score <= max; score += 1) {
      probability *= mean / score;
      values.push(probability);
    }
    const total = values.reduce((sum, value) => sum + value, 0) || 1;
    return values.map(value => value / total);
  }

  function poissonOutcome(homeMean, awayMean, max) {
    const home = poissonPmf(Math.max(.01, homeMean), max);
    const away = poissonPmf(Math.max(.01, awayMean), max);
    let homeGreater = 0, awayGreater = 0, tie = 0;
    for (let h = 0; h <= max; h += 1) for (let a = 0; a <= max; a += 1) {
      const probability = home[h] * away[a];
      if (h > a) homeGreater += probability;
      else if (a > h) awayGreater += probability;
      else tie += probability;
    }
    // The UI exposes two terminal outcomes. Split a regulation tie evenly.
    return {homeWin: clamp(homeGreater + tie / 2, 0, 1), awayWin: clamp(awayGreater + tie / 2, 0, 1), tieProbability: clamp(tie, 0, 1)};
  }

  function createEngine(rawDatasets) {
    const source = isObject(rawDatasets) && isObject(rawDatasets.datasets) ? rawDatasets.datasets : rawDatasets;
    const datasets = new Map();
    if (Array.isArray(source)) for (const item of source) {
      const dataset = normalizeDataset(item);
      datasets.set(dataset.sport, dataset);
    }
    else if (isObject(source)) for (const [sport, item] of Object.entries(source)) {
      const dataset = normalizeDataset(item, sport);
      datasets.set(dataset.sport, dataset);
    }
    const statCache = new Map();
    const metaCache = new Map();

    function datasetFor(sport) {
      const key = String(sport).toLowerCase();
      const dataset = datasets.get(key);
      if (!dataset) throw new Error(`No scoring dataset is loaded for ${key}.`);
      return dataset;
    }

    function eligibleGames(dataset, date) {
      const target = parseDate(date);
      const limit = Number.isFinite(target) ? Math.min(target, dataset.cutoff) : dataset.cutoff;
      return dataset.games.filter(game => game.time < limit);
    }

    function leagueMeta(sport, date) {
      const dataset = datasetFor(sport), cfg = sportConfig(dataset.sport);
      const key = `${dataset.sport}|${String(date ?? 'cutoff')}`;
      if (metaCache.has(key)) return copy(metaCache.get(key));
      const games = eligibleGames(dataset, date);
      const count = games.length;
      const rawMean = count ? games.reduce((sum, game) => sum + game.homeScore + game.awayScore, 0) / (2 * count) : cfg.priorMean;
      const mean = (count * rawMean + cfg.priorWeight * cfg.priorMean) / (count + cfg.priorWeight);
      const homeGames = games.filter(game => !game.neutral);
      const rawAdvantage = homeGames.length ? homeGames.reduce((sum, game) => sum + game.homeScore - game.awayScore, 0) / homeGames.length : cfg.priorHomeAdvantage;
      const homeAdvantage = clamp((homeGames.length * rawAdvantage + cfg.priorWeight * cfg.priorHomeAdvantage) / (homeGames.length + cfg.priorWeight), 0, cfg.maxHomeAdvantage);
      const latest = games.reduce((value, game) => Math.max(value, game.time), 0);
      const result = {
        sport: dataset.sport, date: isoDate(date), games: count, leagueMean: mean,
        homeAdvantage, dataThrough: latest ? new Date(latest).toISOString() : null,
        cutoff: dataset.cutoffLabel, coverage: count ? 'history' : 'partial',
      };
      metaCache.set(key, result);
      return copy(result);
    }

    function teamStats(sport, date, teamId) {
      const dataset = datasetFor(sport), cfg = sportConfig(dataset.sport), id = String(teamId);
      const key = `${dataset.sport}|${String(date ?? 'cutoff')}|${id}`;
      if (statCache.has(key)) return copy(statCache.get(key));
      const meta = leagueMeta(dataset.sport, date), all = eligibleGames(dataset, date);
      const history = all.filter(game => game.homeId === id || game.awayId === id).slice(-cfg.window);
      const team = dataset.teams.get(id) ?? {id, name: id, code: ''};
      const rawFor = history.reduce((sum, game) => sum + (game.homeId === id ? game.homeScore : game.awayScore), 0);
      const rawAgainst = history.reduce((sum, game) => sum + (game.homeId === id ? game.awayScore : game.homeScore), 0);
      const n = history.length;
      const offense = (rawFor + cfg.priorWeight * meta.leagueMean) / (n + cfg.priorWeight);
      const defense = (rawAgainst + cfg.priorWeight * meta.leagueMean) / (n + cfg.priorWeight);
      const result = {
        id, name: team.name, code: team.code, games: n,
        offense, defense, scoringFor: offense, scoringAgainst: defense,
        pointsForPerGame: offense, pointsAgainstPerGame: defense,
        rawOffense: n ? rawFor / n : null, rawDefense: n ? rawAgainst / n : null,
        priorOnly: n === 0, knownTeam: dataset.teams.has(id),
        coverage: n >= cfg.minHistory ? 'history' : 'partial', dataThrough: n ? new Date(Math.max(...history.map(game => game.time))).toISOString() : null,
      };
      statCache.set(key, result);
      return copy(result);
    }

    function predict(sport, game, adjustments = {}) {
      if (!isObject(game) || !game.home?.id || !game.away?.id) throw new Error('A matchup needs home and away team IDs.');
      const dataset = datasetFor(sport), cfg = sportConfig(dataset.sport), date = game.date ?? dataset.cutoffLabel;
      const meta = leagueMeta(dataset.sport, date);
      const homeStats = teamStats(dataset.sport, date, game.home.id), awayStats = teamStats(dataset.sport, date, game.away.id);
      const homeManual = getManual(adjustments, String(game.home.id), 'home'), awayManual = getManual(adjustments, String(game.away.id), 'away');
      const manual = (homeManual.found && homeManual.value !== 50) || (awayManual.found && awayManual.value !== 50);
      const manualMargin = (homeManual.value - awayManual.value) * cfg.manualScale;
      // Defense is points allowed: a team that allows more points should make
      // its opponent's forecast higher.  Keep the home edge balanced around
      // the league mean so it changes the split without inflating total score.
      const homeRaw = meta.leagueMean + .55 * (homeStats.offense - meta.leagueMean) + .45 * (awayStats.defense - meta.leagueMean);
      const awayRaw = meta.leagueMean + .55 * (awayStats.offense - meta.leagueMean) + .45 * (homeStats.defense - meta.leagueMean);
      const homeEdge = game.neutral ? 0 : meta.homeAdvantage / 2;
      const blend = cfg.modelBlend;
      const homeScore = Math.max(.01, meta.leagueMean + blend * (homeRaw - meta.leagueMean) + homeEdge + manualMargin / 2);
      const awayScore = Math.max(.01, meta.leagueMean + blend * (awayRaw - meta.leagueMean) - homeEdge - manualMargin / 2);
      const probability = dataset.sport === 'cfb' ? (() => {
        const homeWin = 1 / (1 + Math.exp(-(homeScore - awayScore) / cfg.spread));
        return {homeWin, awayWin: 1 - homeWin, tieProbability: 0};
      })() : poissonOutcome(homeScore, awayScore, cfg.poissonMax);
      const coverage = manual ? 'manual' : (homeStats.coverage === 'history' && awayStats.coverage === 'history' ? 'history' : 'partial');
      return {
        homeScore, awayScore, ...probability,
        version: 'empirical-bayes-v1', homeStats, awayStats,
        dataThrough: [homeStats.dataThrough, awayStats.dataThrough, meta.dataThrough].filter(Boolean).sort().at(-1) ?? null,
        adjustmentsApplied: manual, coverage, leagueMean: meta.leagueMean, homeAdvantage: game.neutral ? 0 : meta.homeAdvantage,
        homeStrength: homeManual.value, awayStrength: awayManual.value,
      };
    }

    return {predict, teamStats, leagueMeta, sports: [...datasets.keys()]};
  }

  const api = {createEngine, sports: Object.keys(SPORTS)};
  root.ScoreCore = api;
  if (typeof module === 'object' && module?.exports) module.exports = api;
})(typeof globalThis === 'object' ? globalThis : this);
