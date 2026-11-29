// Run through `pnpm test:mutation <file>`, which passes --mutate, so no
// mutate list lives here.
import { execFileSync } from 'node:child_process';

// Stryker matches ignorePatterns with minimatch, not git's rules: `transcripts/`
// would only match at the root and `logs` at any depth. Asking git for the
// paths it ignores, each anchored with `/`, skips exactly what git skips.
const gitignored = execFileSync(
  'git',
  [
    'ls-files',
    '--others',
    '--ignored',
    '--exclude-standard',
    '--directory',
    '-z',
  ],
  { cwd: new URL('.', import.meta.url), encoding: 'utf8' },
)
  .split('\0')
  .filter((path) => path !== '')
  .map((path) => `/${path}`);
const trackedWithoutUnitTests = ['/infrastructure'];

export default {
  testRunner: 'jest',
  // pnpm keeps the runner and the checker out of core's node_modules, where
  // Stryker's default `@stryker-mutator/*` plugin glob looks, so name them:
  // resolvePluginModules in
  // node_modules/@stryker-mutator/core/dist/src/di/plugin-loader.js
  plugins: [
    '@stryker-mutator/jest-runner',
    '@stryker-mutator/typescript-checker',
  ],
  // Type-checks each mutant before its test run and marks the ones that fail
  // as CompileError, which skips their tests:
  // https://stryker-mutator.io/docs/stryker-js/typescript-checker/
  checkers: ['typescript'],
  // projectType custom with no configFile reads the root Jest config in
  // package.json.
  jest: { projectType: 'custom', enableFindRelatedTests: true },
  coverageAnalysis: 'perTest',
  // NestJS decorator arguments run at module load, and Stryker reruns every
  // test for each such static mutant.
  ignoreStatic: true,
  timeoutMS: 60000,
  // Reuses each mutant's result from reports/stryker-incremental.json when
  // neither its code nor the tests covering it changed, so rerunning a file
  // after adding tests only tests the mutants those tests touch. Edits to any
  // other file, such as a helper or a dependency, go unnoticed, so delete that
  // file for a full run: https://stryker-mutator.io/docs/stryker-js/incremental/#limitations
  incremental: true,
  reporters: ['clear-text', 'progress', 'html', 'json'],
  ignorePatterns: [...gitignored, ...trackedWithoutUnitTests],
};
