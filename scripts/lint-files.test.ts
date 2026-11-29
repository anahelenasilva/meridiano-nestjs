import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

const repoRoot = resolve(__dirname, '..');

// A git hook exports GIT_DIR and GIT_INDEX_FILE, which would point the
// throwaway repo's git calls at this checkout.
const envWithoutGit = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

describe('scripts/lint-files.sh', () => {
  let repo: string;

  const git = (...args: string[]) => {
    const result = spawnSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      env: envWithoutGit,
    });
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'lint-files-'));
    mkdirSync(join(repo, 'scripts'));
    copyFileSync(
      join(repoRoot, 'scripts/lint-files.sh'),
      join(repo, 'scripts/lint-files.sh'),
    );
    git('init', '-q', '-b', 'main');
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('lists tracked and new .ts files, minus ignored ones and unstaged deletes', () => {
    writeFileSync(join(repo, '.gitignore'), 'ignored.ts\n');
    writeFileSync(join(repo, 'kept.ts'), '');
    writeFileSync(join(repo, 'deleted.ts'), '');
    git('add', '.gitignore', 'kept.ts', 'deleted.ts');
    unlinkSync(join(repo, 'deleted.ts'));
    writeFileSync(join(repo, 'new.ts'), '');
    writeFileSync(join(repo, 'ignored.ts'), '');

    const result = spawnSync('bash', ['scripts/lint-files.sh'], {
      cwd: repo,
      encoding: 'utf8',
      env: envWithoutGit,
    });

    assert.deepEqual(result.stdout.trim().split('\n').sort(), [
      'kept.ts',
      'new.ts',
    ]);
  });
});
