import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

const script = resolve(__dirname, 'check-commit-message.sh');

describe('scripts/check-commit-message.sh', () => {
  let dir: string;

  const check = (message: string) => {
    const file = join(dir, 'COMMIT_EDITMSG');
    writeFileSync(file, message);
    return spawnSync('bash', [script, file], { encoding: 'utf8' });
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'check-commit-message-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  for (const subject of [
    'feat(feeds): add Dark Reading to the technology feed',
    'fix: skip a feed item that has no link',
    'refactor(rate-limit)!: move the rate limiter to libs/rate-limit',
    'chore(agent-workflows/review): wrap a prompt line',
  ]) {
    it(`accepts "${subject}"`, () => {
      assert.equal(check(`${subject}\n\nBody.\n`).status, 0);
    });
  }

  for (const subject of [
    'Merge branch main into feat/x',
    'Revert "feat(feeds): add Dark Reading"',
    'fixup! feat(feeds): add Dark Reading',
    'squash! feat(feeds): add Dark Reading',
    'amend! feat(feeds): add Dark Reading',
  ]) {
    it(`accepts git's own "${subject.split(' ')[0]}" message`, () => {
      assert.equal(check(`${subject}\n`).status, 0);
    });
  }

  for (const subject of [
    'Add Dark Reading to the technology feed',
    'Feat(feeds): add Dark Reading',
    'feature(feeds): add Dark Reading',
    'feat(Feeds): add Dark Reading',
    'feat(feeds):  add Dark Reading',
    'feat(feeds) add Dark Reading',
  ]) {
    it(`rejects "${subject}" and shows the expected form`, () => {
      const result = check(`${subject}\n`);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Not a conventional commit/);
      assert.match(result.stderr, /fix\(feeds\): skip a feed item/);
    });
  }

  // A PR title becomes the squash commit on main as-is, so git's own
  // messages are no excuse there.
  // https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/configuring-commit-squashing-for-pull-requests
  it("rejects git's own messages with --pr-title", () => {
    const file = join(dir, 'pr-title.txt');
    writeFileSync(file, 'fixup! feat(feeds): add Dark Reading\n');
    const result = spawnSync('bash', [script, '--pr-title', file], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Not a conventional commit/);
  });

  // Git runs commit-msg before it strips comments, so a commit.template
  // can put them above the subject.
  // https://github.com/git/git/blob/v2.47.0/builtin/commit.c#L1099-L1101
  // https://github.com/git/git/blob/v2.47.0/builtin/commit.c#L1821
  it('checks the first line that is not blank or a # comment', () => {
    assert.equal(check('# template\n\nfix(feeds): x\n').status, 0);
    assert.equal(check('# template\n\nnot conventional\n').status, 1);
  });

  it('rejects a message with no subject', () => {
    assert.equal(check('\n# only a comment\n').status, 1);
  });

  it('exits 2 with usage when the file is missing', () => {
    const result = spawnSync('bash', [script, join(dir, 'missing')], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Usage:/);
  });
});
