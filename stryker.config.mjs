// Run through `pnpm test:mutation <file>`, which passes --mutate, so no
// mutate list lives here.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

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
  { cwd: root, encoding: 'utf8' },
)
  .split('\0')
  .filter((path) => path !== '')
  .map((path) => `/${path}`);
const trackedWithoutUnitTests = ['/infrastructure'];

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// `pnpm test:mutation <file>` sets MUTATION_FILE. Each mutant run otherwise
// loads every spec that imports the file, even when its testNamePattern skips
// them all: src/config/config.service.ts has 47 such specs. Limiting Jest to
// the specs next to the file (`<name>.spec.ts` and the `<name>.<topic>.spec.ts`
// a long spec splits into) skips that load. A mutant only another module's
// spec kills then reports Survived. A file with no spec next to it keeps every
// related spec, since it is tested through its callers.
// See mutantRun in node_modules/@stryker-mutator/jest-runner/dist/src/jest-test-runner.js.
const ownSpecsRegex = (file) => {
  if (!file) return undefined;
  const name = basename(file, '.ts');
  const dir = dirname(relative(root, resolve(root, file)));
  const specs = readdirSync(resolve(root, dir)).filter(
    (entry) => entry.startsWith(`${name}.`) && entry.endsWith('.spec.ts'),
  );
  if (specs.length === 0) return undefined;
  return `/${escapeRegExp(dir)}/(${specs.map(escapeRegExp).join('|')})$`;
};
// `pnpm test:mutation <directory>` sets MUTATION_DIR, and the same limit keeps
// Jest to the specs inside that directory. A directory with no spec keeps
// every related spec.
const dirSpecsRegex = (dir) => {
  if (!dir) return undefined;
  const relativeDir = relative(root, resolve(root, dir));
  const hasSpec = readdirSync(resolve(root, relativeDir), {
    recursive: true,
  }).some((entry) => String(entry).endsWith('.spec.ts'));
  if (!hasSpec) return undefined;
  return `/${escapeRegExp(relativeDir)}/.*\\.spec\\.ts$`;
};
const testRegex =
  ownSpecsRegex(process.env.MUTATION_FILE) ??
  dirSpecsRegex(process.env.MUTATION_DIR);

export default {
  testRunner: 'jest',
  // pnpm keeps the runner and the checker out of core's node_modules, where
  // Stryker's default `@stryker-mutator/*` plugin glob looks, so name them:
  // resolvePluginModules in
  // node_modules/@stryker-mutator/core/dist/src/di/plugin-loader.js
  plugins: [
    '@stryker-mutator/jest-runner',
    '@stryker-mutator/typescript-checker',
    './stryker-ignorers.mjs',
  ],
  // Marks mutants inside `this.logger.log(...)` as Ignored, see
  // stryker-ignorers.mjs.
  ignorers: ['logger'],
  // Type-checks each mutant before its test run and marks the ones that fail
  // as CompileError, which skips their tests:
  // https://stryker-mutator.io/docs/stryker-js/typescript-checker/
  checkers: ['typescript'],
  // projectType custom with no configFile reads the root Jest config in
  // package.json, and `config` overrides its keys.
  jest: {
    projectType: 'custom',
    enableFindRelatedTests: true,
    ...(testRegex && { config: { testRegex } }),
  },
  // Each Jest worker starts near 0.8 GB and grows to about 3 GB on a module
  // run, so Stryker's default of one worker per core but one fills a 16 GB
  // Mac and swaps. 4 workers, each restarted after 50 mutants, stay in memory.
  concurrency: 4,
  maxTestRunnerReuse: 50,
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
