import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

const repoRoot = resolve(__dirname, '..');
const depcruise = join(repoRoot, 'node_modules', '.bin', 'depcruise');
const RULE = 'src-feature-through-entrypoints';

interface Violation {
  from: string;
  to: string;
  rule: { name: string };
}

describe(`.dependency-cruiser.cjs ${RULE}`, () => {
  let repo: string;

  const write = (path: string, content = 'export const x = 1;\n') => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  };

  const violationsFor = (importer: string, target: string): Violation[] => {
    const specifier = join(
      ...Array<string>(importer.split('/').length - 1).fill('..'),
      target.replace(/\.ts$/, ''),
    );
    write(target);
    write(importer, `export { x } from '${specifier}';\n`);
    const result = spawnSync(depcruise, ['--output-type', 'json', importer], {
      cwd: repo,
      encoding: 'utf8',
    });
    // depcruise's json reporter exits 0 even when it finds violations, so
    // only a missing stdout means it failed to run.
    // (dependency-cruiser@18.7.2 src/report/json.mjs:11)
    assert.ok(
      result.stdout,
      `depcruise ${importer} printed nothing (status ${result.status}): ${result.stderr}`,
    );
    const output = JSON.parse(result.stdout) as {
      summary: { violations: Violation[] };
    };
    return output.summary.violations.filter((v) => v.rule.name === RULE);
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'depcruise-src-rule-'));
    copyFileSync(
      join(repoRoot, '.dependency-cruiser.cjs'),
      join(repo, '.dependency-cruiser.cjs'),
    );
    // The config's options.tsConfig names tsconfig.json, and depcruise
    // fails to start without it.
    // (dependency-cruiser@18.7.2 src/config-utl/extract-ts-config.mjs:51)
    writeFileSync(
      join(repo, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { baseUrl: './' } }),
    );
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("fails a src/ module importing another module's subfolder", () => {
    assert.deepEqual(
      violationsFor(
        'src/feeds/feeds.controller.ts',
        'src/articles/queries/list-articles.query.ts',
      ).map(({ from, to }) => ({ from, to })),
      [
        {
          from: 'src/feeds/feeds.controller.ts',
          to: 'src/articles/queries/list-articles.query.ts',
        },
      ],
    );
  });

  it("checks importers in a module's own subfolders too", () => {
    assert.equal(
      violationsFor(
        'src/feeds/queries/get-feed.query.ts',
        'src/articles/queries/list-articles.query.ts',
      ).length,
      1,
    );
  });

  it("allows another module's root files", () => {
    assert.deepEqual(
      violationsFor('src/feeds/feeds.controller.ts', 'src/auth/decorators.ts'),
      [],
    );
  });

  it("allows a module's own subfolders", () => {
    assert.deepEqual(
      violationsFor(
        'src/articles/articles.controller.ts',
        'src/articles/queries/list-articles.query.ts',
      ),
      [],
    );
  });

  it('exempts src/shared as a target', () => {
    assert.deepEqual(
      violationsFor(
        'src/feeds/feeds.controller.ts',
        'src/shared/types/feed.ts',
      ),
      [],
    );
  });

  for (const importer of [
    'test/articles.e2e-spec.ts',
    'src/scripts/runBriefing.ts',
    'src/database/migrations/1700000000000-Init.ts',
    'src/app.controller.ts',
  ]) {
    it(`exempts the importer ${importer}`, () => {
      assert.deepEqual(
        violationsFor(importer, 'src/auth/decorators/public.decorator.ts'),
        [],
      );
    });
  }

  it('still checks src/database files outside migrations/', () => {
    assert.equal(
      violationsFor(
        'src/database/seed.ts',
        'src/auth/decorators/public.decorator.ts',
      ).length,
      1,
    );
  });
});
