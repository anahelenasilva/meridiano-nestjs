import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { runStep } from './test-helpers';

describe('.github/workflows/agent-retro.yml', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'agent-retro-workflow-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  // Logs each gh call, prints `stdout`, and answers `issue create` with the
  // issue's URL, as gh does (https://cli.github.com/manual/gh_issue_create).
  const stubGh = (stdout: string) => {
    const log = join(dir, 'gh.log');
    writeFileSync(log, '');
    mkdirSync(join(dir, 'bin'));
    writeFileSync(
      join(dir, 'bin', 'gh'),
      `#!/usr/bin/env bash
printf '%s\\n' "$*" >> '${log}'
case "$1 $2" in
  "issue create") echo "https://github.com/o/r/issues/$(wc -l < '${log}' | tr -d ' ')" ;;
  *) printf '%s' '${stdout}' ;;
esac
`,
    );
    chmodSync(join(dir, 'bin', 'gh'), 0o755);
    return () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  };

  const step = (name: string, env: Record<string, string>) =>
    runStep(
      dir,
      name,
      { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, ...env },
      'agent-retro.yml',
    );

  it('the list step searches the seven UTC days before `until`', () => {
    const calls = stubGh('511 512');

    const result = step('List the merged PRs', { UNTIL: '2026-12-14' });

    assert.equal(result.status, 0);
    assert.match(calls()[0], / merged:2026-12-07\.\.2026-12-13 /);
    assert.match(result.output, /^window=2026-12-07\.\.2026-12-13$/m);
    assert.match(result.output, /^numbers=511 512$/m);
  });

  const fileStep = (candidates: { title: string; body: string }[]) =>
    step('File the candidates', {
      REPORT: JSON.stringify({ candidates }),
      WINDOW: '2026-12-07..2026-12-13',
      RUN_URL: 'https://run.example',
    });

  it('the file step opens one retro issue per candidate, for a person', () => {
    const calls = stubGh('');

    const result = fileStep([
      {
        title: 'A lint rule rejects jest.restoreAllMocks()',
        body: 'From #511 and #512.',
      },
      { title: 'Second', body: 'Body.' },
    ]);

    assert.equal(result.status, 0);
    const creates = calls().filter((c) => c.startsWith('issue create'));
    assert.equal(creates.length, 2);
    assert.match(
      creates[0],
      /^issue create --title A lint rule rejects jest\.restoreAllMocks\(\) --body-file \S+ --label retro --label needs-a-human$/,
    );
    assert.match(result.output, /^filed= #3 #4$/m);
  });

  it('the file step opens nothing for an empty report', () => {
    const calls = stubGh('');

    const result = fileStep([]);

    assert.equal(result.status, 0);
    assert.deepEqual(calls(), []);
    assert.match(result.output, /^filed=$/m);
  });
});
