// Shared by the live-check.yml specs: each runs one step's own `run:` block.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const workflow = readFileSync(
  resolve(__dirname, '../.github/workflows/live-check.yml'),
  'utf8',
);

// The `run: |` block of the step named `name`, dedented.
export const stepScript = (name: string): string => {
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
// in `dir`, and returns what it wrote to GITHUB_OUTPUT. The step's
// /tmp/live-check becomes `dir`/work, so each spec reads its own files.
export const runStep = (
  dir: string,
  name: string,
  env: Record<string, string>,
) => {
  const script = join(dir, 'step.sh');
  writeFileSync(
    script,
    stepScript(name).replaceAll('/tmp/live-check', join(dir, 'work')),
  );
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
  return {
    status: result.status,
    output: readFileSync(output, 'utf8'),
    stdout: result.stdout,
  };
};

// A stand-in for scripts/<name> that prints `stdout` and exits `code`.
export const stubScript = (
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

// A stand-in for `gh`, in `dir`/bin, that answers `issue list` with
// `openIssues` and logs each `issue create` and `issue comment` it gets, one
// line each. With `labelFails`, `label create` exits 1, as gh does when a
// command fails (https://cli.github.com/manual/gh_help_exit-codes).
export const stubGh = (
  dir: string,
  openIssues: { number: number; body: string }[] = [],
  labelFails = false,
) => {
  const log = join(dir, 'gh.log');
  writeFileSync(log, '');
  writeFileSync(join(dir, 'issues.json'), JSON.stringify(openIssues));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(
    join(dir, 'bin', 'gh'),
    `#!/usr/bin/env bash
case "$1 $2" in
  "issue list") cat '${join(dir, 'issues.json')}' ;;
  "label create") exit ${labelFails ? 1 : 0} ;;
  "issue create" | "issue comment") printf '%s\\n' "$*" >> '${log}' ;;
esac
`,
  );
  chmodSync(join(dir, 'bin', 'gh'), 0o755);
  return () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
};
