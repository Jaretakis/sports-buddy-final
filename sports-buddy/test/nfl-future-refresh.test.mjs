import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile, copyFile, mkdir, mkdtemp, rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));

// Runs the real project check, including real archive/quote/news validators.
// A fixed-week assertion would wrongly reject this otherwise valid later snapshot.
async function fixture(t, {defaultWeek = 8, allFinal = false} = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'sports-buddy-future-refresh-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  for (const folder of ['scripts', 'src', 'data', 'apps/basketball', 'apps/nfl/src', 'apps/nfl/data']) {
    await mkdir(path.join(root, folder), {recursive: true});
  }
  await writeFile(path.join(root, 'package.json'), '{"type":"module"}\n');
  for (const name of ['scripts/check.mjs', 'apps/nfl/src/history.js', 'apps/nfl/src/news.js', 'apps/nfl/src/dates.js', 'apps/nfl/data/forecast-history.json', 'apps/nfl/data/odds-history.json', 'apps/nfl/data/news-insights.json', 'apps/basketball/index.html']) {
    await copyFile(path.join(project, name), path.join(root, name));
  }
  const basketball = await readFile(path.join(root, 'apps/basketball/index.html'));
  await writeFile(path.join(root, 'data/import-manifest.json'), JSON.stringify({originalApps: {basketball: {sha256: createHash('sha256').update(basketball).digest('hex')}}}));
  const data = JSON.parse(await readFile(path.join(project, 'apps/nfl/data/app-data.json'), 'utf8'));
  data.meta.latestSeason = 2026;
  data.meta.defaultWeek = defaultWeek;
  data.games = [
    {id: '2026_07_NE_CHI', season: 2026, week: 7, home: 'CHI', away: 'NE', kickoff: '2026-10-23T00:15:00Z', homeScore: 30, awayScore: 24},
    {id: '2026_08_BUF_NYJ', season: 2026, week: 8, home: 'NYJ', away: 'BUF', kickoff: '2026-11-01T18:00:00Z', homeScore: allFinal ? 20 : null, awayScore: allFinal ? 24 : null}
  ];
  await writeFile(path.join(root, 'apps/nfl/data/app-data.json'), JSON.stringify(data));
  return root;
}

function runCheck(root) {
  return spawnSync(process.execPath, [path.join(root, 'scripts/check.mjs')], {cwd: root, encoding: 'utf8'});
}

test('project checks accept a valid Week 8 refresh after Week 7 finishes', async t => {
  const result = runCheck(await fixture(t));
  assert.equal(result.status, 0, `A valid later-week refresh was rejected:\n${result.stderr || result.stdout}`);
  assert.match(result.stdout, /checks passed/);
});

test('project checks reject stale default-week metadata when the next week is unplayed', async t => {
  const result = runCheck(await fixture(t, {defaultWeek: 7}));
  assert.notEqual(result.status, 0, 'A finished week must not remain the default when Week 8 is unplayed.');
});

test('project checks accept the latest schedule week when every game is final', async t => {
  const result = runCheck(await fixture(t, {defaultWeek: 8, allFinal: true}));
  assert.equal(result.status, 0, `A completed-season snapshot was rejected:\n${result.stderr || result.stdout}`);
});
