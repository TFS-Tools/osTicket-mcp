import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let j = 0; j < 8; j += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function u16(value) {
  const buf = Buffer.alloc(2);
  buf.writeUInt16LE(value);
  return buf;
}

function u32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value);
  return buf;
}

/** Write a ZIP with POSIX entry names (AMO rejects Windows backslashes). */
export function writeZip(dest, entries) {
  if (String(dest).toLowerCase().endsWith('.xpi')) {
    throw new Error(`refusing to write ${dest}; .xpi files are AMO-signed and must not be generated`);
  }
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    if (entry.name.includes('\\')) {
      throw new Error(`refusing backslash path: ${entry.name}`);
    }
    const name = Buffer.from(entry.name, 'utf8');
    const uncompressed = entry.data;
    const compressed = deflateRawSync(uncompressed);
    const crc = crc32(uncompressed);
    const local = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      u16(20),
      u16(0x0800),
      u16(8),
      u16(0),
      u16(0),
      u32(crc),
      u32(compressed.length),
      u32(uncompressed.length),
      u16(name.length),
      u16(0),
      name,
      compressed
    ]);
    const central = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x01, 0x02]),
      u16(20),
      u16(20),
      u16(0x0800),
      u16(8),
      u16(0),
      u16(0),
      u32(crc),
      u32(compressed.length),
      u32(uncompressed.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x05, 0x06]),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralDir.length),
    u32(offset),
    u16(0)
  ]);
  const zip = Buffer.concat([...locals, centralDir, eocd]);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, zip);
  const digest = createHash('sha256').update(zip).digest('hex');
  console.log(`wrote ${dest} (${zip.length} bytes)`);
  console.log('entries:', entries.map((entry) => entry.name).join(', '));
  console.log(`sha256:${digest}`);
  return digest;
}

export function listFiles(root, filter) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
        continue;
      }
      if (filter && !filter(full, name)) {
        continue;
      }
      const rel = full.slice(root.length).replaceAll('\\', '/').replace(/^\//u, '');
      out.push({ name: rel, data: readFileSync(full) });
    }
  };
  walk(root);
  return out;
}

function copyIfDir(file, destDir) {
  mkdirSync(destDir, { recursive: true });
  writeFileSync(join(destDir, file.name), file.data);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = dirname(fileURLToPath(import.meta.url));
  const dist = join(root, 'dist');
  const manifestPath = join(dist, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error('run npm run build first (missing dist/manifest.json)');
  }
  const version = JSON.parse(readFileSync(manifestPath, 'utf8')).version;
  const entries = listFiles(dist, (_full, name) => !name.endsWith('.map'));
  if (entries.length === 0) {
    throw new Error('dist/ is empty');
  }
  const stem = `osticket-assistant-${version}`;
  const artifacts = join(root, 'artifacts');
  const zipPath = join(artifacts, `${stem}.zip`);
  const digest = writeZip(zipPath, entries);
  const payload = { name: `${stem}.zip`, data: readFileSync(zipPath) };
  const releaseDir = join(root, 'release');
  mkdirSync(releaseDir, { recursive: true });
  copyIfDir(payload, releaseDir);
  console.log(`update_hash sha256:${digest}`);
  console.log('Wrote zip only. Never write or overwrite .xpi — those are AMO-signed.');
}
