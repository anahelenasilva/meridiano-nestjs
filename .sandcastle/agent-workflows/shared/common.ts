import * as fs from 'node:fs';
import * as path from 'node:path';
import * as sandcastle from '@ai-hero/sandcastle';

export const outputDir = (): string => process.env.OUTPUT_DIR ?? '/tmp';

export const required = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
  return value;
};

export const writeJson = (filename: string, value: unknown): void => {
  fs.mkdirSync(outputDir(), { recursive: true });
  fs.writeFileSync(
    path.join(outputDir(), filename),
    JSON.stringify(value, null, 2),
  );
};

export type ClaudeModel = 'claude-opus-5-5' | 'claude-sonnet-5-5';

// With no `permissionMode`, Sandcastle runs the agent with its permission
// checks skipped, so it can use any tool. Explore passes `dontAsk` instead:
// Claude Code then denies every tool its settings.json does not allow.
// (@ai-hero/sandcastle@0.13.0 dist/index.js:2922, dist/index.d.ts:311)
export type ClaudePermissionMode = 'dontAsk';

export const claudeAgent = (
  model: ClaudeModel,
  options: { permissionMode?: ClaudePermissionMode } = {},
) =>
  sandcastle.claudeCode(model, {
    env: {
      CLAUDE_CODE_OAUTH_TOKEN: required('CLAUDE_CODE_OAUTH_TOKEN'),
    },
    ...(options.permissionMode && { permissionMode: options.permissionMode }),
  });
