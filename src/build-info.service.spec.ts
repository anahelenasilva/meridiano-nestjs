import { Logger } from '@nestjs/common';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  BUILD_INFO_FILE,
  BuildInfoService,
  readBuildCommit,
} from './build-info.service';

const SHA1 = 'e917723c0f3b6c2a8d9e4f1a2b3c4d5e6f708192';
const SHA256 = 'a'.repeat(64);

describe('readBuildCommit', () => {
  let dir: string;
  let file: string;
  let logger: Logger;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'build-info-'));
    file = join(dir, 'build-info.json');
    logger = new Logger('test');
    warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns the SHA-1 commit the build recorded', () => {
    writeFileSync(file, JSON.stringify({ commit: SHA1 }));

    expect(readBuildCommit(file, logger)).toBe(SHA1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('returns a SHA-256 commit', () => {
    writeFileSync(file, JSON.stringify({ commit: SHA256 }));

    expect(readBuildCommit(file, logger)).toBe(SHA256);
    expect(warn).not.toHaveBeenCalled();
  });

  it('returns null without a warning when the build had no git history', () => {
    writeFileSync(file, JSON.stringify({ commit: null }));

    expect(readBuildCommit(file, logger)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('returns null and warns when the file is missing', () => {
    expect(readBuildCommit(file, logger)).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      `Build info file ${file} not found, reporting commit null. Run pnpm build to record the commit.`,
    );
  });

  it('returns null and warns with the error when the path cannot be read', () => {
    expect(readBuildCommit(dir, logger)).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      `Error reading build info file ${dir}:`,
      expect.objectContaining({ code: 'EISDIR' }),
    );
  });

  it('returns null and warns when the file is not JSON', () => {
    writeFileSync(file, 'not json');

    expect(readBuildCommit(file, logger)).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      `Error parsing build info file ${file}:`,
      expect.any(SyntaxError),
    );
  });

  it.each([
    ['a short SHA', { commit: 'e917723' }, '"e917723"'],
    [
      'an uppercase SHA',
      { commit: SHA1.toUpperCase() },
      `"${SHA1.toUpperCase()}"`,
    ],
    ['a SHA with trailing text', { commit: `${SHA1}\n` }, `"${SHA1}\\n"`],
    ['a SHA with leading text', { commit: `x${SHA1}` }, `"x${SHA1}"`],
    ['a number', { commit: 42 }, '42'],
    ['no commit key', {}, 'undefined'],
  ])('returns null and warns when the file holds %s', (_, content, shown) => {
    writeFileSync(file, JSON.stringify(content));

    expect(readBuildCommit(file, logger)).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      `Build info file ${file} has no commit SHA, reporting commit null: ${shown}`,
    );
  });

  it.each([
    ['null', null],
    ['a string', '"x"'],
  ])(
    'returns null and warns when the file holds %s instead of an object',
    (_, json) => {
      writeFileSync(file, String(json));

      expect(readBuildCommit(file, logger)).toBeNull();
      expect(warn).toHaveBeenCalledWith(
        `Build info file ${file} has no commit SHA, reporting commit null: undefined`,
      );
    },
  );
});

describe('BuildInfoService', () => {
  it('reads dist/build-info.json from next to the compiled src folder', () => {
    expect(BUILD_INFO_FILE).toBe(resolve(__dirname, '..', 'build-info.json'));
  });

  it('returns null outside a build and reads the file only once', () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const service = new BuildInfoService();

    expect(service.getCommit()).toBeNull();
    expect(service.getCommit()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      `Build info file ${BUILD_INFO_FILE} not found, reporting commit null. Run pnpm build to record the commit.`,
    );
  });
});
