import { Injectable, Logger } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// scripts/write-build-info.mjs writes dist/build-info.json after `nest build`,
// and this file compiles to dist/src/build-info.service.js. Under ts-node or
// Jest no such file exists, so the commit is null.
export const BUILD_INFO_FILE = join(__dirname, '..', 'build-info.json');

// 40 hex digits for a SHA-1 repo, 64 for one created with
// `git init --object-format=sha256`:
// https://git-scm.com/docs/hash-function-transition
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

function errorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error
    ? error.code
    : undefined;
}

export function readBuildCommit(file: string, logger: Logger): string | null {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      logger.warn(
        `Build info file ${file} not found, reporting commit null. Run pnpm build to record the commit.`,
      );
    } else {
      logger.warn(`Error reading build info file ${file}:`, error);
    }
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    logger.warn(`Error parsing build info file ${file}:`, error);
    return null;
  }

  const commit =
    typeof parsed === 'object' && parsed !== null && 'commit' in parsed
      ? parsed.commit
      : undefined;
  if (commit === null) {
    return null;
  }
  if (typeof commit !== 'string' || !SHA.test(commit)) {
    logger.warn(
      `Build info file ${file} has no commit SHA, reporting commit null: ${JSON.stringify(commit)}`,
    );
    return null;
  }
  return commit;
}

@Injectable()
export class BuildInfoService {
  private readonly logger = new Logger(BuildInfoService.name);
  private commit: string | null | undefined;

  // Read once: the build under dist/ does not change while the process runs.
  getCommit(): string | null {
    if (this.commit === undefined) {
      this.commit = readBuildCommit(BUILD_INFO_FILE, this.logger);
    }
    return this.commit;
  }
}
