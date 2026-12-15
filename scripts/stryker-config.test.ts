import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

import { envWithoutGit } from './env-without-git';

const repoRoot = resolve(__dirname, '..');

const loadConfig = async () =>
  (
    (await import(
      pathToFileURL(resolve(repoRoot, 'stryker.config.mjs')).href
    )) as { default: { plugins: string[]; checkers: string[] } }
  ).default;

describe('stryker.config.mjs', () => {
  it('runs the TypeScript checker on each mutant', async () => {
    const config = await loadConfig();
    assert.deepEqual(config.checkers, ['typescript']);
    assert.ok(config.plugins.includes('@stryker-mutator/typescript-checker'));
  });

  // Stryker resolves named plugins only once a mutation run starts, so one
  // that is not installed fails there first (resolvePluginModules in
  // node_modules/@stryker-mutator/core/dist/src/di/plugin-loader.js).
  it('names only plugins that resolve from the repo root', async () => {
    const config = await loadConfig();
    const requireFromRoot = createRequire(resolve(repoRoot, 'package.json'));
    for (const plugin of config.plugins) {
      assert.doesNotThrow(() => requireFromRoot.resolve(plugin), plugin);
    }
  });
});

describe('stryker-ignorers.mjs', () => {
  type Mutant = { location: { start: { line: number } }; status?: string };
  type Instrumenter = {
    instrument: (
      files: { name: string; content: string; mutate: true }[],
      options: { ignorers: unknown[]; excludedMutations: []; plugins: null },
    ) => Promise<{ mutants: Mutant[] }>;
  };

  // Runs the instrumenter `stryker run` uses, resolved through core because
  // pnpm keeps it out of the root node_modules.
  const instrumentWithLoggerIgnorer = async (content: string) => {
    const requireFromCore = createRequire(
      createRequire(resolve(repoRoot, 'package.json')).resolve(
        '@stryker-mutator/core',
      ),
    );
    const { Instrumenter } = (await import(
      pathToFileURL(requireFromCore.resolve('@stryker-mutator/instrumenter'))
        .href
    )) as {
      Instrumenter: new (logger: Record<string, () => unknown>) => Instrumenter;
    };
    const { strykerPlugins } = (await import(
      pathToFileURL(resolve(repoRoot, 'stryker-ignorers.mjs')).href
    )) as { strykerPlugins: { name: string; value: unknown }[] };
    const logger = strykerPlugins.find((plugin) => plugin.name === 'logger');

    const silent = () => undefined;
    const instrumenter = new Instrumenter({
      isDebugEnabled: () => false,
      debug: silent,
      info: silent,
      warn: silent,
    });
    const { mutants } = await instrumenter.instrument(
      [{ name: 'thing.ts', content, mutate: true }],
      { ignorers: [logger?.value], excludedMutations: [], plugins: null },
    );
    return mutants;
  };

  it('ignores mutants inside this.logger.log and keeps warn and error mutated', async () => {
    const mutants = await instrumentWithLoggerIgnorer(`
      class Thing {
        run() {
          this.logger.log('started');
          this.logger.warn('slow');
          this.logger.error('failed');
        }
      }
    `);

    // Mutant lines count from 0, so line 3 is the this.logger.log call.
    const statusOnLine = (line: number) =>
      mutants
        .filter((mutant) => mutant.location.start.line === line)
        .map((mutant) => mutant.status ?? 'Pending');
    assert.deepEqual(statusOnLine(3), ['Ignored', 'Ignored']);
    assert.deepEqual(statusOnLine(4), ['Pending']);
    assert.deepEqual(statusOnLine(5), ['Pending']);
  });
});

describe('stryker.config.mjs jest options', () => {
  let repo: string;

  const touch = (path: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), '');
  };
  const jestOptionsFor = (
    mutationFile: string,
    env: Record<string, string> = { MUTATION_FILE: mutationFile },
  ) => {
    const result = spawnSync(
      'node',
      [
        '--input-type=module',
        '-e',
        "const { default: c } = await import('./stryker.config.mjs'); console.log(JSON.stringify(c.jest));",
      ],
      {
        cwd: repo,
        encoding: 'utf8',
        env: { ...envWithoutGit, ...env },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout) as { config?: { testRegex: string } };
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'stryker-config-'));
    copyFileSync(
      join(repoRoot, 'stryker.config.mjs'),
      join(repo, 'stryker.config.mjs'),
    );
    spawnSync('git', ['init', '-q'], { cwd: repo, env: envWithoutGit });
    touch('src/a/thing.ts');
    touch('src/a/thing.spec.ts');
    touch('src/a/thing.topic.spec.ts');
    touch('src/a/other.spec.ts');
    touch('src/b/lonely.ts');
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('limits Jest to the specs next to MUTATION_FILE', () => {
    const testRegex = new RegExp(
      jestOptionsFor('src/a/thing.ts').config?.testRegex ?? '',
    );

    assert.ok(testRegex.test(`${repo}/src/a/thing.spec.ts`));
    assert.ok(testRegex.test(`${repo}/src/a/thing.topic.spec.ts`));
    assert.ok(!testRegex.test(`${repo}/src/a/other.spec.ts`));
  });

  it('limits Jest to the specs inside MUTATION_DIR', () => {
    const testRegex = new RegExp(
      jestOptionsFor('', { MUTATION_DIR: 'src/a' }).config?.testRegex ?? '',
    );

    assert.ok(testRegex.test(`${repo}/src/a/other.spec.ts`));
    assert.ok(testRegex.test(`${repo}/src/a/deep/nested.spec.ts`));
    assert.ok(!testRegex.test(`${repo}/src/b/lonely.spec.ts`));
  });

  it('keeps the package.json testRegex when no spec sits next to MUTATION_FILE', () => {
    assert.equal(jestOptionsFor('src/b/lonely.ts').config, undefined);
  });
});
