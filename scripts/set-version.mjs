import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = process.argv[2];

if (!version || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('Uso: npm run version:set -- <x.y.z>');
  process.exit(1);
}

function update(relativePath, transform) {
  const file = resolve(root, relativePath);
  const before = readFileSync(file, 'utf8');
  const after = transform(before, version);
  if (after === before) {
    console.warn(`Nessuna modifica in ${relativePath}`);
    return;
  }
  writeFileSync(file, after);
  console.log(`Aggiornato ${relativePath} -> ${version}`);
}

update('package.json', (text, v) =>
  text.replace(/("version"\s*:\s*)"[^"]+"/, `$1"${v}"`),
);

update('package-lock.json', (text, v) => {
  let remaining = 2;
  return text.replace(/^(\s*"version"\s*:\s*)"[^"]+"/gm, (match, prefix) => {
    if (remaining <= 0) return match;
    remaining -= 1;
    return `${prefix}"${v}"`;
  });
});

update('src-tauri/tauri.conf.json', (text, v) =>
  text.replace(/("version"\s*:\s*)"[^"]+"/, `$1"${v}"`),
);

update('src-tauri/Cargo.toml', (text, v) => {
  const start = text.indexOf('[package]');
  if (start < 0) return text;
  const head = text.slice(0, start);
  const rest = text.slice(start);
  return head + rest.replace(/(^version\s*=\s*)"[^"]+"/m, `$1"${v}"`);
});

update('src-tauri/Cargo.lock', (text, v) => {
  const marker = 'name = "limee"';
  const index = text.indexOf(marker);
  if (index < 0) return text;
  const blockEnd = text.indexOf('[[package]]', index);
  const end = blockEnd < 0 ? text.length : blockEnd;
  const block = text.slice(index, end);
  const updated = block.replace(/(^version\s*=\s*)"[^"]+"/m, `$1"${v}"`);
  return text.slice(0, index) + updated + text.slice(end);
});
