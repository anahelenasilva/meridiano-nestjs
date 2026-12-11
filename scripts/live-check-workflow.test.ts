import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { liveCheckReportSchema } from '../.sandcastle/agent-workflows/live-check/report-schema';

const workflow = readFileSync(
  resolve(__dirname, '../.github/workflows/live-check.yml'),
  'utf8',
);

// The `run: |` block of the step named `name`, dedented.
const stepScript = (name: string): string => {
  const lines = workflow.split('\n');
  const start = lines.findIndex((l) => l.trim() === `- name: ${name}`);
  assert.ok(start >= 0, `no step named ${name}`);
  const run = lines.findIndex((l, i) => i > start && l.trim() === 'run: |');
  const indent = lines[run].indexOf('run:');
  const body: string[] = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() !== '' && line.search(/\S/) <= indent) break;
    body.push(line);
  }
  const margin = Math.min(
    ...body.filter((l) => l.trim()).map((l) => l.search(/\S/)),
  );
  return body.map((l) => l.slice(margin)).join('\n');
};

// Runs a step's script as an unconfigured `run:` step does, `bash -e`
// (https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#defaultsrunshell),
// in `dir`, and returns what it wrote to GITHUB_OUTPUT.
const runStep = (dir: string, name: string, env: Record<string, string>) => {
  const script = join(dir, 'step.sh');
  writeFileSync(script, stepScript(name));
  const output = join(dir, 'output');
  writeFileSync(output, '');
  const result = spawnSync('bash', ['-e', script], {
    cwd: dir,
    env: {
      PATH: process.env.PATH,
      GITHUB_OUTPUT: output,
      GITHUB_ENV: join(dir, 'env'),
      RUNNER_TEMP: dir,
      ...env,
    },
    encoding: 'utf8',
  });
  return { status: result.status, output: readFileSync(output, 'utf8') };
};

// A stand-in for scripts/<name> that prints `stdout` and exits `code`.
const stubScript = (
  dir: string,
  name: string,
  stdout: string,
  code: number,
) => {
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  const path = join(dir, 'scripts', name);
  writeFileSync(path, `#!/usr/bin/env bash\necho '${stdout}'\nexit ${code}\n`);
  chmodSync(path, 0o755);
};

describe('.github/workflows/live-check.yml', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'live-check-workflow-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('the file job files an infra failure for a person and a code failure for the implementer', () => {
    const log = join(dir, 'gh.log');
    mkdirSync(join(dir, 'bin'));
    writeFileSync(
      join(dir, 'bin', 'gh'),
      `#!/usr/bin/env bash
case "$1 $2" in
  "issue list") echo '[]' ;;
  "issue create") printf '%s\\n' "$*" >> '${log}' ;;
esac
`,
    );
    chmodSync(join(dir, 'bin', 'gh'), 0o755);
    const failure = (title: string, request: string) => ({
      title,
      request,
      expected: '200',
      actual: 'HTTP 500',
    });

    const result = runStep(dir, 'File the failures', {
      PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
      CHECK_RESULT: 'success',
      LIVE: 'a'.repeat(40),
      LOOP: 'false',
      PR: '',
      SHA: 'a'.repeat(40),
      WAIT: '0',
      RUN_URL: 'https://run.example',
      REPORT: JSON.stringify({
        verdict: 'fail',
        frontend_checked: false,
        summary: 'Smoke check.',
        failures: [
          { ...failure('The home page loads again', 'GET /'), kind: 'infra' },
          failure('GET /api/briefings returns 200 again', 'GET /api/briefings'),
        ],
      }),
    });

    assert.equal(result.status, 0);
    const created = readFileSync(log, 'utf8').trim().split('\n');
    assert.match(
      created[0],
      /--title The home page loads again .* --label live-check$/,
    );
    assert.match(created[1], /--label live-check --label agent:implement$/);
    assert.match(result.output, /^outcome=ana$/m);
  });

  it('the wait step records the wait exit code when the deploy never went live', () => {
    stubScript(dir, 'live-check-wait.sh', '', 1);

    const result = runStep(dir, 'Wait for the deploy', {
      SHA: 'a'.repeat(40),
      LIVE_URL: 'https://live.example',
    });

    assert.equal(result.status, 0);
    assert.match(result.output, /^code=1$/m);
    assert.match(result.output, /^live=$/m);
  });

  it("the file job's jq shape check accepts exactly the failures report-schema.ts accepts", () => {
    const filter =
      /jq -e '(\.failures \| all\([\s\S]*?\))' \/tmp\/report\.json/.exec(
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
      { ...ok, title: 'x'.repeat(120) },
      { ...ok, title: 'x'.repeat(121) },
      { ...ok, title: '' },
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

  it('the smoke step records passed=false when the smoke check fails', () => {
    stubScript(dir, 'live-check-smoke.sh', 'VERIFY_RUN=/tmp/run', 1);

    const result = runStep(dir, 'Smoke check', {
      LIVE_URL: 'https://live.example',
    });

    assert.equal(result.status, 0);
    assert.match(result.output, /^passed=false$/m);
  });
});
