import { RedisService } from '@libs/redis';
import { Injectable } from '@nestjs/common';
import { Effect } from 'effect';
import { AiService } from '../../ai/ai.service';
import { runPromiseOrThrow } from '../../ai/run-effect';
import { ProcessingMode } from '../../config/config.entity';
import { ConfigService } from '../../config/config.service';
import {
  chunkSummaryPrompt,
  chunkSummaryWithStructurePrompt,
  structureExtractionPrompt,
  synthesisWithStructurePrompt,
  transcriptionSummaryPrompt,
} from '../../config/prompts';
import { buildFinalPrompt } from '../../shared/helpers/build-final-prompt';
import { fillPromptTemplate } from '../../shared/helpers/fill-prompt-template';
import {
  estimateChatTokens,
  truncateToChatTokens,
} from '../../shared/helpers/token-estimation';
import {
  ChunkStorageFailed,
  ChunkStorageOperation,
  ChunkSummaryFailed,
  FullContextSummaryFailed,
  StructureExtractionFailed,
  SynthesisFailed,
  TranscriptChunkingFailure,
} from '../errors/transcript-chunking.errors';

export type VideoStructure = {
  sections: Array<{
    title: string;
    startPhrase: string;
  }>;
  keyThemes: string[];
  crossReferences: Array<{
    from: number;
    to: number;
    description: string;
  }>;
};

export type TranscriptChunk = {
  text: string;
  tokenCount: number;
  startIndex: number;
};

const sectionsOverviewOf = (structure: VideoStructure): string =>
  structure.sections.map((s, i) => `${i + 1}. ${s.title}`).join('\n');

const REDIS_KEY_PREFIX = 'transcript:chunk';
const REDIS_TTL_SECONDS = 24 * 60 * 60; // 24 hours

@Injectable()
export class TranscriptChunkingService {
  constructor(
    private readonly configService: ConfigService,
    private readonly aiService: AiService,
    private readonly redisService: RedisService,
  ) {}

  needsChunking(transcriptText: string): boolean {
    const config = this.configService.getYoutubeTranscriptionsChunkingConfig();
    const tokenCount = estimateChatTokens(transcriptText);
    return tokenCount > config.maxTranscriptionTokens;
  }

  getProcessingMode(channelId: string): ProcessingMode {
    return this.configService.getProcessingModeForChannel(channelId);
  }

  extractStructure(
    transcriptText: string,
    transcriptionId: string,
  ): Effect.Effect<VideoStructure, StructureExtractionFailed> {
    return Effect.gen(this, function* () {
      // Structure extraction only needs themes and section markers, so a
      // truncated transcript keeps the call inside the provider's limits.
      const truncatedText = truncateToChatTokens(transcriptText, 50000);

      const prompt = fillPromptTemplate(structureExtractionPrompt, {
        article_content: truncatedText,
      });

      const response = yield* this.chat(
        prompt,
        (cause) =>
          new StructureExtractionFailed({
            transcriptionId,
            reason:
              cause === undefined
                ? 'Structure extraction returned empty response'
                : 'Structure extraction call failed',
            cause,
          }),
      );

      return yield* this.parseStructure(response, transcriptionId);
    });
  }

  private parseStructure(
    response: string,
    transcriptionId: string,
  ): Effect.Effect<VideoStructure, StructureExtractionFailed> {
    const failed = (reason: string, cause?: unknown) =>
      new StructureExtractionFailed({
        transcriptionId,
        reason,
        rawOutput: response,
        cause,
      });

    const jsonMatch = response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return Effect.fail(failed('No JSON object found in response'));
    }

