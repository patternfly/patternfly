#!/usr/bin/env node
/**
 * Copy the built Felt token CSS from the sibling design-tokens repo into PatternFly.
 *
 * The snapshot is committed so PatternFly builds without the design-tokens checkout.
 * While tokens are still being worked on, run this with --watch alongside the
 * design-tokens build.
 *
 * Usage:
 *   node scripts/sync-felt-tokens.mjs                 copy dist/css -> src/patternfly/base/tokens
 *   node scripts/sync-felt-tokens.mjs --watch         re-copy whenever dist/css changes
 *   node scripts/sync-felt-tokens.mjs --check         verify the snapshot matches PROVENANCE.json (CI)
 *   node scripts/sync-felt-tokens.mjs --verify-source also fail if the sibling dist is newer/different
 *   node scripts/sync-felt-tokens.mjs --src ../design-tokens
 */

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PF_ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_SOURCE_ROOT = process.env.FELT_TOKENS_REPO
  ? path.resolve(process.env.FELT_TOKENS_REPO)
  : path.resolve(PF_ROOT, '../design-tokens');
const DEST = path.resolve(PF_ROOT, 'src/patternfly/base/tokens');
const GENERATED_MARKER = '@generated felt-tokens';

// Only sync what PatternFly actually ships. Uncomment a mode or density when it is adopted.
const FILES = [
  'dist/css/global.css',
  'dist/css/modes/glass.css',
  'dist/css/modes/high-contrast.css',
  'dist/css/density/compact.css',
  'dist/css/density/spacious.css'
];

const args = process.argv.slice(2);
const check = args.includes('--check');
const watch = args.includes('--watch');
const verifySource = args.includes('--verify-source');
const srcArgIndex = args.indexOf('--src');
const sourceRoot = srcArgIndex === -1 ? DEFAULT_SOURCE_ROOT : path.resolve(args[srcArgIndex + 1]);

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function getSourceMeta() {
  const pkg = readJson(path.join(sourceRoot, 'package.json')) || {};
  let gitSha = null;

  try {
    gitSha = execFileSync('git', ['-C', sourceRoot, 'rev-parse', '--short=12', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    // Not a git checkout; provenance still records the package version and hashes.
  }

  return {
    package: pkg.name || 'felt-design-tokens',
    version: pkg.version || 'unknown',
    gitSha
  };
}

function destinationFor(sourceRelativePath) {
  const relative = path.basename(sourceRelativePath).replace(/\.css$/, '.scss');
  return path.join(DEST, relative);
}

function headerFor(meta, sourceRelativePath) {
  return [
    `// ${GENERATED_MARKER} — do not edit directly.`,
    `// Source: ${meta.package}@${meta.version}${meta.gitSha ? ` (${meta.gitSha})` : ''}`,
    `// Source file: ${sourceRelativePath}`,
    '// Run: node scripts/sync-felt-tokens.mjs',
    ''
  ].join('\n');
}

function collectExpected() {
  return FILES.map((sourceRelativePath) => ({
    sourceRelativePath,
    sourceAbsolutePath: path.join(sourceRoot, sourceRelativePath),
    destination: destinationFor(sourceRelativePath)
  }));
}

function assertSourcesExist(expected) {
  const missing = expected.filter(({ sourceAbsolutePath }) => !fs.existsSync(sourceAbsolutePath));

  if (missing.length) {
    console.error('Missing Felt token output. Build design-tokens first:');
    console.error(`  cd ${path.relative(process.cwd(), sourceRoot)} && npm run build`);
    for (const { sourceAbsolutePath } of missing) {
      console.error(`  - ${sourceAbsolutePath}`);
    }
    process.exit(1);
  }
}

function pruneStale(expected) {
  const expectedPaths = new Set(expected.map(({ destination }) => path.resolve(destination)));
  const walk = (directory) => {
    if (!fs.existsSync(directory)) {
      return;
    }

    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        walk(absolutePath);
        continue;
      }

      if (!entry.name.endsWith('.scss') || expectedPaths.has(path.resolve(absolutePath))) {
        continue;
      }

      const firstLine = fs.readFileSync(absolutePath, 'utf8').split('\n', 1)[0];
      if (firstLine.includes(GENERATED_MARKER)) {
        fs.rmSync(absolutePath);
        console.log(`Removed stale snapshot ${path.relative(PF_ROOT, absolutePath)}`);
      }
    }
  };

  walk(DEST);
}

function pruneEmptyDirectories(directory) {
  if (!fs.existsSync(directory)) {
    return;
  }

  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }

    const absolutePath = path.join(directory, entry.name);
    pruneEmptyDirectories(absolutePath);

    if (fs.readdirSync(absolutePath).length === 0) {
      fs.rmdirSync(absolutePath);
      console.log(`Removed empty snapshot directory ${path.relative(PF_ROOT, absolutePath)}`);
    }
  }
}

