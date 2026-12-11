import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { envWithoutGit } from './env-without-git';

const repoRoot = resolve(__dirname, '..');
const script = join(repoRoot, 'scripts/write-build-info.mjs');

const run = (cwd: string, out: string, env = envWithoutGit) =>
  spawnSync('node', [script, out], { cwd, encoding: 'utf8', env });

describe('scripts/write-build-info.mjs', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'write-build-info-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('records git rev-parse HEAD of the checkout it runs in', () => {
    const out = join(dir, 'build-info.json');
    const head = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: envWithoutGit,
    }).trim();

    const result = run(repoRoot, out);

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), { commit: head });
  });

  it('records commit null and exits 0 outside a git checkout', () => {
    const out = join(dir, 'build-info.json');

    // GIT_CEILING_DIRECTORIES stops git from finding a repo above the tmp dir:
    // https://git-scm.com/docs/git#Documentation/git.txt-GITCEILINGDIRECTORIES
    const result = run(dir, out, {
      ...envWithoutGit,
      GIT_CEILING_DIRECTORIES: tmpdir(),
    });

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), { commit: null });
    assert.match(result.stderr, /no git commit to record, writing commit null/);
  });
});
