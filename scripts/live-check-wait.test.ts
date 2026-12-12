import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { envWithoutGit } from './env-without-git';
import { type FakeSite, runScript, startFakeSite } from './fake-live-site';

const script = resolve(__dirname, 'live-check-wait.sh');

const lastLine = (text: string) => text.trim().split('\n').at(-1);

describe('scripts/live-check-wait.sh', () => {
  let repo: string;
  let site: FakeSite | undefined;
  let older: string;
  let merged: string;
  let newer: string;

  const git = (...args: string[]) => {
    const result = spawnSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      env: envWithoutGit,
    });
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };

  const commit = (message: string) => {
    git('commit', '--allow-empty', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };

  const serving = async (commitSha: string | null) => {
    site = await startFakeSite(() => ({
      status: 200,
      body: { status: 'ok', commit: commitSha },
    }));
    return site.url;
  };

  const wait = (sha: string, baseUrl: string) =>
    runScript([script, sha, baseUrl], {
      cwd: repo,
      env: { LIVE_CHECK_POLL_SECONDS: '1', LIVE_CHECK_WAIT_SECONDS: '2' },
    });

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'live-check-wait-'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    older = commit('older');
    merged = commit('merged');
    newer = commit('newer');
  });

  afterEach(async () => {
    await site?.close();
    site = undefined;
    rmSync(repo, { recursive: true, force: true });
  });

  it('prints the live commit and exits 0 when the site runs the merged commit', async () => {
    const result = await wait(merged, await serving(merged));

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), merged);
  });

  it('exits 0 with the newer commit when the site runs a commit that contains the merged one', async () => {
    const result = await wait(merged, await serving(newer));

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), newer);
  });

  it('exits 1 at the limit when the site keeps running an older commit', async () => {
    const result = await wait(merged, await serving(older));

    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(
      lastLine(result.stderr),
      `live-check-wait: commit ${merged} was not live after 2s; the site last ran '${older}'`,
    );
  });

  it('exits 3 when the site runs a commit this checkout cannot fetch', async () => {
    const unknown = 'f'.repeat(40);

    const result = await wait(merged, await serving(unknown));

    assert.equal(result.status, 3);
    // The throwaway repo has no origin, so the fetch fails.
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

  it('keeps waiting while the health route reports no commit, then exits 2', async () => {
    const result = await wait(merged, await serving(null));

    assert.equal(result.status, 2);
    const lines = result.stderr.trim().split('\n');
    assert.equal(
      lines[0],
      `live-check-wait: live commit is 'no answer', waiting for commit ${merged}`,
    );
    assert.equal(
      lines.at(-1),
      `live-check-wait: ${site?.url}/api/health never reported a commit in 2s`,
    );
  });

  it('exits 2 when nothing answers at the base URL', async () => {
    const url = await serving(merged);
    await site?.close();
    site = undefined;

    const result = await wait(merged, url);

    assert.equal(result.status, 2);
    assert.equal(
      lastLine(result.stderr),
      `live-check-wait: ${url}/api/health never reported a commit in 2s`,
    );
  });
});
