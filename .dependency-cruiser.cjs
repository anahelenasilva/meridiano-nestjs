// @ts-check
// Deep-module enforcement for dependency-cruiser.
//
// Each package under the packages root is a DEEP MODULE: a lot of behavior
// behind a small interface. A package's PUBLIC SURFACE is its ENTRY POINTS:
// the files at the package root. Implementation lives in SUBFOLDERS and is
// private (by convention `lib/` for implementation and `tests/` for tests,
// though any subfolder is private). A package may expose several small entry
// points (index.ts, client.ts, server.ts, …); prefer that over one giant
// barrel index.
//
// The only things you should ever need to edit here are PACKAGES_ROOT and
// APP_ROOT.

/** Where packages live. One immediate child dir per package (flat, no nesting). */
const PACKAGES_ROOT = 'libs';

// --- derived patterns (no need to edit) -------------------------------------
const R = PACKAGES_ROOT;
/**
 * A package's private internals: anything nested inside a package subfolder.
 * The package's root files are its entry points and are NOT matched here:
 * they stay importable from outside.
 */
const PACKAGE_INTERNALS = `^${R}/[^/]+/[^/]+/`;

/**
 * Where app feature folders live. Each immediate child is a feature folder
 * that follows the same entry-point rule as a package (issue #456).
 */
const APP_ROOT = 'src';
const APP_FEATURE_INTERNALS = `^${APP_ROOT}/[^/]+/[^/]+/`;

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'entrypoint-boundary-from-app',
      comment:
        "App/root code may import a package's entry points (its root files), but nothing inside its subfolders.",
      severity: 'error',
      from: { pathNot: `^${R}/` }, // importer is NOT inside any package
      to: { path: PACKAGE_INTERNALS },
    },
    {
      name: 'entrypoint-boundary-across-packages',
      comment:
        "A package's own files import each other freely, but may reach OTHER packages only through their entry points, never their internals.",
      severity: 'error',
      // importer is inside a package ($1), but is not a test file
      from: { path: `^${R}/([^/]+)/`, pathNot: `^${R}/[^/]+/tests/` },
      to: {
        path: PACKAGE_INTERNALS,
        pathNot: `^${R}/$1/`, // same package → intra-package freedom
      },
    },
    {
      name: 'tests-through-entrypoints',
      comment:
        "A package's tests exercise it through its entry points like everyone else: they may import any package's entry points and their own tests/ fixtures, but never any package's internals, not even their own.",
      severity: 'error',
      from: { path: `^${R}/([^/]+)/tests/` }, // a test file, in package $1
      to: {
        path: PACKAGE_INTERNALS,
        pathNot: `^${R}/$1/tests/`, // own tests/ fixtures → allowed
      },
    },
    {
      name: 'tests-folder-is-private',
      comment:
        "A package's tests/ folder is reachable only from tests: nothing else may import fixtures.",
      severity: 'error',
      from: { pathNot: `^${R}/[^/]+/tests/` }, // importer is not itself a test
      to: { path: `^${R}/[^/]+/tests/` },
    },
    {
      name: 'no-circular',
      comment:
        'No dependency cycles. Scope to `^${R}/` if you want to allow cycles outside packages.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'across-packages-through-alias',
      comment:
        "A package reaches another package through @libs/*, never a relative path (libs/README.md#import-conventions). ESLint's no-restricted-imports covers src/ and test/, but it can't tell `../queue/` (another package) from `../interfaces/` (same package), so this rule does it with resolved paths.",
      severity: 'error',
      from: { path: `^${R}/([^/]+)/` },
      to: {
        path: `^${R}/`,
        pathNot: `^${R}/$1/`,
        dependencyTypesNot: ['aliased'],
      },
    },
    {
      name: 'packages-import-no-app-code',
      comment:
        'A lib imports no app code from src/ (libs/README.md#a-lib-imports-no-app-code).',
      severity: 'error',
      from: { path: `^${R}/` },
      to: { path: '^src/' },
    },
    {
      name: 'workers-live-in-processors',
      comment:
        'A class that runs a queue worker lives in a processors/ folder, so the next reader finds every worker in one place. libs/queue/ is exempt because it defines createWorker and tests it.',
      severity: 'error',
      from: {
        pathNot: ['/processors/', `^${R}/queue/`],
      },
      to: { path: `^${R}/queue/create-worker\\.ts$` },
    },
    {
      name: 'src-feature-through-entrypoints',
      comment:
        "A src/ feature folder reaches another feature folder only through its root files; its subfolders are private to it, as with libs/ (libs/README.md#import-a-lib-only-through-its-root-files). Exempt: src/shared/ as a target, since every module may use it, and importers in test/, src/scripts/ and src/database/migrations/. Files at the src/ root sit outside every feature folder, so this rule doesn't check them. To expose a file, move it to its module root or add a small root file that exports it.",
      severity: 'error',
      from: {
        path: `^${APP_ROOT}/([^/]+)/`,
        pathNot: [`^${APP_ROOT}/scripts/`, `^${APP_ROOT}/database/migrations/`],
      },
      to: {
        path: APP_FEATURE_INTERNALS,
        pathNot: [`^${APP_ROOT}/$1/`, `^${APP_ROOT}/shared/`],
      },
    },

    // --- Layering (optional, off by default) ----------------------------------
    // Interface-hiding controls HOW you import (through the entry points).
    // Layering controls WHICH packages may depend on which. Add your own rules
    // here, e.g.:
    //
    // {
    //   name: "ui-may-not-depend-on-billing",
    //   severity: "error",
    //   from: { path: `^${R}/ui/` },
    //   to:   { path: `^${R}/billing/` },
    // },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    // Count type-only imports too. Compiled output drops them, so without this
    // a deep `import type` into a lib's subfolder passes the check.
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
    },
  },
};
