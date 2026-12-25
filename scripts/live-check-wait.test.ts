import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it, type TestContext } from 'node:test';

import { gitIn, runScript, startFakeSite } from './test-helpers';

const script = resolve(__dirname, 'live-check-wait.sh');

const lastLine = (text: string) => text.trim().split('\n').at(-1);

// Four tests wait out the script's 2 s limit, so they run at the same time. They
// share one repo, which the script only reads, and each starts its own site.
describe('scripts/live-check-wait.sh', { concurrency: true }, () => {
  let repo: string;
  let older: string;
  let merged: string;
  let newer: string;

  const git = (...args: string[]) => gitIn(repo)(...args);

  const commit = (message: string) => {
    git('commit', '--allow-empty', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };

  const serving = async (t: TestContext, commitSha: string | null) => {
    const site = await startFakeSite(() => ({
      status: 200,
      body: { status: 'ok', commit: commitSha },
    }));
    t.after(() => site.close());
    return site.url;
  };

  const wait = (sha: string, baseUrl: string) =>
    runScript([script, sha, baseUrl], {
      cwd: repo,
      env: { LIVE_CHECK_POLL_SECONDS: '1', LIVE_CHECK_WAIT_SECONDS: '2' },
    });

  before(() => {
    repo = mkdtempSync(join(tmpdir(), 'live-check-wait-'));
    git('init', '-q', '-b', 'main');
    older = commit('older');
    merged = commit('merged');
    newer = commit('newer');
  });

  after(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('prints the live commit and exits 0 when the site runs the merged commit', async (t) => {
    const result = await wait(merged, await serving(t, merged));

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), merged);
  });

  it('exits 0 with the newer commit when the site runs a commit that contains the merged one', async (t) => {
    const result = await wait(merged, await serving(t, newer));

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), newer);
  });

  it('exits 1 at the limit when the site keeps running an older commit', async (t) => {
    const result = await wait(merged, await serving(t, older));

    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(
      lastLine(result.stderr),
      `live-check-wait: commit ${merged} was not live after 2s; the site last ran '${older}'`,
    );
  });

  it('exits 3 when the site runs a commit this checkout cannot fetch', async (t) => {
    const unknown = 'f'.repeat(40);

    const result = await wait(merged, await serving(t, unknown));

    assert.equal(result.status, 3);
    assert.ok(
      result.stderr
        .split('\n')
        .includes(
          `live-check-wait: git fetch origin main failed, so commit ${unknown} is unknown`,
        ),
      result.stderr,
    );
    assert.equal(
      lastLine(result.stderr),
      `live-check-wait: git fetch origin main kept failing for 2s, so it is unknown whether '${unknown}' holds commit ${merged}`,
    );
  });

  it('keeps waiting while the health route reports no commit, then exits 2', async (t) => {
    const url = await serving(t, null);

    const result = await wait(merged, url);

    assert.equal(result.status, 2);
    const lines = result.stderr.trim().split('\n');
    assert.equal(
      lines[0],
      `live-check-wait: live commit is 'no answer', waiting for commit ${merged}`,
    );
    assert.equal(
      lines.at(-1),
      `live-check-wait: ${url}/api/health never reported a commit in 2s`,
    );
  });

  it('exits 2 when nothing answers at the base URL', async () => {
    const site = await startFakeSite(() => ({ status: 200 }));
    const { url } = site;
    await site.close();

    const result = await wait(merged, url);

    assert.equal(result.status, 2);
    assert.equal(
      lastLine(result.stderr),
      `live-check-wait: ${url}/api/health never reported a commit in 2s`,
    );
  });
});
