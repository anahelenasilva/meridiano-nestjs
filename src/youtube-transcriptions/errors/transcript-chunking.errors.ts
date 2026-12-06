import { Data } from 'effect';

const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

/**
 * The only failure that sends chunked mode to simple chunking. `cause` is the
 * provider error when the chat call rejected, absent when the reply was empty
 * or not a usable structure.
 */
export class StructureExtractionFailed extends Data.TaggedError(
  'StructureExtractionFailed',
)<{
  readonly transcriptionId: string;
  readonly reason: string;
  readonly rawOutput?: string;
  readonly cause?: unknown;
}> {
  override get message() {
    const detail = this.cause === undefined ? '' : `: ${messageOf(this.cause)}`;
    return `Structure extraction failed for transcription ${this.transcriptionId}: ${this.reason}${detail}`;
  }
}

/** `cause` is absent when the provider returned an empty summary. */
export class ChunkSummaryFailed extends Data.TaggedError('ChunkSummaryFailed')<{
  readonly transcriptionId: string;
  readonly jobId: string;
  readonly chunkNumber: number;
  readonly cause?: unknown;
}> {
  override get message() {
    const reason =
      this.cause === undefined ? 'empty response' : messageOf(this.cause);
    return `Chunk ${this.chunkNumber} processing failed for transcription ${this.transcriptionId}: ${reason}`;
  }
}

/** `cause` is absent when the provider returned an empty synthesis. */
export class SynthesisFailed extends Data.TaggedError('SynthesisFailed')<{
  readonly transcriptionId: string;
  readonly jobId: string;
  readonly cause?: unknown;
}> {
  override get message() {
    const reason =
      this.cause === undefined ? 'empty response' : messageOf(this.cause);
    return `Synthesis failed for transcription ${this.transcriptionId}: ${reason}`;
  }
}

/** `cause` is absent when the provider returned an empty summary. */
export class FullContextSummaryFailed extends Data.TaggedError(
  'FullContextSummaryFailed',
)<{
  readonly transcriptionId: string;
  readonly jobId: string;
  readonly cause?: unknown;
}> {
  override get message() {
    const reason =
      this.cause === undefined ? 'empty response' : messageOf(this.cause);
    return `Full-context processing failed for transcription ${this.transcriptionId}: ${reason}`;
  }
}

export type ChunkStorageOperation = 'store' | 'clear';

/** Redis rejected a write of the intermediate chunk summaries. */
export class ChunkStorageFailed extends Data.TaggedError('ChunkStorageFailed')<{
  readonly transcriptionId: string;
  readonly jobId: string;
  readonly operation: ChunkStorageOperation;
  readonly cause: unknown;
}> {
  override get message() {
    return `Failed to ${this.operation} chunk summaries for transcription ${this.transcriptionId}: ${messageOf(this.cause)}`;
  }
}

/** What `processTranscript` rejects with once simple chunking has taken over. */
export type TranscriptChunkingFailure =
  | FullContextSummaryFailed
  | ChunkSummaryFailed
  | SynthesisFailed
  | ChunkStorageFailed;
