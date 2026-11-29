import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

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

  // Stryker's default plugin glob misses packages pnpm keeps out of core's
  // node_modules, so a named plugin that is not installed fails only when a
  // mutation run starts.
  it('names only plugins that resolve from the repo root', async () => {
    const config = await loadConfig();
    const requireFromRoot = createRequire(resolve(repoRoot, 'package.json'));
    for (const plugin of config.plugins) {
      assert.doesNotThrow(() => requireFromRoot.resolve(plugin), plugin);
    }
  });
});
