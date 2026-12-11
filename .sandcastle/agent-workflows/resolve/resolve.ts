import * as path from 'node:path';
import * as sandcastle from '@ai-hero/sandcastle';
import { noSandbox } from '@ai-hero/sandcastle/sandboxes/no-sandbox';
import { claudeAgent, required } from '../shared/common';

// agent-sync.yml starts this with git halfway through merging main into a
// PR's branch. The agent resolves the conflicts and commits the merge, so the
// hooks run on it. It holds no GitHub token: the workflow pushes.
await sandcastle.run({
  name: 'resolve',
  agent: claudeAgent('claude-opus-5-5'),
  sandbox: noSandbox(),
  logging: { type: 'stdout' },
  promptFile: path.join(import.meta.dirname, 'prompt.md'),
  promptArgs: {
    PR_NUMBER: required('PR_NUMBER'),
    BRANCH: required('BRANCH'),
  },
});
