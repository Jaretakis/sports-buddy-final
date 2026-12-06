import {copyFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const source=new URL('../sports-buddy/',import.meta.url);
const defaultDestination=fileURLToPath(new URL('../supabase/functions/bracket-api/nfl-assets/',import.meta.url));
export async function packageNFLAnalysis(destination=defaultDestination){
  await mkdir(destination,{recursive:true});
  const files=['src/market-core.js','src/nfl-recommender.js','src/nfl-settlement.js','src/sports-advisor-core.js',
    'apps/nfl/data/winner-data.json','apps/nfl/data/news-insights.json','data/advisor-models.json'];
  await Promise.all(files.map(path=>copyFile(new URL(path,source),join(destination,path.split('/').at(-1)))));
}
