import assert from 'node:assert/strict';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { gitIn, runScript } from './test-helpers';

describe('scripts/lint.sh', () => {
  let repo: string;

  const write = (path: string, content: string) =>
    writeFileSync(join(repo, path), content);

  // Returns true when the stub ESLint below still found the last run's cache.
  const lintReusesCache = async () => {
    const result = await runScript(['scripts/lint.sh'], {
      cwd: repo,
      env: { PATH: `${join(repo, 'bin')}:${process.env.PATH}` },
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.includes('cache kept');
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'lint-'));
    for (const dir of ['scripts', 'src', 'bin']) mkdirSync(join(repo, dir));
    for (const script of ['lint.sh', 'lint-files.sh'])
      copyFileSync(resolve(__dirname, script), join(repo, 'scripts', script));
    write(
      'bin/eslint',
      '#!/usr/bin/env bash\nresults=node_modules/.cache/eslint/results\n[ -e "$results" ] && echo "cache kept"\ntouch "$results"\n',
    );
    chmodSync(join(repo, 'bin/eslint'), 0o755);
    write('.gitignore', 'node_modules\nbin\n');
    write('src/a.ts', 'export const a = 1;\n');
    write('src/a.spec.ts', 'export {};\n');
    const git = gitIn(repo);
    git('init', '-q');
    git('add', '-A');
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('keeps the cache when only a spec changed', async () => {
    await lintReusesCache();
    write('src/a.spec.ts', 'export const changed = true;\n');

    assert.equal(await lintReusesCache(), true);
  });

  it('drops the cache when a file others can import changed', async () => {
    await lintReusesCache();
    write('src/a.ts', 'export const a = 2;\n');

    assert.equal(await lintReusesCache(), false);
  });
});
