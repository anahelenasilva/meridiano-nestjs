import * as path from 'node:path';
import * as sandcastle from '@ai-hero/sandcastle';
import { noSandbox } from '@ai-hero/sandcastle/sandboxes/no-sandbox';
import { claudeAgent, writeJson } from '../shared/common';
import { extractionPrompt } from '../shared/extraction-prompt';
import { runWithExtraction } from '../shared/run-with-extraction';
import { retroReportSchema } from './report-schema';

const result = await runWithExtraction({
  name: 'retro',
  agent: claudeAgent('claude-opus-5-5', { permissionMode: 'dontAsk' }),
  sandbox: noSandbox(),
  logging: { type: 'stdout' },
  promptFile: path.join(import.meta.dirname, 'prompt.md'),
  output: sandcastle.Output.object({
    tag: 'report',
    schema: retroReportSchema,
  }),
  extractionPrompt: extractionPrompt('report', retroReportSchema),
});

writeJson('report.json', result.output);
