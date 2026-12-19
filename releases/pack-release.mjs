/**
 * Build the GitHub product zip into this folder (parent of the git clone).
 * Does not write or overwrite .xpi files.
 *
 * Run from the clone:
 *   npm run pack:release
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeZip } from '../extensions/firefox-addon/pack.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.env.OSTICKET_MCP_DIR || join(here, '..'));
if (!existsSync(join(root, 'package.json'))) {
  throw new Error(`project not found at ${root}`);
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const addonPkg = JSON.parse(readFileSync(join(root, 'extensions/firefox-addon/package.json'), 'utf8'));
const version = String(pkg.version);
const addonVersion = String(addonPkg.version);
const pluginPhp = readFileSync(join(root, 'extensions/api-endpoints/plugin.php'), 'utf8');
const pluginMatch = pluginPhp.match(/'version'\s*=>\s*'([^']+)'/u);
const pluginVersion = pluginMatch ? pluginMatch[1] : 'unknown';
const agentPkg = JSON.parse(readFileSync(join(root, 'agent/package.json'), 'utf8'));
const agentVersion = String(agentPkg.version);

const xpiName = `osticket-assistant-${addonVersion}.xpi`;
const xpiSrc = join(root, 'extensions', 'firefox-addon', 'release', xpiName);
if (!existsSync(xpiSrc)) {
  throw new Error(`missing AMO-signed XPI: ${xpiSrc}`);
}

const archiveRoot = `mcp-osTicket-${version}`;
const skipDirNames = new Set([
  '.git',
  '.github',
  '.cursor',
  'node_modules',
  'dist',
  'artifacts',
  'vendor',
  '.phpunit.cache',
  'data',
  'release'
]);

function posixRel(from, to) {
  return relative(from, to).replaceAll('\\', '/');
}

function walkFiles(dir, filter) {
  const out = [];
  const visit = (current) => {
    for (const name of readdirSync(current).sort()) {
      if (skipDirNames.has(name)) {
        continue;
      }
      const full = join(current, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        visit(full);
        continue;
      }
      const rel = posixRel(dir, full);
      if (filter && !filter(rel, name, full)) {
        continue;
      }
      out.push({ rel, data: readFileSync(full) });
    }
  };
  visit(dir);
  return out;
}

function addTree(entries, sourceDir, destPrefix, filter) {
  if (!existsSync(sourceDir)) {
    throw new Error(`missing directory: ${sourceDir}`);
  }
  for (const file of walkFiles(sourceDir, filter)) {
    entries.push({
      name: `${archiveRoot}/${destPrefix}${file.rel}`,
      data: file.data
    });
  }
}

function addFile(entries, source, destRel) {
  if (!existsSync(source)) {
    throw new Error(`missing file: ${source}`);
  }
  entries.push({
    name: `${archiveRoot}/${destRel}`,
    data: readFileSync(source)
  });
}

function nameIsPhpunit(rel) {
  return rel === 'phpunit.xml.dist' || rel === 'composer.phar';
}

const installText = `osTicket MCP ${version}
======================

This archive is the full install set (MCP server, agent, API Endpoints plugin,
AMO-signed Firefox add-on). It is not an add-on-only zip.

Versions
--------
- Repo / MCP: ${version}
- Agent: ${agentVersion}
- API Endpoints plugin: ${pluginVersion}
- Firefox add-on: ${addonVersion} (AMO-signed)

1. Plugin (osTicket host)
   Copy extensions/api-endpoints/ to {osTicket}/include/plugins/api-endpoints
   Enable it under Admin → Manage → Plugins and grant the API key permissions.
   tests/ and Composer files are not required on the helpdesk.

2. Agent VM (MCP + agent)
   Unpack this folder to /opt/osticket-mcp (contents of ${archiveRoot}/, not a nested extra directory).
   Then:
     sudo bash agent/deploy/install.sh
   Seed /etc/agent-gateway/agent.env, then start the service.
   Guide: docs/debian-agent-vm.md

3. Firefox (staff PCs)
   Install firefox/${xpiName}
   Set the agent HTTPS URL and staff token. Guide: docs/firefox-assistant.md

Do not put live API keys in .env.example copies. Secrets belong in the agent SQLite
database after first-run seed. Do not generate or overwrite .xpi files.
`;

const entries = [];

const rootFiles = [
  'README.md',
  'CHANGELOG.md',
  'LICENSE',
  'AGENTS.md',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'eslint.config.js',
  '.env.example',
  '.gitignore'
];
for (const name of rootFiles) {
  addFile(entries, join(root, name), name);
}

entries.push({
  name: `${archiveRoot}/INSTALL.txt`,
  data: Buffer.from(installText.replaceAll('\r\n', '\n'), 'utf8')
});

addTree(entries, join(root, 'src'), 'src/');
addTree(entries, join(root, 'docs'), 'docs/');
addTree(entries, join(root, 'agent'), 'agent/', (rel, name) => {
  if (rel.startsWith('fixtures/') && name.endsWith('.sqlite')) {
    return false;
  }
  return true;
});

addTree(entries, join(root, 'extensions/api-endpoints'), 'extensions/api-endpoints/', (rel) => {
  if (rel.startsWith('tests/')) {
    return false;
  }
  if (nameIsPhpunit(rel) || rel === 'CONTRIBUTING.md') {
    return false;
  }
  return true;
});

addFile(entries, xpiSrc, `firefox/${xpiName}`);

const dest = join(here, `${archiveRoot}.zip`);
if (dest.toLowerCase().endsWith('.xpi')) {
  throw new Error('refusing to write an .xpi');
}

writeZip(dest, entries);
console.log(`product zip: ${dest}`);
console.log(`files: ${entries.length}`);
console.log(`plugin ${pluginVersion}; agent ${agentVersion}; firefox ${addonVersion}`);
