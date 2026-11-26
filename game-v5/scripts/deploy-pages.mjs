#!/usr/bin/env node
/**
 * Publish `game-v5/web` to the `gh-pages` branch, which GitHub Pages serves.
 *
 * Why a script instead of the Pages GitHub Action: the artifact-based
 * `actions/deploy-pages` step failed twice on this repo with
 * "Fetching artifact metadata failed" (a GitHub-side flake), while the
 * branch-based (legacy) Pages build published the same bytes correctly.
 * A branch push has no artifact step to flake, so this is the reliable path.
 *
 * Usage:
 *   node scripts/deploy-pages.mjs            # build web/ then publish
 *   node scripts/deploy-pages.mjs --no-build # publish what is already in web/
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { existsSync } from 'node:fs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = join(root, 'web');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', cwd: options.cwd || root, shell: false });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${result.status}`);
  return result;
}

function git(args) {
  return spawnSync('git', args, { encoding: 'utf8', cwd: root, shell: false });
}

if (process.argv.includes('--no-build')) {
  if (!existsSync(web)) throw new Error('web/ is missing; run without --no-build first');
  console.log('skip build, publishing existing web/');
} else {
  run('node', [join(root, 'scripts', 'build-web.mjs')]);
}

if (git(['rev-parse', '--is-inside-work-tree']).status !== 0) {
  throw new Error('not a git repository; run this from the repo root');
}

// Commit web/ changes on the current branch first: Pages reads from the split branch.
const status = git(['status', '--porcelain', '--', 'web']);
if (status.stdout.trim()) {
  run('git', ['add', '--', 'web']);
  run('git', ['commit', '-m', 'chore: rebuild web/ for GitHub Pages']);
}

const split = git(['subtree', 'split', '--prefix', 'game-v5/web', '-b', 'gh-pages-deploy']);
if (split.status !== 0) throw new Error(split.stderr || 'subtree split failed');
const sha = split.stdout.trim().split('\n').pop();
console.log(`gh-pages commit ${sha.slice(0, 12)}`);

run('git', ['push', '--force', 'origin', `${sha}:refs/heads/gh-pages`]);
run('git', ['branch', '-D', 'gh-pages-deploy']);
console.log('published → https://xinxinxiangrong666666.github.io/zhangshang-youxi/');
