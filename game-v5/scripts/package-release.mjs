import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Keep the previous entry point available for existing callers.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const result = spawnSync('python', ['-B', join(root, 'scripts', 'package_release.py')], {
  cwd: root,
  stdio: 'inherit',
});
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
