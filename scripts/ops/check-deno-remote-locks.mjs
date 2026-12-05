import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const dirs = ['.', 'apps/platform', 'apps/cyrnea', 'apps/inseme'];
for (const dir of dirs) {
  const cwd = resolve(root, dir);
  const path = resolve(cwd, 'deno.lock');
  const before = readFileSync(path);
  const lock = JSON.parse(before);
  if (lock.workspace || Object.keys(lock.npm ?? {}).length || Object.keys(lock.specifiers ?? {}).some(k => k.startsWith('npm:'))) {
    throw new Error(`${dir}: remote lock contains an independent npm graph`);
  }
  if (!Object.keys(lock.remote ?? {}).length) throw new Error(`${dir}: remote integrity hashes missing`);
  const result = spawnSync(process.env.DENO_BIN || 'deno', ['install', '--lockfile-only', '--node-modules-dir=manual', '--lock=deno.lock', '--frozen-lockfile'], {
    cwd, env: {...process.env, DENO_NO_PACKAGE_JSON:'1'}, stdio:'inherit'
  });
  if (result.error || result.status !== 0) throw new Error(`${dir}: Deno frozen lock check failed`, {cause:result.error});
  if (!before.equals(readFileSync(path))) throw new Error(`${dir}: frozen lock changed`);
  console.log(`${dir}: remote integrity lock PASS`);
}
