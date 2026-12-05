import {readFile, readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {Script} from 'node:vm';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import {validateDigest} from '../apps/nfl/src/news.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => readFile(path.join(root, name), 'utf8');
for (const folder of ['src', 'apps/nfl/src']) {
  for (const file of await readdir(path.join(root, folder))) {
    if (file.endsWith('.js')) {
      const relative = `${folder}/${file}`;
      if (folder === 'src') new Script(await read(relative), {filename: relative});
      else execFileSync(process.execPath, ['--check', path.join(root, relative)]);
    }
  }
}
const manifest = JSON.parse(await read('data/import-manifest.json'));
const basketball = await readFile(path.join(root, 'apps/basketball/index.html'));
assert.equal(createHash('sha256').update(basketball).digest('hex'), manifest.originalApps.basketball.sha256,
  'The imported basketball app and models must remain unchanged.');
const data = JSON.parse(await read('apps/nfl/data/app-data.json'));
assert.equal(data.meta.modelVersion, 'results-v4-rolling8-ridge-lambda10-tiecal-neutral');
const latestSeasonGames = data.games.filter(game => game.season === data.meta.latestSeason);
assert(latestSeasonGames.length, 'The latest NFL season must have scheduled games.');
const unplayedWeeks = latestSeasonGames.filter(game => game.homeScore == null || game.awayScore == null).map(game => game.week);
const expectedWeek = unplayedWeeks.length ? Math.min(...unplayedWeeks) : Math.max(...latestSeasonGames.map(game => game.week));
assert.equal(data.meta.defaultWeek, expectedWeek, 'The default NFL week must follow the latest schedule results.');
const {validateArchive,validateQuoteImport}=await import('../apps/nfl/src/history.js');
const history=JSON.parse(await read('apps/nfl/data/forecast-history.json'));
history.archives.forEach(validateArchive);
validateQuoteImport(JSON.parse(await read('apps/nfl/data/odds-history.json')));
validateDigest(JSON.parse(await read('apps/nfl/data/news-insights.json')));
for (const folder of ['src', 'data', 'apps/nfl/src']) {
  for (const file of await readdir(path.join(root, folder))) {
    if (!/\.(js|json)$/.test(file)) continue;
    const text = await read(`${folder}/${file}`);
    assert(!/sbp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{10,}|GOCSPX-[A-Za-z0-9_-]{15,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text),
      `Potential credential found in ${folder}/${file}`);
  }
}
console.log('Syntax, preserved basketball artifact, NFL model, news schema and credential-pattern checks passed.');
