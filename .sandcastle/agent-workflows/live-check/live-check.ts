import * as path from 'node:path';
import * as sandcastle from '@ai-hero/sandcastle';
import { noSandbox } from '@ai-hero/sandcastle/sandboxes/no-sandbox';
import { claudeAgent, outputDir, writeJson } from '../shared/common';
import { extractionPrompt } from '../shared/extraction-prompt';
import { runWithExtraction } from '../shared/run-with-extraction';
import { liveCheckReportSchema } from './report-schema';

// The agent holds the live-check user's login and a Tailscale route to the
// site, and no GitHub token. The file job in live-check.yml files the issues
// from report.json.
const result = await runWithExtraction({
  name: 'live-check',
  agent: claudeAgent('claude-sonnet-5-5'),
  sandbox: noSandbox(),
  // To a file that stays on the runner: the agent reads Ana's live data, and
  // the logs of a public repo are public.
  logging: { type: 'file', path: path.join(outputDir(), 'live-check.log') },
  promptFile: path.join(import.meta.dirname, 'prompt.md'),
  output: sandcastle.Output.object({
    tag: 'report',
    schema: liveCheckReportSchema,
  }),
  extractionPrompt: extractionPrompt('report', liveCheckReportSchema),
});

writeJson('report.json', result.output);