    return Effect.try({
      try: () => JSON.parse(jsonMatch[0]) as Partial<VideoStructure> | null,
      catch: (cause) => failed('Failed to parse structure JSON', cause),
    }).pipe(
      Effect.filterOrFail(
        (parsed) => Array.isArray(parsed?.sections),
        () => failed('Invalid structure: missing or invalid sections array'),
      ),
      Effect.map((parsed) => ({
        sections: parsed?.sections ?? [],
        keyThemes: parsed?.keyThemes ?? [],
        crossReferences: parsed?.crossReferences ?? [],
      })),
    );
  }

  splitIntoChunks(transcriptText: string): TranscriptChunk[] {
    const config = this.configService.getYoutubeTranscriptionsChunkingConfig();
    const chunkSize = config.transcriptionChunkSize;
    const overlap = config.transcriptionChunkOverlap;

    const normalizedText = transcriptText.trim().replace(/\s+/g, ' ');
    if (!normalizedText) {
      return [];
    }

    const totalTokens = estimateChatTokens(normalizedText);
    if (totalTokens <= chunkSize) {
      return [
        {
          text: normalizedText,
          tokenCount: totalTokens,
          startIndex: 0,
        },
      ];
    }

    const sentences = normalizedText.split(/(?<=[.!?])\s+/);
    const chunks: TranscriptChunk[] = [];
    let currentChunk = '';
    let currentTokens = 0;
    let startIndex = 0;

    for (const sentence of sentences) {
      const sentenceTokens = estimateChatTokens(sentence);
      const candidate = currentChunk ? `${currentChunk} ${sentence}` : sentence;
      const candidateTokens = estimateChatTokens(candidate);

      if (candidateTokens <= chunkSize) {
        currentChunk = candidate;
        currentTokens = candidateTokens;
        continue;
      }

      if (currentChunk) {
        chunks.push({
          text: currentChunk,
          tokenCount: currentTokens,
          startIndex,
        });

        // Add overlap from the end of the previous chunk
        const overlapText = this.getOverlapText(currentChunk, overlap);
        currentChunk = overlapText ? `${overlapText} ${sentence}` : sentence;
        currentTokens = estimateChatTokens(currentChunk);
        startIndex = chunks.length;
      } else {
        // Single sentence exceeds chunk size, use it anyway
        currentChunk = sentence;
        currentTokens = sentenceTokens;
        startIndex = chunks.length;
      }
    }

    if (currentChunk) {
      chunks.push({
        text: currentChunk,
        tokenCount: currentTokens,
        startIndex,
      });
    }

    return chunks;
  }

  private getOverlapText(text: string, overlapTokens: number): string {
    const tokens = estimateChatTokens(text);
    if (tokens <= overlapTokens) {
      return text;
    }

    // Approximate character position for overlap
    const charsPerToken = text.length / tokens;
    const overlapChars = Math.floor(overlapTokens * charsPerToken);

    // Find sentence boundary near the overlap point
    const startPos = Math.max(0, text.length - overlapChars);
    const substring = text.substring(startPos);
    const sentenceStart = substring.indexOf('. ');

    if (sentenceStart !== -1) {
      return substring.substring(sentenceStart + 2);
    }

    return substring;
  }

  private getRedisKey(transcriptionId: string, jobId: string): string {
    return `${REDIS_KEY_PREFIX}:${transcriptionId}:${jobId}`;
  }

  storeChunkSummaries(
    transcriptionId: string,
    jobId: string,
    summaries: string[],
  ): Effect.Effect<void, ChunkStorageFailed> {
    return this.writeChunkSummaries(transcriptionId, jobId, 'store', (key) =>
      this.redisService
        .getClient()
        .setex(key, REDIS_TTL_SECONDS, JSON.stringify(summaries)),
    );
  }

  /**
   * Runs after synthesis, so it never fails: a failed delete is logged and the
   * key expires on its own, instead of a retry repeating every chat call.
   */
  clearChunkSummaries(
    transcriptionId: string,
    jobId: string,
  ): Effect.Effect<void> {
    return this.writeChunkSummaries(transcriptionId, jobId, 'clear', (key) =>
      this.redisService.getClient().del(key),
    ).pipe(
      Effect.catchTag('ChunkStorageFailed', (error) =>
        Effect.sync(() =>
          console.error(
            JSON.stringify({
              event: 'transcript_chunk_summaries_clear_failed',
              transcriptionId,
              jobId,
              reason: error.message,
            }),
          ),
        ),
      ),
    );
  }

  private writeChunkSummaries(
    transcriptionId: string,
    jobId: string,
    operation: ChunkStorageOperation,
    write: (key: string) => Promise<unknown>,
  ): Effect.Effect<void, ChunkStorageFailed> {
    return Effect.tryPromise({
      try: () => write(this.getRedisKey(transcriptionId, jobId)),
      catch: (cause) =>
        new ChunkStorageFailed({ transcriptionId, jobId, operation, cause }),
    }).pipe(Effect.asVoid);
  }

  async getStoredChunkSummaries(
    transcriptionId: string,
    jobId: string,
  ): Promise<string[] | null> {
    const key = this.getRedisKey(transcriptionId, jobId);
    const client = this.redisService.getClient();
    const data = await client.get(key);

    if (!data) {
      return null;
    }

    try {
      return JSON.parse(data) as string[];
    } catch {
      return null;
    }
  }

  synthesizeSummaries(
    summaries: string[],
    structure: VideoStructure,
    transcriptionId: string,
    jobId: string,
    customPrompt?: string | null,
  ): Effect.Effect<string, SynthesisFailed> {
    return Effect.suspend(() => {
      const sectionsOverview = sectionsOverviewOf(structure);

      const videoStructure = `Key Themes: ${structure.keyThemes.join(', ')}\nSections:\n${sectionsOverview}`;

      const chunkSummaries = summaries
        .map((s, i) => `## Section ${i + 1}\n${s}`)
        .join('\n\n');

      const basePrompt = fillPromptTemplate(synthesisWithStructurePrompt, {
        video_structure: videoStructure,
        chunk_summaries: chunkSummaries,
      });

      return this.chat(
        buildFinalPrompt(basePrompt, customPrompt),
        (cause) => new SynthesisFailed({ transcriptionId, jobId, cause }),
      );
    });
  }

  /**
   * Runs the program at the BullMQ boundary, so any failure still rejects with
   * its tagged error and the worker retries the job.
   */
  processTranscript(
    transcriptText: string,
    transcriptionId: string,
    jobId: string,
    channelId: string,
    customPrompt?: string | null,
  ): Promise<string> {
    return runPromiseOrThrow(
      Effect.suspend((): Effect.Effect<string, TranscriptChunkingFailure> => {
        const processingMode = this.getProcessingMode(channelId);
        if (processingMode === 'full-context') {
          return this.processFullContext(
            transcriptText,
            transcriptionId,
            jobId,
            customPrompt,
          );
        }
        return this.processStructureAware(
          transcriptText,
          transcriptionId,
          jobId,
          customPrompt,
        ).pipe(
          // Only a failed structure extraction falls back: any later failure
          // happens after chunks were summarised, and simple chunking would
          // summarise every chunk again.
          Effect.catchTag('StructureExtractionFailed', (error) => {
            console.error(
              JSON.stringify({
                event: 'transcript_structure_extraction_failed',
                transcriptionId,
                reason: error.message,
              }),
            );
            return this.processSimpleChunked(
              transcriptText,
              transcriptionId,
              jobId,
              customPrompt,
            );
          }),
        );
      }),
    );
  }

  private processFullContext(
    transcriptText: string,
    transcriptionId: string,
    jobId: string,
    customPrompt?: string | null,
  ): Effect.Effect<string, FullContextSummaryFailed> {
    return Effect.suspend(() => {
      console.log(
        JSON.stringify({
          event: 'transcript_full_context_start',
          transcriptionId,
          processingMode: 'full-context',
        }),
      );

      const truncatedText = truncateToChatTokens(transcriptText, 120000);
      const basePrompt = fillPromptTemplate(transcriptionSummaryPrompt, {
        article_content: truncatedText,
      });

      return this.chat(
        buildFinalPrompt(basePrompt, customPrompt),
        (cause) =>
          new FullContextSummaryFailed({ transcriptionId, jobId, cause }),
      );
    });
  }

  private processStructureAware(
    transcriptText: string,
    transcriptionId: string,
    jobId: string,
    customPrompt?: string | null,
  ): Effect.Effect<
    string,
    | StructureExtractionFailed
    | ChunkSummaryFailed
    | ChunkStorageFailed
    | SynthesisFailed
  > {
    return Effect.gen(this, function* () {
      console.log(
        JSON.stringify({
          event: 'transcript_chunking_start',
          transcriptionId,
          processingMode: 'chunked',
          estimatedTokens: estimateChatTokens(transcriptText),
        }),
      );

      const structure = yield* this.extractStructure(
        transcriptText,
        transcriptionId,
      );

      console.log(
        JSON.stringify({
          event: 'transcript_structure_extracted',
          transcriptionId,
          sectionsCount: structure.sections.length,
          keyThemesCount: structure.keyThemes.length,
        }),
      );

      const chunks = this.splitIntoChunks(transcriptText);

      console.log(
        JSON.stringify({
          event: 'transcript_chunks_created',
          transcriptionId,
          chunkCount: chunks.length,
          chunkSizes: chunks.map((c) => c.tokenCount),
        }),
      );

      const sectionsOverview = sectionsOverviewOf(structure);

      const summaries = yield* this.summariseChunks(
        chunks,
        transcriptionId,
        jobId,
        'transcript_chunk_processed',
        (chunk, i) => {
          const relevantCrossRefs = structure.crossReferences
            .filter(
              (cr) =>
                cr.from === i || cr.to === i || (cr.from <= i && cr.to >= i),
            )
            .map((cr) => cr.description)
            .join('\n');

          const baseChunkPrompt = fillPromptTemplate(
            chunkSummaryWithStructurePrompt,
            {
              section_number: String(i + 1),
              total_sections: String(chunks.length),
              key_themes: structure.keyThemes.join(', '),
              sections_overview: sectionsOverview,
              cross_references: relevantCrossRefs || 'None',
              chunk_content: chunk.text,
            },
          );
          return buildFinalPrompt(baseChunkPrompt, customPrompt);
        },
      );

      yield* this.storeChunkSummaries(transcriptionId, jobId, summaries);

      const finalSummary = yield* this.synthesizeSummaries(
        summaries,
        structure,
        transcriptionId,
        jobId,
        customPrompt,
      );

      yield* this.clearChunkSummaries(transcriptionId, jobId);

      console.log(
        JSON.stringify({
          event: 'transcript_chunking_complete',
          transcriptionId,
          chunkCount: chunks.length,
        }),
      );

      return finalSummary;
    });
  }

  private processSimpleChunked(
    transcriptText: string,
    transcriptionId: string,
    jobId: string,
    customPrompt?: string | null,
  ): Effect.Effect<string, ChunkSummaryFailed | SynthesisFailed> {
    return Effect.gen(this, function* () {
      const chunks = this.splitIntoChunks(transcriptText);

      console.log(
        JSON.stringify({
          event: 'transcript_simple_chunking_start',
          transcriptionId,
          chunkCount: chunks.length,
        }),
      );

      const summaries = yield* this.summariseChunks(
        chunks,
        transcriptionId,
        jobId,
        'transcript_simple_chunk_processed',
        (chunk) =>
          buildFinalPrompt(
            fillPromptTemplate(chunkSummaryPrompt, {
              chunk_content: chunk.text,
            }),
            customPrompt,
          ),
      );

      const result = yield* this.synthesizeSummaries(
        summaries,
        { sections: [], keyThemes: [], crossReferences: [] },
        transcriptionId,
        jobId,
        customPrompt,
      );

      yield* this.clearChunkSummaries(transcriptionId, jobId);

      return result;
    });
  }

  /**
   * Summarises the chunks one at a time. When a chunk fails, the summaries
   * finished so far are stored for a retry before the chunk's error surfaces.
   */
  private summariseChunks(
    chunks: TranscriptChunk[],
    transcriptionId: string,
    jobId: string,
    event: string,
    promptFor: (chunk: TranscriptChunk, index: number) => string,
  ): Effect.Effect<string[], ChunkSummaryFailed> {
    // Built per run, so a re-run never stores another run's summaries.
    return Effect.suspend(() => {
      const done: string[] = [];
      return Effect.forEach(chunks, (chunk, i) =>
        Effect.gen(this, function* () {
          const startTime = Date.now();
          const summary = yield* this.chat(
            promptFor(chunk, i),
            (cause) =>
              new ChunkSummaryFailed({
                transcriptionId,
                jobId,
                chunkNumber: i + 1,
                cause,
              }),
          );
          done.push(summary);

          console.log(
            JSON.stringify({
              event,
              transcriptionId,
              chunkIndex: i,
              chunkTokens: chunk.tokenCount,
              processingTimeMs: Date.now() - startTime,
            }),
          );
          return summary;
        }),
      ).pipe(
        Effect.tapError(() =>
          this.storeChunkSummaries(transcriptionId, jobId, done).pipe(
            // The chunk's provider error is the one worth reporting, so a
            // failed partial write is logged rather than replacing it.
            Effect.catchTag('ChunkStorageFailed', (error) =>
              Effect.sync(() =>
                console.error(
                  JSON.stringify({
                    event: 'transcript_partial_summaries_store_failed',
                    transcriptionId,
                    jobId,
                    reason: error.message,
                  }),
                ),
              ),
            ),
          ),
        ),
      );
    });
  }

  /**
   * `callChatOrThrow`, not `callChat`: `callChat` logs and returns null on a
   * provider error, which lost the reason a job failed. `onFailure` gets the
   * provider error, or no cause when the reply is empty.
   */
  private chat<E>(
    prompt: string,
    onFailure: (cause?: unknown) => E,
  ): Effect.Effect<string, E> {
    return Effect.tryPromise({
      try: () => this.aiService.callChatOrThrow(prompt),
      catch: (cause) => onFailure(cause),
    }).pipe(
      Effect.filterOrFail(
        (response) => response.length > 0,
        () => onFailure(),
      ),
    );
  }
}
