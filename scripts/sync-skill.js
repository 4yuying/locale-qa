#!/usr/bin/env node
/**
 * Syncs runtime files, text references, demo fixtures, and package manifests
 * into skills/locale-layout-qa/ so `npx skills add 4yuying/locale-qa` installs
 * a self-contained, spec-compliant skill without large media, site/, or tests.
 *
 * Usage:
 *   node scripts/sync-skill.js          # sync files
 *   node scripts/sync-skill.js --check  # verify in-sync (exits 1 on drift)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SKILL_DIR = path.join(ROOT, 'skills', 'locale-layout-qa');
const CHECK_MODE = process.argv.includes('--check');

const RUNTIME_SCRIPT_ENTRIES = [
  'casebook',
  'doctors',
  'evidence.js',
  'ime.js',
  'locale.js',
  'output.js',
  'probes',
  'run-qa.js',
  'scenarios',
  'serve-demo.js',
];

const EXCLUDED_REFERENCE_DIRS = new Set(['images', 'media']);

function listFilesRecursive(dir, baseDir = dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, baseDir));
    } else if (entry.isFile()) {
      results.push(path.relative(baseDir, full));
    }
  }
  return results.sort();
}

function buildExpectedFiles() {
  const files = new Map();

  // Root metadata files required for `npm ci` and license compliance
  for (const name of ['LICENSE', 'package.json', 'package-lock.json']) {
    files.set(name, fs.readFileSync(path.join(ROOT, name)));
  }

  // Runtime scripts (excludes test-*.js, generate-launch-assets.js, sync-skill.js)
  for (const entry of RUNTIME_SCRIPT_ENTRIES) {
    const src = path.join(ROOT, 'scripts', entry);
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
      for (const rel of listFilesRecursive(src)) {
        files.set(path.join('scripts', entry, rel), fs.readFileSync(path.join(src, rel)));
      }
    } else {
      files.set(path.join('scripts', entry), fs.readFileSync(src));
    }
  }

  // Lightweight demo fixtures (88 KB) so SKILL.md quick-start commands work out of the box
  const demoDir = path.join(ROOT, 'demo');
  for (const rel of listFilesRecursive(demoDir)) {
    files.set(path.join('demo', rel), fs.readFileSync(path.join(demoDir, rel)));
  }

  // Text references & examples (excludes large references/images/ and references/media/)
  const refsDir = path.join(ROOT, 'references');
  for (const entry of fs.readdirSync(refsDir, { withFileTypes: true })) {
    if (entry.isDirectory() && EXCLUDED_REFERENCE_DIRS.has(entry.name)) {
      continue;
    }
    const src = path.join(refsDir, entry.name);
    if (entry.isDirectory()) {
      for (const rel of listFilesRecursive(src)) {
        files.set(path.join('references', entry.name, rel), fs.readFileSync(path.join(src, rel)));
      }
    } else if (entry.isFile()) {
      files.set(path.join('references', entry.name), fs.readFileSync(src));
    }
  }

  rewriteBundleLinks(files);
  return files;
}

const REPO_BLOB_URL = 'https://github.com/4yuying/locale-qa/blob/main/';

// Maps a repository path to its location inside the skill bundle, if bundled.
function bundlePathFor(repoPath, files) {
  if (repoPath === 'skills/locale-layout-qa/SKILL.md') return 'SKILL.md';
  return files.has(repoPath) ? repoPath : null;
}

// Reference Markdown is copied without images/, media/ or the root README.
// Point links at bundled copies where they exist and at the repository
// otherwise, so the installed skill has no dangling relative links.
function rewriteBundleLinks(files) {
  for (const [rel, buf] of files.entries()) {
    if (!rel.startsWith('references' + path.sep) || !rel.endsWith('.md')) continue;
    const fromDir = path.posix.dirname(rel.split(path.sep).join('/'));
    const text = buf.toString('utf8').replace(
      /(\]\(|(?:src|href)=")(\.{1,2}\/[^)"\s#]+)(#[^)"\s]*)?/g,
      (match, prefix, target, hash = '') => {
        const repoPath = path.posix.normalize(path.posix.join(fromDir, target));
        if (repoPath.startsWith('..')) return match;
        const bundled = bundlePathFor(repoPath, files);
        if (bundled) {
          const relative = path.posix.relative(fromDir, bundled);
          return `${prefix}${relative.startsWith('.') ? relative : `./${relative}`}${hash}`;
        }
        return `${prefix}${REPO_BLOB_URL}${repoPath}${hash}`;
      }
    );
    files.set(rel, Buffer.from(text, 'utf8'));
  }
}

const expected = buildExpectedFiles();

if (CHECK_MODE) {
  const diffs = [];
  if (!fs.existsSync(path.join(SKILL_DIR, 'SKILL.md'))) {
    diffs.push('Missing skills/locale-layout-qa/SKILL.md');
  }
  const actualRelPaths = listFilesRecursive(SKILL_DIR).filter(
    (rel) => rel !== 'SKILL.md' && !rel.startsWith('node_modules' + path.sep),
  );
  const actualSet = new Set(actualRelPaths);

  for (const [rel, buf] of expected.entries()) {
    const dest = path.join(SKILL_DIR, rel);
    if (!fs.existsSync(dest)) {
      diffs.push(`Missing in skill bundle: ${rel}`);
    } else if (!fs.readFileSync(dest).equals(buf)) {
      diffs.push(`Out of sync: ${rel}`);
    }
    actualSet.delete(rel);
  }
  for (const extra of actualSet) {
    diffs.push(`Unexpected file in skill bundle: ${extra}`);
  }

  if (diffs.length > 0) {
    console.error('Skill bundle drift detected. Run `npm run sync:skill` to update:\n' + diffs.join('\n'));
    process.exit(1);
  }
  console.log(`Skill bundle verified (${expected.size} synced files + SKILL.md).`);
  process.exit(0);
}

// Sync mode: preserve SKILL.md, replace all other managed files
fs.mkdirSync(SKILL_DIR, { recursive: true });
const existing = listFilesRecursive(SKILL_DIR).filter(
  (rel) => rel !== 'SKILL.md' && !rel.startsWith('node_modules' + path.sep),
);
for (const rel of existing) {
  if (!expected.has(rel)) {
    fs.rmSync(path.join(SKILL_DIR, rel), { force: true });
  }
}

for (const [rel, buf] of expected.entries()) {
  const dest = path.join(SKILL_DIR, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  if (rel === 'scripts/run-qa.js' || rel === 'scripts/serve-demo.js') {
    fs.chmodSync(dest, 0o755);
  }
}

console.log(`Synced ${expected.size} files into skills/locale-layout-qa/.`);
