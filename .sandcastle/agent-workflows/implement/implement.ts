import * as path from 'node:path';
import * as sandcastle from '@ai-hero/sandcastle';
import { noSandbox } from '@ai-hero/sandcastle/sandboxes/no-sandbox';
import { claudeAgent } from '../shared/common';

await sandcastle.run({
  name: 'implement',
  agent: claudeAgent('claude-opus-5-5'),
  sandbox: noSandbox(),
  // verbose prints every raw Claude Code event, so a stuck run shows its
  // last event in the Actions log.
  // (@ai-hero/sandcastle@0.13.0 dist/index.d.ts:571, dist/index.js:1079)
  logging: { type: 'stdout', verbose: true },
  promptFile: path.join(import.meta.dirname, 'prompt.md'),
});
