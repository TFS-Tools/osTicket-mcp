import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles, writeZip } from './pack.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

const names = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'build.mjs',
  'pack.mjs',
  'pack-source.mjs'
];

const entries = [];
const docsReadme = join(root, '..', '..', 'docs', 'firefox-assistant.md');
if (!existsSync(docsReadme)) {
  throw new Error('missing docs/firefox-assistant.md (used as AMO source README)');
}
entries.push({ name: 'README.md', data: readFileSync(docsReadme) });
for (const name of names) {
  const full = join(root, name);
  if (!existsSync(full)) {
    throw new Error(`missing ${name}`);
  }
  entries.push({ name, data: readFileSync(full) });
}

for (const file of listFiles(join(root, 'src'), (full) => !full.endsWith('.map'))) {
  entries.push({ name: `src/${file.name}`, data: file.data });
}

entries.sort((a, b) => a.name.localeCompare(b.name));
const dest = join(root, 'artifacts', `osticket-assistant-${version}-source.zip`);
writeZip(dest, entries);

const releaseDir = join(root, 'release');
mkdirSync(releaseDir, { recursive: true });
writeFileSync(join(releaseDir, `osticket-assistant-${version}-source.zip`), readFileSync(dest));
console.log(`copied to release/osticket-assistant-${version}-source.zip`);
