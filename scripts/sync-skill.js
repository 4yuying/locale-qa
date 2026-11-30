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

// npm scripts that work inside the installed skill. Tests, docs checks and the
// sync tool need a source checkout of the repository.
const BUNDLE_NPM_SCRIPTS = ['qa', 'serve:demo'];

function bundlePackageJson() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const scripts = {};
  for (const name of BUNDLE_NPM_SCRIPTS) {
    if (!pkg.scripts?.[name]) throw new Error(`Root package.json has no "${name}" script`);
    scripts[name] = pkg.scripts[name];
  }
  return JSON.stringify({ ...pkg, scripts }, null, 2) + '\n';
}

// Script names the docs use for the user's own application (Terminal 1 / CI
// app start), not for Locale QA itself.
const APP_SCRIPT_EXAMPLES = new Set(['dev', 'preview']);

const EXCLUDED_REFERENCE_DIRS = new Set(['images', 'media']);

function listFilesRecursive(dir, baseDir = dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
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

  // Root metadata files required for `npm ci` and license compliance.
  // package.json is generated: the bundle ships no tests or maintenance tools.
  for (const name of ['LICENSE', 'package-lock.json']) {
    files.set(name, fs.readFileSync(path.join(ROOT, name)));
  }
  files.set('package.json', Buffer.from(bundlePackageJson(), 'utf8'));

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

// Confirms every npm script the bundle declares points at bundled files, and
// that bundled docs only recommend npm scripts the bundle declares (unless the
// same line says the command needs a source checkout).
function validateBundle(files) {
  const problems = [];
  const pkg = JSON.parse(files.get('package.json').toString('utf8'));
  const declared = new Set(Object.keys(pkg.scripts ?? {}));
  for (const [name, command] of Object.entries(pkg.scripts ?? {})) {
    for (const [, target] of command.matchAll(/\bnode\s+(?:--\S+\s+)*([^\s&|;]+)/g)) {
      if (!files.has(path.normalize(target))) {
        problems.push(`package.json script "${name}" runs ${target}, which is not in the bundle`);
      }
    }
    for (const [, ref] of command.matchAll(/\bnpm run\s+(?:--?\S+\s+)*([\w:.-]+)/g)) {
      if (!declared.has(ref)) problems.push(`package.json script "${name}" calls undeclared script "${ref}"`);
    }
  }
  for (const [name, target] of Object.entries(typeof pkg.bin === 'string' ? { [pkg.name]: pkg.bin } : pkg.bin ?? {})) {
    if (!files.has(path.normalize(target))) problems.push(`package.json bin "${name}" points at missing ${target}`);
  }

  const docs = [['SKILL.md', fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8')]];
  for (const [rel, buf] of files.entries()) {
    if (rel.endsWith('.md')) docs.push([rel, buf.toString('utf8')]);
  }
  for (const [rel, text] of docs) {
    text.split('\n').forEach((line, index) => {
      if (/source checkout/i.test(line)) return;
      const refs = [...line.matchAll(/\bnpm run\s+(?:--?[\w-]+\s+)*([\w:.-]+)/g)].map((m) => m[1]);
      if (/\bnpm (?:test|t)\b/.test(line)) refs.push('test');
      for (const ref of refs) {
        if (!declared.has(ref) && !APP_SCRIPT_EXAMPLES.has(ref)) {
          problems.push(`${rel}:${index + 1} recommends \`npm run ${ref}\`, which the bundle does not declare`);
        }
      }
    });
  }
  return problems;
}

const expected = buildExpectedFiles();
const bundleProblems = fs.existsSync(path.join(SKILL_DIR, 'SKILL.md')) ? validateBundle(expected) : [];
if (bundleProblems.length > 0) {
  console.error('Skill bundle commands are not runnable from the installed skill:\n' + bundleProblems.join('\n'));
  process.exit(1);
}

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
