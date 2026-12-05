import {packageLab} from '../../ps4/package-lab.mjs';
import {cp, mkdir, rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'dist');
await rm(output, {recursive: true, force: true});
await mkdir(output);
for (const entry of ['index.html', 'src', 'data', 'apps']) {
  await cp(path.join(root, entry), path.join(output, entry), {
    recursive: true,
    filter: source => !source.split(path.sep).includes('test'),
  });
}
await packageLab(path.join(output,'apps/tournament-lab'));
console.log('Built dist/ with the checked-in news snapshot. No deployment performed.');
