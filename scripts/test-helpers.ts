import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';

import { envWithoutGit } from './env-without-git';

export const stepScript = (name: string, file = 'live-check.yml'): string => {
  const lines = readFileSync(
    resolve(__dirname, '../.github/workflows', file),
    'utf8',
  ).split('\n');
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

export interface StepWorkflow {
  file: string;
  tmpDir: string;
}

// An unconfigured `run:` step runs its script with `bash -e`
// (https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#defaultsrunshell).
export const runStep = (
  dir: string,
  name: string,
  env: Record<string, string>,
  workflow: StepWorkflow = {
    file: 'live-check.yml',
    tmpDir: '/tmp/live-check',
  },
) => {
  const script = join(dir, 'step.sh');
  writeFileSync(
    script,
    stepScript(name, workflow.file).replaceAll(
      workflow.tmpDir,
      join(dir, 'work'),
    ),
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

// gh exits 1 when a command fails (https://cli.github.com/manual/gh_help_exit-codes).
export const stubGhIssues = (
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

export interface FakeResponse {
  status: number;
  body?: unknown;
}

export interface FakeSite {
  url: string;
  requests: string[];
  close: () => Promise<void>;
}

export const startFakeSite = async (
  respond: (request: string) => FakeResponse,
): Promise<FakeSite> => {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const request = `${req.method} ${req.url}`;
    requests.push(request);
    req.resume();
    req.on('end', () => {
      const { status, body } = respond(request);
      if (status === 0) {
        res.socket?.destroy();
        return;
      }
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(body === undefined ? '' : JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
};

export interface ScriptResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

// spawn, not spawnSync: a sync call would block the event loop the fake site
// answers on (https://nodejs.org/api/child_process.html#synchronous-process-creation).
export const runScript = (
  args: string[],
  options: { cwd: string; env?: Record<string, string | undefined> },
): Promise<ScriptResult> =>
  new Promise((resolve, reject) => {
    const child = spawn('bash', args, {
      cwd: options.cwd,
      env: { ...envWithoutGit, ...options.env },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });

// A git hook exports GIT_DIR and the other GIT_* variables, which point git at
// this checkout (https://git-scm.com/docs/githooks#_description).
export const gitIn =
  (cwd: string) =>
  (...args: string[]): string => {
    const result = spawnSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd, env: envWithoutGit, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
