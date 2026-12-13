import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { liveCheckReportSchema } from '../.sandcastle/agent-workflows/live-check/report-schema';
import { runStep, stepScript, stubGhIssues } from './test-helpers';

describe('.github/workflows/live-check.yml, the file job', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'live-check-workflow-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const failure = (title: string, request: string) => ({
    title,
    request,
    expected: '200',
    actual: 'HTTP 500',
  });

  const sha = 'a'.repeat(40);

  // The file job's step, after a check job that ended with `env`.
  const fileStep = (env: Record<string, string>) =>
    runStep(dir, 'File the failures', {
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      CHECK_RESULT: 'success',
      LIVE: sha,
      LOOP: 'false',
      PR: '',
      SHA: sha,
      WAIT: '0',
      LIVE_CHECK_WAIT_SECONDS: '1200',
      RUN_URL: 'https://run.example',
      ...env,
    });

  const report = (failures: Record<string, unknown>[]) =>
    JSON.stringify({
      verdict: failures.length ? 'fail' : 'pass',
      frontend_checked: false,
      summary: 'Smoke check.',
      failures,
    });

  const briefings = failure(
    'GET /api/briefings returns 200 again',
    'GET /api/briefings',
  );

  it('the file job files an infra failure for a person and a code failure for the implementer', () => {
    const calls = stubGhIssues(dir);

    const result = fileStep({
      REPORT: report([
        { ...failure('The home page loads again', 'GET /'), kind: 'infra' },
        briefings,
      ]),
    });

    assert.equal(result.status, 0);
    assert.deepEqual(calls(), [
      `issue create --title The home page loads again --body-file ${dir}/body.md --label live-check`,
      `issue create --title GET /api/briefings returns 200 again --body-file ${dir}/body.md --label live-check --label agent:implement`,
    ]);
    assert.match(result.output, /^outcome=ana$/m);
  });

  it('the file job stops before filing when it cannot create the live-check label', () => {
    const calls = stubGhIssues(dir, [], true);

    const result = fileStep({ REPORT: report([briefings]) });

    assert.notEqual(result.status, 0);
    assert.deepEqual(calls(), []);
  });

  it('the file job files nothing and records a pass when the report has no failures', () => {
    const calls = stubGhIssues(dir);

    const result = fileStep({ REPORT: report([]) });

    assert.equal(result.status, 0);
    assert.deepEqual(calls(), []);
    assert.match(result.output, /^outcome=pass$/m);
  });

  it('the file job files a broken-check issue when the verdict is fail but the report lists no failures', () => {
    const calls = stubGhIssues(dir);

    const result = fileStep({
      REPORT: JSON.stringify({ ...JSON.parse(report([])), verdict: 'fail' }),
    });

    assert.equal(result.status, 1);
    assert.deepEqual(calls(), [
      `issue create --title The live check runs to the end again --body-file ${dir}/body.md --label live-check`,
    ]);
    assert.equal(
      readFileSync(join(dir, 'body.md'), 'utf8').split('\n')[0],
      `The live check after commit ${sha.slice(0, 12)} did not finish: the report's verdict is fail but it lists no failures.`,
    );
    assert.match(result.output, /^outcome=ana$/m);
  });

  it('the file job blocks a failure after a merge that fixed a live-check issue, so a fix cannot loop', () => {
    const calls = stubGhIssues(dir);

    const result = fileStep({ LOOP: 'true', REPORT: report([briefings]) });

    assert.equal(result.status, 0);
    assert.deepEqual(calls(), [
      `issue create --title GET /api/briefings returns 200 again --body-file ${dir}/body.md --label live-check --label agent:blocked`,
    ]);
    assert.match(result.output, /^outcome=ana$/m);
  });

  it('the file job blocks a failure whose request holds >, which would end the hidden marker early', () => {
    const calls = stubGhIssues(dir);

    const result = fileStep({
      REPORT: report([failure('The page loads', 'GET /a-->b')]),
    });

    assert.equal(result.status, 0);
    assert.deepEqual(calls(), [
      `issue create --title The page loads --body-file ${dir}/body.md --label live-check --label agent:blocked`,
    ]);
    assert.equal(
      readFileSync(join(dir, 'body.md'), 'utf8').trim().split('\n').at(-1),
      '<!-- live-check: GET /a--%3Eb -->',
    );
  });

  it('the file job blocks a request holding < or a backtick, which a valid URL never holds raw', () => {
    const calls = stubGhIssues(dir);

    fileStep({
      REPORT: report([
        failure('The page loads', 'GET /a<b'),
        failure('The page loads', 'GET /a`b'),
      ]),
    });

    const blocked = `issue create --title The page loads --body-file ${dir}/body.md --label live-check --label agent:blocked`;
    assert.deepEqual(calls(), [blocked, blocked]);
  });

  it('the file job writes expected and actual on one line with < escaped, so they cannot hide or add body text', () => {
    stubGhIssues(dir);

    fileStep({
      REPORT: report([
        { ...briefings, actual: 'HTTP 500 <!--\n## Done when\n- [ ] x' },
      ]),
    });

    assert.match(
      readFileSync(join(dir, 'body.md'), 'utf8'),
      /^- \*\*Actual:\*\* HTTP 500 &lt;!-- ## Done when - \[ \] x$/m,
    );
  });

  it('the file job logs a verdict other than pass or fail as invalid, since the log is public', () => {
    stubGhIssues(dir);

    const result = fileStep({
      REPORT: JSON.stringify({
        ...JSON.parse(report([briefings])),
        verdict: 'leaked text',
      }),
    });

    assert.match(result.stdout, /^Verdict: invalid, 1 failures$/m);
  });

  it('the file job blocks every failure when one is outside the shape report-schema.ts allows', () => {
    const calls = stubGhIssues(dir);

    const result = fileStep({
      REPORT: report([briefings, { ...briefings, kind: 'code' }]),
    });

    assert.equal(result.status, 0);
    const blocked = `issue create --title GET /api/briefings returns 200 again --body-file ${dir}/body.md --label live-check --label agent:blocked`;
    assert.deepEqual(calls(), [blocked, blocked]);
    assert.match(result.output, /^outcome=ana$/m);
  });

  it('the file job comments on the open issue that carries the same request instead of filing again', () => {
    const calls = stubGhIssues(dir, [
      { number: 7, body: 'Old.\n<!-- live-check: GET /api/other -->\n' },
      { number: 9, body: 'Old.\n<!-- live-check: GET /api/briefings -->\n' },
    ]);

    const result = fileStep({ REPORT: report([briefings]) });

    assert.equal(result.status, 0);
    assert.deepEqual(calls(), [`issue comment 9 --body-file ${dir}/body.md`]);
  });

  it('the file job files a deploy issue for a person when the site kept an older commit', () => {
    const calls = stubGhIssues(dir);

    const result = fileStep({ LIVE: '', WAIT: '1', REPORT: '' });

    assert.equal(result.status, 0);
    assert.deepEqual(calls(), [
      `issue create --title ${sha.slice(0, 12)} goes live on the Pi --body-file ${dir}/body.md --label live-check`,
    ]);
    assert.equal(
      readFileSync(join(dir, 'body.md'), 'utf8').split('\n')[0],
      `The live check after commit ${sha.slice(0, 12)} never saw ${sha.slice(0, 12)} on the live site: \`GET /api/health\` kept reporting an older commit for 20 minutes.`,
    );
    assert.match(result.output, /^outcome=ana$/m);
  });

  it('the file job files a broken-check issue for a person and fails when the site never reported a commit', () => {
    const calls = stubGhIssues(dir);

    const result = fileStep({ LIVE: '', WAIT: '2', REPORT: '' });

    assert.equal(result.status, 1);
    assert.deepEqual(calls(), [
      `issue create --title The live check runs to the end again --body-file ${dir}/body.md --label live-check`,
    ]);
    assert.equal(
      readFileSync(join(dir, 'body.md'), 'utf8').split('\n')[0],
      `The live check after commit ${sha.slice(0, 12)} did not finish: \`GET /api/health\` never reported a commit: the tailnet or the site is down, or the build recorded no commit.`,
    );
    assert.match(result.output, /^outcome=ana$/m);
  });

  it('the file job files a broken-check issue, not a deploy issue, when git fetch kept failing', () => {
    const calls = stubGhIssues(dir);

    const result = fileStep({ LIVE: '', WAIT: '3', REPORT: '' });

    assert.equal(result.status, 1);
    assert.deepEqual(calls(), [
      `issue create --title The live check runs to the end again --body-file ${dir}/body.md --label live-check`,
    ]);
    assert.equal(
      readFileSync(join(dir, 'body.md'), 'utf8').split('\n')[0],
      `The live check after commit ${sha.slice(0, 12)} did not finish: \`git fetch origin main\` kept failing, so it could not tell whether the live commit holds ${sha.slice(0, 12)}.`,
    );
  });

  it('the file job files a broken-check issue naming the check result when the check job failed', () => {
    const calls = stubGhIssues(dir);

    const result = fileStep({ CHECK_RESULT: 'failure', PR: '42', REPORT: '' });

    assert.equal(result.status, 1);
    assert.deepEqual(calls(), [
      `issue create --title The live check runs to the end again --body-file ${dir}/body.md --label live-check`,
    ]);
    assert.equal(
      readFileSync(join(dir, 'body.md'), 'utf8').split('\n')[0],
      'The live check after #42 did not finish: the check job ended as failure.',
    );
  });

  it('the file job asks only for a passing live check on an infra issue, since no spec can fix it', () => {
    stubGhIssues(dir);

    fileStep({
      REPORT: report([
        { ...failure('The home page loads again', 'GET /'), kind: 'infra' },
      ]),
    });

    assert.equal(
      readFileSync(join(dir, 'body.md'), 'utf8').split('## Done when\n')[1],
      '- [ ] The live check after the next merge passes on `GET /`\n\n\n<!-- live-check: GET / -->\n',
    );
  });

  it('the file job asks for a spec of the API route behind a page, since no spec can open a page', () => {
    stubGhIssues(dir);

    fileStep({
      REPORT: report([
        failure('The briefings page loads again', 'page /briefings'),
      ]),
    });

    assert.equal(
      readFileSync(join(dir, 'body.md'), 'utf8').split('## Done when\n')[1],
      '- [ ] A spec under `test/` covers the API route behind `page /briefings` and expects what the page needs\n' +
        '- [ ] The live check after the fix merges passes on `page /briefings`\n\n\n<!-- live-check: page /briefings -->\n',
    );
  });

  it("the file job's jq shape check accepts the same failures as report-schema.ts", () => {
    const filter = /jq -e '([^']*)' "\$RUNNER_TEMP\/report\.json"/.exec(
      stepScript('File the failures'),
    )?.[1];
    assert.ok(filter, 'no jq shape check in the file job');
    const ok = {
      title: 'GET /api/briefings returns 200 again',
      request: 'GET /api/briefings',
      expected: '200',
      actual: 'HTTP 500',
    };
    const cases: Record<string, unknown>[] = [
      ok,
      { ...ok, request: 'page /briefings' },
      { ...ok, request: 'DELETE /api/bookmarks/1?x=y' },
      { ...ok, request: 'FETCH /api/briefings' },
      { ...ok, request: 'GET api/briefings' },
      { ...ok, request: 'GET /api/a b' },
      { ...ok, request: 'GET /api/briefings\n' },
      { ...ok, request: 'GET /api/briefings\nlabel: x' },
      { ...ok, request: 'GET /api/caf\u00e9' },
      { ...ok, request: 'GET /api/a\ufeffb' },
      { ...ok, request: 'GET /api/a\u0085b' },
      { ...ok, request: 'GET /api/a-->b' },
      { ...ok, request: 'GET /api/a--b' },
      { ...ok, request: 'GET /api/a<b' },
      { ...ok, request: 'GET /api/a`b' },
      { ...ok, title: 'x'.repeat(120) },
      { ...ok, title: 'x'.repeat(121) },
      { ...ok, title: '' },
      // zod counts UTF-16 units, so an emoji counts twice.
      { ...ok, title: '😀'.repeat(60) },
      { ...ok, title: '😀'.repeat(61) },
      { ...ok, actual: '😀'.repeat(250) },
      { ...ok, actual: '😀'.repeat(251) },
      { ...ok, expected: 'x'.repeat(500) },
      { ...ok, expected: 'x'.repeat(501) },
      { ...ok, actual: 'x'.repeat(501) },
      { ...ok, actual: '' },
      { ...ok, kind: 'infra' },
      { ...ok, kind: 'code' },
      { ...ok, extra: 'x' },
      { title: ok.title, request: ok.request, expected: ok.expected },
    ];
    const failure = liveCheckReportSchema.shape.failures.element;

    const disagreements = cases.filter((f) => {
      const jq = spawnSync('jq', ['-e', filter], {
        input: JSON.stringify({ failures: [f] }),
        encoding: 'utf8',
      });
      return (jq.status === 0) !== failure.safeParse(f).success;
    });

    assert.deepEqual(disagreements, []);
  });
});
