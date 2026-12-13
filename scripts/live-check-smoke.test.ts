import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { liveCheckReportSchema } from '../.sandcastle/agent-workflows/live-check/report-schema';
import {
  type FakeResponse,
  type FakeSite,
  runScript,
  startFakeSite,
} from './test-helpers';

const repoRoot = resolve(__dirname, '..');
const script = join(repoRoot, 'scripts/live-check-smoke.sh');
const commit = 'a'.repeat(40);

describe('scripts/live-check-smoke.sh', () => {
  let dir: string;
  let site: FakeSite | undefined;

  // The live site as the smoke check sees it, with `override` answering the
  // requests a test is about.
  const liveSite = (
    override: (request: string) => FakeResponse | undefined = () => undefined,
  ) =>
    startFakeSite((request) => {
      const answer = override(request);
      if (answer) return answer;
      if (request === 'GET /api/health') {
        return { status: 200, body: { status: 'ok', commit } };
      }
      if (request === 'POST /api/auth/login') {
        return { status: 201, body: { access_token: 'token' } };
      }
      return { status: 200, body: [] };
    });

  const smoke = async (
    baseUrl: string,
    env: Record<string, string | undefined> = {},
  ) => {
    const report = join(dir, 'report.json');
    const result = await runScript([script, baseUrl, report], {
      cwd: repoRoot,
      env: {
        HOME: dir,
        TMPDIR: dir,
        VERIFY_EVIDENCE_ROOT: join(dir, 'evidence'),
        VERIFY_EMAIL: 'live-check@example.com',
        VERIFY_PASSWORD: 'secret',
        ...env,
      },
    });
    const parsed = liveCheckReportSchema.parse(
      JSON.parse(readFileSync(report, 'utf8')),
    );
    return { ...result, report: parsed };
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'live-check-smoke-'));
  });

  afterEach(async () => {
    await site?.close();
    site = undefined;
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes a pass report and exits 0 when the home page and every read route answer 200', async () => {
    site = await liveSite();

    const result = await smoke(site.url);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.report.verdict, 'pass');
    assert.deepEqual(result.report.failures, []);
    assert.equal(
      result.report.summary,
      'Smoke check: the home page and 9 read routes as the live-check user.',
    );
    assert.equal(
      site.requests.filter((r) => r.startsWith('GET /api/')).length,
      10,
    );
  });

  it('prints the VERIFY_RUN the agent step reuses, holding the cached login', async () => {
    site = await liveSite();

    const result = await smoke(site.url);

    const run = /VERIFY_RUN=(.+)$/.exec(result.stdout.trim())?.[1];
    assert.ok(run, result.stdout);
    assert.equal(readFileSync(join(run, 'token'), 'utf8'), 'token');
  });

  it('files one failure with the status only when a read route fails', async () => {
    site = await liveSite((request) =>
      request === 'GET /api/briefings'
        ? { status: 500, body: { message: "Ana's private briefing" } }
        : undefined,
    );

    const result = await smoke(site.url);

    assert.equal(result.status, 1);
    assert.equal(result.report.verdict, 'fail');
    assert.deepEqual(result.report.failures, [
      {
        title: 'GET /api/briefings returns 200 on the live site again',
        request: 'GET /api/briefings',
        expected: '200',
        actual: 'HTTP 500',
      },
    ]);
  });

  it('names the route without its query string in the title', async () => {
    site = await liveSite((request) =>
      request.startsWith('GET /api/articles?') ? { status: 503 } : undefined,
    );

    const result = await smoke(site.url);

    assert.equal(
      result.report.failures[0].title,
      'GET /api/articles returns 200 on the live site again',
    );
    assert.equal(
      result.report.failures[0].request,
      'GET /api/articles?perPage=1&archive_scope=all',
    );
  });

  it('files a failure for the home page when it does not answer 200', async () => {
    site = await liveSite((request) =>
      request === 'GET /' ? { status: 502 } : undefined,
    );

    const result = await smoke(site.url);

    assert.equal(result.status, 1);
    assert.deepEqual(result.report.failures, [
      {
        title: "The live site's home page loads again",
        request: 'GET /',
        expected: '200',
        actual: '502',
        kind: 'infra',
      },
    ]);
  });

  it('files the home page as status 000 and still writes the report when it gives no answer', async () => {
    site = await liveSite((request) =>
      request === 'GET /' ? { status: 0 } : undefined,
    );

    const result = await smoke(site.url);

    assert.equal(result.status, 1);
    assert.deepEqual(result.report.failures, [
      {
        title: "The live site's home page loads again",
        request: 'GET /',
        expected: '200',
        actual: '000',
        kind: 'infra',
      },
    ]);
  });

  it('files the health route as infra, for a person, and still writes the report when GET /api/health gives no answer', async () => {
    site = await liveSite((request) =>
      request === 'GET /api/health' ? { status: 0 } : undefined,
    );

    const result = await smoke(site.url);

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      new RegExp(`^attach: GET ${site.url}/api/health did not answer$`, 'm'),
    );
    assert.deepEqual(result.report, {
      verdict: 'fail',
      frontend_checked: false,
      summary:
        'Smoke check: GET /api/health gave no answer, so nothing else was checked.',
      failures: [
        {
          title: "The live site's API answers GET /api/health again",
          request: 'GET /api/health',
          expected: '200',
          actual: 'no answer',
          kind: 'infra',
        },
      ],
    });
    assert.deepEqual(site.requests, ['GET /api/health']);
  });

  it('marks a login the API refused with 401 as infra, for a person, since a wrong secret is not a code bug', async () => {
    site = await liveSite((request) =>
      request === 'POST /api/auth/login' ? { status: 401 } : undefined,
    );

    const result = await smoke(site.url);

    assert.equal(result.report.failures[0]?.kind, 'infra');
  });

  it('files a login failure with its status, keeps the response body out of the output, and calls no read route', async () => {
    site = await liveSite((request) =>
      request === 'POST /api/auth/login'
        ? { status: 500, body: { message: 'Invalid credentials for Ana' } }
        : undefined,
    );

    const result = await smoke(site.url);

    assert.equal(result.status, 1);
    assert.deepEqual(result.report.failures, [
      {
        title: 'The live-check user can log in on the live site again',
        request: 'POST /api/auth/login',
        expected: '201',
        actual: 'HTTP 500',
      },
    ]);
    assert.doesNotMatch(result.stdout + result.stderr, /Invalid credentials/);
    assert.deepEqual(
      site.requests.filter(
        (r) => r.startsWith('GET /api/') && r !== 'GET /api/health',
      ),
      [],
    );
  });

  it('marks a login the rate limit turned away as infra, for a person', async () => {
    site = await liveSite((request) =>
      request === 'POST /api/auth/login' ? { status: 429 } : undefined,
    );

    const result = await smoke(site.url);

    assert.deepEqual(result.report.failures, [
      {
        title: 'The live-check user can log in on the live site again',
        request: 'POST /api/auth/login',
        expected: '201',
        actual: 'HTTP 429',
        kind: 'infra',
      },
    ]);
  });

  it('marks a missing login secret as infra, for a person, and sends no login', async () => {
    site = await liveSite();

    const result = await smoke(site.url, { VERIFY_PASSWORD: '' });

    assert.equal(result.status, 1);
    assert.deepEqual(result.report.failures, [
      {
        title:
          "The live check has the live-check user's login in its secrets again",
        request: 'POST /api/auth/login',
        expected: '201',
        actual:
          'VERIFY_EMAIL or VERIFY_PASSWORD is empty, so no login was sent',
        kind: 'infra',
      },
    ]);
    assert.deepEqual(
      site.requests.filter((r) => r !== 'GET /api/health' && r !== 'GET /'),
      [],
    );
  });
});
