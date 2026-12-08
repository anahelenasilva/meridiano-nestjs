import { Data } from 'effect';

const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

// A chat step without a cause got an empty reply.
const reasonOf = (cause: unknown) =>
  cause === undefined ? 'empty response' : messageOf(cause);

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
    return `Chunk ${this.chunkNumber} processing failed for transcription ${this.transcriptionId}: ${reasonOf(this.cause)}`;
  }
}

/** `cause` is absent when the provider returned an empty synthesis. */
export class SynthesisFailed extends Data.TaggedError('SynthesisFailed')<{
  readonly transcriptionId: string;
  readonly jobId: string;
  readonly cause?: unknown;
}> {
  override get message() {
    return `Synthesis failed for transcription ${this.transcriptionId}: ${reasonOf(this.cause)}`;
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
    return `Full-context processing failed for transcription ${this.transcriptionId}: ${reasonOf(this.cause)}`;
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

/**
 * What `processTranscript` rejects with: `StructureExtractionFailed` never
 * escapes, since chunked mode catches it and falls back to simple chunking.
 */
export type TranscriptChunkingFailure =
  | FullContextSummaryFailed
  | ChunkSummaryFailed
  | SynthesisFailed
  | ChunkStorageFailed;
