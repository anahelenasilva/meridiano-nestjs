import { Data } from 'effect';

const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

const reasonOf = (cause: unknown) =>
  cause === undefined ? 'empty response' : messageOf(cause);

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

export class SynthesisFailed extends Data.TaggedError('SynthesisFailed')<{
  readonly transcriptionId: string;
  readonly jobId: string;
  readonly cause?: unknown;
}> {
  override get message() {
    return `Synthesis failed for transcription ${this.transcriptionId}: ${reasonOf(this.cause)}`;
  }
}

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

export type TranscriptChunkingFailure =
  | FullContextSummaryFailed
  | ChunkSummaryFailed
  | SynthesisFailed;
