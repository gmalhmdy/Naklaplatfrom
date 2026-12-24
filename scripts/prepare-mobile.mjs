import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, 'www');
const required = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'mobile-geolocation.js',
  'assets/nakla-icon.svg'
];

for (const relativePath of required) {
  const source = resolve(root, relativePath);
  try {
    const stat = (await import('node:fs')).statSync(source);
    if (!stat.isFile()) throw new Error('not a file');
  } catch {
    throw new Error(`Required mobile web asset is missing: ${relativePath}`);
  }
}

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });

for (const relativePath of required) {
  const source = resolve(root, relativePath);
  const destination = resolve(output, relativePath);
  mkdirSync(dirname(destination), { recursive: true });
  cpSync(source, destination);
}

console.log(`Prepared ${required.length} NAKLA web assets in www/.`);

await build({
  entryPoints: [resolve(root, 'mobile/geolocation-entry.js')],
  outfile: resolve(output, 'mobile-geolocation.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020'
});

console.log('Bundled Capacitor Geolocation bridge for Android.');
