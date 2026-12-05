import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {validEvidenceDate} from '../apps/nfl/src/dates.js';

// ESPN dates sometimes omit seconds; normalize only that documented ISO form.
const validSourceDate=value=>typeof value==='string'&&validEvidenceDate(value.replace(/T(\d{2}):(\d{2})(Z|[+-]\d{2}:\d{2})$/,'T$1:$2:00$3'));

const datasets={};
for(const sport of ['nhl','mlb','cfb']){
  const data=JSON.parse(await readFile(new URL(`../data/scoring-${sport}.json`,import.meta.url),'utf8'));
  assert.equal(data.schemaVersion,1);assert.equal(data.sport,sport);
  assert(validEvidenceDate(data.cutoff)&&validEvidenceDate(data.retrievedAt),'Invalid data timestamps');
  assert(Array.isArray(data.games)&&data.games.length>0,'Completed game history is required');
  assert(data.teams&&typeof data.teams==='object');
  assert(Array.isArray(data.sourceUrls)&&data.sourceUrls.length>0);
  for(const source of data.sourceUrls){const url=new URL(source);assert.equal(url.protocol,'https:');assert(!url.username&&!url.password);}
  const ids=new Set();let previous=-Infinity;
  for(const game of data.games){
    assert(typeof game.id==='string'&&game.id&&!ids.has(game.id),'Duplicate/missing game ID');ids.add(game.id);
    assert(validSourceDate(game.date),'Invalid game date');
    const date=Date.parse(game.date);assert(date<Date.parse(data.cutoff),'Post-cutoff result');
    assert(date>=previous,'Games must be chronological');previous=date;
    assert(data.teams[game.homeId]&&data.teams[game.awayId]&&game.homeId!==game.awayId,'Unknown team');
    assert([game.homeScore,game.awayScore].every(value=>Number.isInteger(value)&&value>=0&&value<=200),'Invalid final score');
    assert.equal(typeof game.neutral,'boolean');
  }
  datasets[sport]=data;
}
const script='window.SPORTS_BUDDY_SCORING='+JSON.stringify(datasets).replaceAll('<','\\u003c')+';\n';
const target=new URL('../data/scoring-data.js',import.meta.url);
if(process.argv.includes('--check'))assert.equal(await readFile(target,'utf8'),script,'Scoring data changed: run npm run prepare:scoring');
else await writeFile(target,script);
console.log(Object.entries(datasets).map(([sport,data])=>`${sport.toUpperCase()}: ${data.games.length} verified completed games`).join(' · '));
