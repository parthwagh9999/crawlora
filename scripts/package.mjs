#!/usr/bin/env node
/**
 * Crawlora Release Packager
 *
 * Creates Chrome Web Store and clean source distribution archives:
 *   - dist-packages/crawlora-extension-v<version>.zip (contents of dist/)
 *   - dist-packages/crawlora-source-v<version>.zip (clean repository source)
 *
 * Usage:
 *   node scripts/package.mjs
 *   node scripts/package.mjs --dry-run
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync
} from 'node:fs';
import { dirname, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT_DIR = resolve(__dirname, '..');
const DIST_DIR = resolve(ROOT_DIR, 'dist');
const OUT_DIR = resolve(ROOT_DIR, 'dist-packages');

const REQUIRED_DIST_FILES = [
  'manifest.json',
  'popup.html',
  'sidepanel.html',
  'options.html',
  'service-worker.js',
  'content-script.js',
  'icons/icon16.png',
  'icons/icon48.png',
  'icons/icon128.png'
];

const SOURCE_EXCLUDE_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-packages',
  '.git',
  '.vite',
  'coverage',
  'test-results',
  'playwright-report',
  '.playwright'
]);

const SOURCE_EXCLUDE_FILES = new Set([
  '.DS_Store',
  'Thumbs.db'
]);

// ---------------------------------------------------------------------------
// Minimal RFC 1951 / PKZIP archive writer using Node built-in zlib
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function buildZipBuffer(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.zipPath, 'utf8');
    const rawBuf = readFileSync(entry.absPath);
    const stat = statSync(entry.absPath);
    const { dosTime, dosDate } = toDosDateTime(stat.mtime);

    const crc = crc32(rawBuf);
    const compressed = deflateRawSync(rawBuf, { level: 9 });
    const useStore = compressed.length >= rawBuf.length;
    const method = useStore ? 0 : 8;
    const payload = useStore ? rawBuf : compressed;

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed to extract
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localChunks.push(localHeader, nameBuf, payload);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number start
    centralHeader.writeUInt16LE(0, 36); // internal attributes
    centralHeader.writeUInt32LE(0, 38); // external attributes
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirectory = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirectory, eocd]);
}

// ---------------------------------------------------------------------------
// File collection & validation
// ---------------------------------------------------------------------------

function collectFiles(baseDir, excludeDirs = new Set(), excludeFiles = new Set(), prefix = '') {
  const results = [];

  function walk(currentDir) {
    const dirents = readdirSync(currentDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const dirent of dirents) {
      const absPath = resolve(currentDir, dirent.name);
      if (dirent.isDirectory()) {
        if (excludeDirs.has(dirent.name)) continue;
        walk(absPath);
      } else if (dirent.isFile()) {
        if (excludeFiles.has(dirent.name) || dirent.name.endsWith('.log')) continue;
        const rel = relative(baseDir, absPath).split('\\').join('/');
        const zipPath = prefix ? posix.join(prefix, rel) : rel;
        results.push({ absPath, zipPath });
      }
    }
  }

  walk(baseDir);
  return results;
}

function readVersion() {
  const pkgPath = resolve(ROOT_DIR, 'package.json');
  const manifestPath = resolve(ROOT_DIR, 'manifest.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  if (pkg.version !== manifest.version) {
    throw new Error(
      `Version mismatch: package.json (${pkg.version}) vs manifest.json (${manifest.version})`
    );
  }
  return pkg.version;
}

function validateDistDirectory() {
  if (!existsSync(DIST_DIR)) {
    throw new Error('Missing dist/ directory. Run "npm run build" before packaging.');
  }

  const missing = REQUIRED_DIST_FILES.filter((rel) => !existsSync(resolve(DIST_DIR, rel)));
  if (missing.length > 0) {
    throw new Error(`dist/ is incomplete. Missing files: ${missing.join(', ')}`);
  }

  const distManifest = JSON.parse(readFileSync(resolve(DIST_DIR, 'manifest.json'), 'utf8'));
  if (distManifest.manifest_version !== 3) {
    throw new Error('dist/manifest.json must declare manifest_version: 3.');
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function main() {
  const dryRun = process.argv.includes('--dry-run');
  const version = readVersion();
  validateDistDirectory();

  const distEntries = collectFiles(DIST_DIR);
  const sourceEntries = collectFiles(ROOT_DIR, SOURCE_EXCLUDE_DIRS, SOURCE_EXCLUDE_FILES);

  const extZipName = `crawlora-extension-v${version}.zip`;
  const srcZipName = `crawlora-source-v${version}.zip`;
  const extZipPath = resolve(OUT_DIR, extZipName);
  const srcZipPath = resolve(OUT_DIR, srcZipName);

  if (dryRun) {
    console.log(`[dry-run] Version: ${version}`);
    console.log(`[dry-run] Extension package (${distEntries.length} files): ${extZipPath}`);
    console.log(`[dry-run] Source package (${sourceEntries.length} files): ${srcZipPath}`);
    return;
  }

  if (!existsSync(OUT_DIR)) {
    mkdirSync(OUT_DIR, { recursive: true });
  }

  const extBuffer = buildZipBuffer(distEntries);
  writeFileSync(extZipPath, extBuffer);

  const srcBuffer = buildZipBuffer(sourceEntries);
  writeFileSync(srcZipPath, srcBuffer);

  console.log(`Created ${extZipName} (${distEntries.length} files, ${formatBytes(extBuffer.length)})`);
  console.log(`Created ${srcZipName} (${sourceEntries.length} files, ${formatBytes(srcBuffer.length)})`);
}

main();
