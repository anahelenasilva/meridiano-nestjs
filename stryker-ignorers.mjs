// Loaded by stryker.config.mjs through `plugins` and switched on with
// `ignorers: ['logger']`. Stryker calls shouldIgnore with each Babel NodePath
// and reports every mutant inside a node it names as Ignored:
// https://stryker-mutator.io/docs/stryker-js/disable-mutants/#using-an-ignore-plugin
//
// Only `this.logger.log(...)` is ignored: no spec asserts on its message, so
// its mutants are noise. `warn` and `error` stay mutated because specs assert
// on them and they mark failure paths.
//
// The plugin is a plain object instead of declareValuePlugin(PluginKind.Ignore,
// ...) because pnpm keeps @stryker-mutator/api out of the root node_modules.
// Both build this shape: node_modules/@stryker-mutator/core's api dependency,
// dist/src/plugin/plugins.js.
const isLoggerLogCall = (node) => {
  if (node.type !== 'CallExpression') return false;
  const callee = node.callee;
  return (
    callee.type === 'MemberExpression' &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'log' &&
    callee.object.type === 'MemberExpression' &&
    callee.object.object.type === 'ThisExpression' &&
    callee.object.property.type === 'Identifier' &&
    callee.object.property.name === 'logger'
  );
};

// The CallExpression mutator empties a whole `this.logger.log(...);` statement
// and places that mutant on the ExpressionStatement, the call's parent, so the
// statement is matched too (empty-expression-mutator.js in
// @stryker-mutator/instrumenter).
const isLoggerLog = (node) =>
  isLoggerLogCall(node) ||
  (node.type === 'ExpressionStatement' && isLoggerLogCall(node.expression));

export const strykerPlugins = [
  {
    kind: 'Ignore',
    name: 'logger',
    value: {
      shouldIgnore: (path) =>
        isLoggerLog(path.node)
          ? 'this.logger.log message: no spec asserts on it'
          : undefined,
    },
  },
];
