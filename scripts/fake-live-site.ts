import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { envWithoutGit } from './env-without-git';

export interface FakeResponse {
  status: number;
  body?: unknown;
}

export interface FakeSite {
  url: string;
  requests: string[];
  close: () => Promise<void>;
}

// A stand-in for the live site on a free local port, for the live-check
// scripts' specs. `respond` gets "METHOD /path?query" and returns the answer.
// Status 0 closes the connection with no answer, as a site that is down does.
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
