import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, 'dist');

mkdirSync(dist, { recursive: true });
mkdirSync(join(dist, 'icons'), { recursive: true });

await esbuild.build({
  entryPoints: {
    background: join(root, 'src/background/index.ts'),
    sidebar: join(root, 'src/sidebar/index.ts'),
    options: join(root, 'src/options/index.ts')
  },
  bundle: true,
  outdir: dist,
  format: 'iife',
  target: ['firefox121'],
  platform: 'browser',
  sourcemap: true,
  keepNames: false,
  minify: false,
  logLevel: 'info'
});

cpSync(join(root, 'src/manifest.json'), join(dist, 'manifest.json'));
cpSync(join(root, 'src/sidebar/index.html'), join(dist, 'sidebar.html'));
cpSync(join(root, 'src/sidebar/sidebar.css'), join(dist, 'sidebar.css'));
cpSync(join(root, 'src/options/index.html'), join(dist, 'options.html'));
cpSync(join(root, 'src/options/options.css'), join(dist, 'options.css'));
const iconDir = join(root, 'src/icons');
for (const name of readdirSync(iconDir)) {
  if (name.endsWith('.png') || name.endsWith('.svg')) {
    cpSync(join(iconDir, name), join(dist, 'icons', name));
  }
}

console.log('Extension built to dist/ — load dist/manifest.json in about:debugging');
