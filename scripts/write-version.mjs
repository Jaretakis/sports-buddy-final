import {execFileSync} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {packageNFLAnalysis} from './package-nfl-analysis.mjs';
const commit=process.env.GITHUB_SHA??execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(!/^[a-f0-9]{40}$/.test(commit))throw Error('A full git commit SHA is required.');
await packageNFLAnalysis();
await writeFile('supabase/functions/bracket-api/version.js',`export const commit = ${JSON.stringify(commit)};\n`);
