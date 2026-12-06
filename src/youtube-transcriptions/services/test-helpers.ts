import { DatabaseService, RunCallback } from '@libs/database';
import { mock } from 'jest-mock-extended';
import { AudioFilesCleanupService } from '../../audio-files/audio-files-cleanup.service';
import { NotesCleanupService } from '../../notes/notes-cleanup.service';
import { YoutubeTranscriptionsService } from './youtube-transcriptions.service';

// Shared setup for the youtube-transcriptions.service.*.spec.ts files.

type Callback = (err: Error | null, result?: unknown) => void;
export type FakeDbCall = jest.Mock<void, [string, unknown[], Callback]>;
export type FakeDb = { all: FakeDbCall; get: FakeDbCall };

// A driver call that answers with the given error or result and records the
// SQL and params the service sent.
export function answerWith(err: Error | null, result?: unknown): FakeDbCall {
  return jest.fn((_sql: string, _params: unknown[], cb: Callback) =>
    cb(err, result),
  );
}

// A db.run that reports the given affected-row count, or fails with err.
export function runReporting(
  changes: number | undefined,
  err: Error | null = null,
): jest.Mock<void, [string, unknown[], RunCallback]> {
  return jest.fn<void, [string, unknown[], RunCallback]>(
    (_sql, _params, cb) => {
      cb.call({ changes }, err);
    },
  );
}

// all and get answer with the same error or result, each with its own mock.
export function fakeDb(err: Error | null, result?: unknown): FakeDb {
  return { all: answerWith(err, result), get: answerWith(err, result) };
}

export function makeService(db: FakeDb): YoutubeTranscriptionsService {
  const databaseService = mock<DatabaseService>();
  databaseService.getDbConnection.mockReturnValue(db as never);
  return new YoutubeTranscriptionsService(
    databaseService,
    mock<NotesCleanupService>(),
    mock<AudioFilesCleanupService>(),
  );
}

export const collapseSql = (sql: string): string => sql.replace(/\s+/g, ' ');

// The whitespace-collapsed SQL and the params of the first call.
export const sqlOf = (call: FakeDbCall): string =>
  collapseSql(call.mock.calls[0][0]);
export const paramsOf = (call: FakeDbCall): unknown[] => call.mock.calls[0][1];