function readProvenance() {
  return readJson(path.join(DEST, 'PROVENANCE.json'));
}

function checkSnapshot() {
  const expected = collectExpected();
  const provenance = readProvenance();

  if (!provenance) {
    console.error(`Missing ${path.relative(PF_ROOT, path.join(DEST, 'PROVENANCE.json'))}. Run the sync first.`);
    return false;
  }

  let ok = true;

  for (const { destination } of expected) {
    const relativeDestination = path.relative(DEST, destination).split(path.sep).join('/');
    const recorded = provenance.files?.[relativeDestination];

    if (!recorded) {
      console.error(`No provenance entry for ${relativeDestination}`);
      ok = false;
      continue;
    }

    if (!fs.existsSync(destination)) {
      console.error(`Missing snapshot file ${path.relative(PF_ROOT, destination)}`);
      ok = false;
      continue;
    }

    const actual = sha256(fs.readFileSync(destination));
    if (actual !== recorded.outputSha256) {
      console.error(
        `Snapshot drift in ${path.relative(PF_ROOT, destination)} — run node scripts/sync-felt-tokens.mjs`
      );
      ok = false;
    }
  }

  if (verifySource) {
    for (const { sourceRelativePath, sourceAbsolutePath, destination } of expected) {
      const relativeDestination = path.relative(DEST, destination).split(path.sep).join('/');
      const recorded = provenance.files?.[relativeDestination];

      if (!recorded || !fs.existsSync(sourceAbsolutePath)) {
        continue;
      }

      const sourceHash = sha256(fs.readFileSync(sourceAbsolutePath));
      if (sourceHash !== recorded.sourceSha256) {
        console.error(
          `Sibling ${sourceRelativePath} differs from the snapshot — run node scripts/sync-felt-tokens.mjs`
        );
        ok = false;
      }
    }
  }

  if (ok) {
    console.log(`Felt token snapshot is in sync (${provenance.source.package}@${provenance.source.version}).`);
  }

  return ok;
}

function syncOnce() {
  const expected = collectExpected();
  assertSourcesExist(expected);

  const meta = getSourceMeta();
  const files = {};
  let changed = false;

  for (const { sourceRelativePath, sourceAbsolutePath, destination } of expected) {
    const sourceBuffer = fs.readFileSync(sourceAbsolutePath);
    const relativeDestination = path.relative(DEST, destination).split(path.sep).join('/');
    const contents = `${headerFor(meta, sourceRelativePath)}${sourceBuffer.toString('utf8')}`;
    const outputBuffer = Buffer.from(contents);
    const outputSha256 = sha256(outputBuffer);

    files[relativeDestination] = {
      source: sourceRelativePath,
      sourceSha256: sha256(sourceBuffer),
      outputSha256
    };

    if (!fs.existsSync(destination) || fs.readFileSync(destination).compare(outputBuffer) !== 0) {
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, outputBuffer);
      console.log(`Synced ${path.relative(PF_ROOT, destination)}`);
      changed = true;
    }
  }

  const provenancePath = path.join(DEST, 'PROVENANCE.json');
  const provenance = {
    generatedBy: 'scripts/sync-felt-tokens.mjs',
    source: {
      package: meta.package,
      version: meta.version,
      gitSha: meta.gitSha,
      dist: path.relative(PF_ROOT, path.join(sourceRoot, 'dist/css'))
    },
    files
  };
  const provenanceContents = `${JSON.stringify(provenance, null, 2)}\n`;
  const previous = fs.existsSync(provenancePath) ? fs.readFileSync(provenancePath, 'utf8') : null;

  if (previous !== provenanceContents) {
    fs.mkdirSync(DEST, { recursive: true });
    fs.writeFileSync(provenancePath, provenanceContents);
    changed = true;
  }

  pruneStale(expected);
  pruneEmptyDirectories(DEST);

  if (!changed) {
    console.log('Felt token snapshot is already up to date.');
  }
}

function startWatch() {
  const sourceCss = path.join(sourceRoot, 'dist/css');

  if (!fs.existsSync(sourceCss)) {
    console.error(`Missing ${sourceCss}. Build design-tokens first.`);
    process.exit(1);
  }

  syncOnce();

  let timer;
  fs.watch(sourceCss, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        syncOnce();
      } catch (error) {
        console.error(error.message);
      }
    }, 150);
  });

  console.log(`Watching ${sourceCss}. Press Ctrl+C to stop.`);
}

if (check) {
  process.exit(checkSnapshot() ? 0 : 1);
}

if (watch) {
  startWatch();
} else {
  syncOnce();
}
