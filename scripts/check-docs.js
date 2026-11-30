#!/usr/bin/env node
/**
 * Checks tracked Markdown for relative links and anchors that do not resolve,
 * and for local machine paths. External URLs are not fetched.
 *
 * Usage: node scripts/check-docs.js
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// GitHub heading IDs: lowercase, drop punctuation, spaces become hyphens.
function slug(heading) {
  return heading.trim().toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

const anchorCache = new Map();
function anchorsOf(file) {
  if (anchorCache.has(file)) return anchorCache.get(file);
  const anchors = new Set();
  const counts = new Map();
  const text = fs.readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '');
  for (const line of text.split('\n')) {
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      const base = slug(heading[1]);
      const seen = counts.get(base) ?? 0;
      anchors.add(seen ? `${base}-${seen}` : base);
      counts.set(base, seen + 1);
    }
    for (const match of line.matchAll(/(?:id|name)="([^"]+)"/g)) anchors.add(match[1]);
  }
  anchorCache.set(file, anchors);
  return anchors;
}

const files = execFileSync('git', ['ls-files', '*.md'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter((file) => file && !file.startsWith('marketing/'));
const problems = [];

for (const rel of files) {
  const file = path.join(ROOT, rel);
  const text = fs.readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  const links = [
    ...[...text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((match) => match[1]),
    ...[...text.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1])
  ];
  for (const link of links) {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(link)) continue;
    const [target, hash] = link.split('#');
    const resolved = target ? path.resolve(path.dirname(file), decodeURIComponent(target)) : file;
    if (!fs.existsSync(resolved)) {
      problems.push(`${rel}: missing target ${link}`);
    } else if (hash && resolved.endsWith('.md') && !anchorsOf(resolved).has(decodeURIComponent(hash))) {
      problems.push(`${rel}: missing anchor ${link}`);
    }
  }
  for (const match of text.matchAll(/(?:\/Users\/|\/home\/[a-z]|[A-Z]:\\Users\\)[^\s)]*/g)) {
    problems.push(`${rel}: local machine path ${match[0]}`);
  }
}

if (problems.length) {
  console.error(`Documentation link check failed (${problems.length}):\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`Documentation links verified (${files.length} Markdown files).`);
