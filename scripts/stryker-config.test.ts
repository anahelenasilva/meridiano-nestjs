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
  // node_modules/@stryker-mutator/core/dist/src/di/plugin-loader.js). Why
  // plugins are named at all: the comment above `plugins` in stryker.config.mjs.
  it('names only plugins that resolve from the repo root', async () => {
    const config = await loadConfig();
    const requireFromRoot = createRequire(resolve(repoRoot, 'package.json'));
    for (const plugin of config.plugins) {
      assert.doesNotThrow(() => requireFromRoot.resolve(plugin), plugin);
    }
  });
});

describe('stryker.config.mjs jest options', () => {
  let repo: string;

  const touch = (path: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), '');
  };
  // Loads the config in a fresh process, since it reads MUTATION_FILE when
  // the module is evaluated.
  const jestOptionsFor = (mutationFile: string) => {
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
        env: { ...envWithoutGit, MUTATION_FILE: mutationFile },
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

  it('keeps the package.json testRegex when no spec sits next to MUTATION_FILE', () => {
    assert.equal(jestOptionsFor('src/b/lonely.ts').config, undefined);
  });
});
