import {
  ChunkSummaryFailed,
  FullContextSummaryFailed,
  SynthesisFailed,
} from '../errors/transcript-chunking.errors';
import { estimateChatTokens } from '../../shared/helpers/token-estimation';
import { TranscriptChunkingService } from './transcript-chunking.service';
import { makeChunkingService, rejectionOf } from './test-helpers';

describe('TranscriptChunkingService.processTranscript', () => {
  let service: TranscriptChunkingService;
  let aiService: ReturnType<typeof makeChunkingService>['aiService'];
  let configService: ReturnType<typeof makeChunkingService>['configService'];

  const transcriptionId = 'test-transcription-id';
  const jobId = 'test-job-id';
  const channelId = 'test-channel-id';
  const providerError = new Error('429 Rate limit reached for requests');

  const runProcess = (text: string, customPrompt?: string) =>
    service.processTranscript(
      text,
      transcriptionId,
      jobId,
      channelId,
      customPrompt,
    );

  const chatPrompts = () =>
    aiService.callChatOrThrow.mock.calls.map((c) => c[0]);

  // The JSON lines console.log printed for one event, parsed.
  const loggedEvents = (log: jest.SpyInstance, event: string) =>
    log.mock.calls
      .map(([line]) => JSON.parse(String(line)) as { event: string })
      .filter((entry) => entry.event === event);

  beforeEach(() => {
    ({ service, aiService, configService } = makeChunkingService());
  });

  describe('full-context mode', () => {
    const shortText = 'This is a short transcript.';

    beforeEach(() => {
      configService.getProcessingModeForChannel.mockReturnValue('full-context');
    });

    it('summarises the transcript in one chat call', async () => {
      aiService.callChatOrThrow.mockResolvedValue('Full context summary');

      const result = await runProcess(shortText);

      expect(result).toBe('Full context summary');
      expect(aiService.callChatOrThrow).toHaveBeenCalledTimes(1);
      expect(configService.getProcessingModeForChannel).toHaveBeenCalledWith(
        channelId,
      );
    });

    it('logs the start of full-context mode', async () => {
      const log = jest.spyOn(console, 'log').mockImplementation();
      aiService.callChatOrThrow.mockResolvedValue('Summary');

      await runProcess(shortText);

      expect(loggedEvents(log, 'transcript_full_context_start')).toStrictEqual([
        {
          event: 'transcript_full_context_start',
          transcriptionId,
          processingMode: 'full-context',
        },
      ]);
      log.mockRestore();
    });

    it('applies custom prompt in full-context mode', async () => {
      aiService.callChatOrThrow.mockResolvedValue('Summary');

      await runProcess(shortText, 'Custom instructions');

      expect(chatPrompts()[0]).toContain(
        'Additional instructions: Custom instructions',
      );
    });

    it('inserts transcript text containing $ replacement patterns literally', async () => {
      aiService.callChatOrThrow.mockResolvedValue('Summary');

      await runProcess("costs $$5, $& and $' too");

      expect(chatPrompts()[0]).toContain(
        "Transcription:\ncosts $$5, $& and $' too\n",
      );
    });

    it('rejects with FullContextSummaryFailed carrying the provider error', async () => {
      aiService.callChatOrThrow.mockRejectedValue(providerError);

      const error = await rejectionOf(runProcess(shortText));

      expect(error).toBeInstanceOf(FullContextSummaryFailed);
      expect(error).toMatchObject({ transcriptionId, jobId });
      expect((error as FullContextSummaryFailed).cause).toBe(providerError);
      expect((error as Error).message).toBe(
        `Full-context processing failed for transcription ${transcriptionId}: 429 Rate limit reached for requests`,
      );
    });

    it('rejects with FullContextSummaryFailed on an empty response', async () => {
      aiService.callChatOrThrow.mockResolvedValue('');

      const error = await rejectionOf(runProcess(shortText));

      expect(error).toBeInstanceOf(FullContextSummaryFailed);
      expect((error as FullContextSummaryFailed).cause).toBeUndefined();
      expect((error as Error).message).toBe(
        `Full-context processing failed for transcription ${transcriptionId}: empty response`,
      );
    });
  });

  describe('chunked mode', () => {
    const validStructureJson = JSON.stringify({
      sections: [{ title: 'Opening', startPhrase: 'Start' }],
      keyThemes: ['theme1'],
      crossReferences: [{ from: 0, to: 0, description: 'Callback to intro' }],
    });
    const longText = Array.from(
      { length: 40 },
      (_, i) => `This is sentence number ${i}.`,
    ).join(' ');
    let chunkCount: number;

    beforeEach(() => {
      configService.getYoutubeTranscriptionsChunkingConfig.mockReturnValue({
        maxTranscriptionTokens: 100,
        transcriptionChunkSize: 100,
        transcriptionChunkOverlap: 10,
      });
      chunkCount = service.splitIntoChunks(longText).length;
    });

    const chunkSummaries = () =>
      Array.from({ length: chunkCount }, (_, i) => `Chunk ${i + 1} summary`);

    const answerStructuredRun = () => {
      aiService.callChatOrThrow.mockResolvedValueOnce(validStructureJson);
      for (const summary of chunkSummaries()) {
        aiService.callChatOrThrow.mockResolvedValueOnce(summary);
      }
      aiService.callChatOrThrow.mockResolvedValueOnce('Final summary');
    };

    // Each Date.now() call returns 250 ms after the previous one.
    const tickDateNow = () => {
      let now = 0;
      return jest.spyOn(Date, 'now').mockImplementation(() => (now += 250));
    };

    it('splits the transcript into more than one chunk', () => {
      expect(chunkCount).toBeGreaterThan(1);
    });

    it('extracts structure, summarises each chunk and synthesises', async () => {
      answerStructuredRun();

      const result = await runProcess(longText);

      expect(result).toBe('Final summary');
      expect(aiService.callChatOrThrow).toHaveBeenCalledTimes(chunkCount + 2);
      const prompts = chatPrompts();
      expect(prompts[1]).toContain(
        `section 1 of ${chunkCount} from a YouTube video`,
      );
      expect(prompts[1]).toContain('Callback to intro');
      expect(prompts[2]).toContain(
        '## Cross-References to This Section\nNone\n',
      );
      expect(prompts[chunkCount + 1]).toContain(
        '## Section 1\nChunk 1 summary',
      );
    });

    it('logs each summarised chunk with its index, token count and processing time', async () => {
      const log = jest.spyOn(console, 'log').mockImplementation();
      const dateNow = tickDateNow();
      answerStructuredRun();
      const chunks = service.splitIntoChunks(longText);

      await runProcess(longText);

      expect(loggedEvents(log, 'transcript_chunk_processed')).toStrictEqual(
        chunks.map((chunk, i) => ({
          event: 'transcript_chunk_processed',
          transcriptionId,
          chunkIndex: i,
          chunkTokens: chunk.tokenCount,
          processingTimeMs: 250,
        })),
      );
      dateNow.mockRestore();
      log.mockRestore();
    });

    it('logs the start of chunked mode with the estimated token count', async () => {
      const log = jest.spyOn(console, 'log').mockImplementation();
      answerStructuredRun();

      await runProcess(longText);

      expect(loggedEvents(log, 'transcript_chunking_start')).toStrictEqual([
        {
          event: 'transcript_chunking_start',
          transcriptionId,
          processingMode: 'chunked',
          estimatedTokens: estimateChatTokens(longText),
        },
      ]);
      log.mockRestore();
    });

    it('logs the extracted structure, the chunks and completion', async () => {
      const log = jest.spyOn(console, 'log').mockImplementation();
      answerStructuredRun();
      const chunks = service.splitIntoChunks(longText);

      await runProcess(longText);

      expect(loggedEvents(log, 'transcript_structure_extracted')).toStrictEqual(
        [
          {
            event: 'transcript_structure_extracted',
            transcriptionId,
            sectionsCount: 1,
            keyThemesCount: 1,
          },
        ],
      );
      expect(loggedEvents(log, 'transcript_chunks_created')).toStrictEqual([
        {
          event: 'transcript_chunks_created',
          transcriptionId,
          chunkCount,
          chunkSizes: chunks.map((c) => c.tokenCount),
        },
      ]);
      expect(loggedEvents(log, 'transcript_chunking_complete')).toStrictEqual([
        { event: 'transcript_chunking_complete', transcriptionId, chunkCount },
      ]);
      log.mockRestore();
    });

    it('fills each chunk prompt with its position, the structure and its cross-references', async () => {
      aiService.callChatOrThrow.mockResolvedValueOnce(
        JSON.stringify({
          sections: [
            { title: 'Opening', startPhrase: 'a' },
            { title: 'Closing', startPhrase: 'b' },
          ],
          keyThemes: ['markets', 'rates'],
          crossReferences: [
            { from: 0, to: 2, description: 'Spans the start' },
            { from: 2, to: 0, description: 'Points back' },
            { from: 9, to: 9, description: 'Elsewhere' },
          ],
        }),
      );
      aiService.callChatOrThrow.mockResolvedValue('Summary');
      const chunks = service.splitIntoChunks(longText);

      await runProcess(longText);

      expect(chunkCount).toBe(3);
      const prompts = chatPrompts().slice(1, chunkCount + 1);
      const refsOf = (prompt: string) =>
        prompt
          .split('## Cross-References to This Section\n')[1]
          .split("\n\n## This Section's Content")[0];
      expect(prompts.map(refsOf)).toStrictEqual([
        'Spans the start\nPoints back',
        'Spans the start',
        'Spans the start\nPoints back',
      ]);
      expect(prompts[1]).toContain(
        `section 2 of ${chunkCount} from a YouTube video.\n\n## Video Context\nKey themes: markets, rates\nVideo structure: 1. Opening\n2. Closing\n`,
      );
      expect(prompts[1]).toContain(
        `## This Section's Content\n${chunks[1].text}\n`,
      );
    });

    it('applies custom prompt to chunk summaries and synthesis', async () => {
      answerStructuredRun();

      await runProcess(longText, 'Focus on key points');

      const prompts = chatPrompts();
      for (const prompt of prompts.slice(1)) {
        expect(prompt).toContain(
          'Additional instructions: Focus on key points',
        );
      }
    });

    it('rejects with the chunk tag and the provider error as cause, summarising no later chunk', async () => {
      aiService.callChatOrThrow
        .mockResolvedValueOnce(validStructureJson)
        .mockResolvedValueOnce('Chunk 1 summary')
        .mockRejectedValueOnce(providerError);

      const error = await rejectionOf(runProcess(longText));

      expect(error).toBeInstanceOf(ChunkSummaryFailed);
      expect(error).toMatchObject({ transcriptionId, jobId, chunkNumber: 2 });
      expect((error as ChunkSummaryFailed).cause).toBe(providerError);
      expect((error as Error).message).toBe(
        `Chunk 2 processing failed for transcription ${transcriptionId}: 429 Rate limit reached for requests`,
      );
      expect(aiService.callChatOrThrow).toHaveBeenCalledTimes(3);
    });

    it('summarises every chunk again when the same job runs a second time', async () => {
      aiService.callChatOrThrow
        .mockResolvedValueOnce(validStructureJson)
        .mockResolvedValueOnce('Chunk 1 summary')
        .mockRejectedValueOnce(providerError);
      await rejectionOf(runProcess(longText));
      aiService.callChatOrThrow.mockClear();
      answerStructuredRun();

      const result = await runProcess(longText);

      expect(result).toBe('Final summary');
      expect(aiService.callChatOrThrow).toHaveBeenCalledTimes(chunkCount + 2);
      const chunks = service.splitIntoChunks(longText);
      expect(chatPrompts()[1]).toContain(
        `## This Section's Content\n${chunks[0].text}\n`,
      );
    });

    it('synthesises only the summaries of its own run when the same job runs a second time', async () => {
      aiService.callChatOrThrow
        .mockResolvedValueOnce(validStructureJson)
        .mockResolvedValueOnce('Stale summary')
        .mockRejectedValueOnce(providerError);
      await rejectionOf(runProcess(longText));
      aiService.callChatOrThrow.mockClear();
      answerStructuredRun();

      await runProcess(longText);

      const synthesisPrompt = chatPrompts()[chunkCount + 1];
      expect(synthesisPrompt).toContain('## Section 1\nChunk 1 summary');
      expect(synthesisPrompt).not.toContain('Stale summary');
    });

    it('rejects with the chunk tag on an empty chunk summary', async () => {
      aiService.callChatOrThrow
        .mockResolvedValueOnce(validStructureJson)
        .mockResolvedValueOnce('');

      const error = await rejectionOf(runProcess(longText));

      expect(error).toBeInstanceOf(ChunkSummaryFailed);
      expect((error as ChunkSummaryFailed).cause).toBeUndefined();
      expect((error as Error).message).toBe(
        `Chunk 1 processing failed for transcription ${transcriptionId}: empty response`,
      );
    });

    it('rejects with SynthesisFailed without falling back', async () => {
      aiService.callChatOrThrow.mockResolvedValueOnce(validStructureJson);
      for (const summary of chunkSummaries()) {
        aiService.callChatOrThrow.mockResolvedValueOnce(summary);
      }
      aiService.callChatOrThrow.mockRejectedValueOnce(providerError);

      const error = await rejectionOf(runProcess(longText));

      expect(error).toBeInstanceOf(SynthesisFailed);
      expect((error as SynthesisFailed).cause).toBe(providerError);
      expect(aiService.callChatOrThrow).toHaveBeenCalledTimes(chunkCount + 2);
    });

    it('rejects with the original error when a step throws after structure extraction, without falling back', async () => {
      const bug = new TypeError('Cannot read properties of undefined');
      aiService.callChatOrThrow.mockResolvedValueOnce(validStructureJson);
      configService.getYoutubeTranscriptionsChunkingConfig.mockImplementation(
        () => {
          throw bug;
        },
      );

      await expect(runProcess(longText)).rejects.toBe(bug);
      expect(aiService.callChatOrThrow).toHaveBeenCalledTimes(1);
    });

    describe('simple chunking fallback', () => {
      const answerFallbackRun = () => {
        for (const summary of chunkSummaries()) {
          aiService.callChatOrThrow.mockResolvedValueOnce(summary);
        }
        aiService.callChatOrThrow.mockResolvedValueOnce('Fallback summary');
      };

      it('falls back when the structure extraction call fails', async () => {
        aiService.callChatOrThrow.mockRejectedValueOnce(providerError);
        answerFallbackRun();

        const result = await runProcess(longText);

        expect(result).toBe('Fallback summary');
        const prompts = chatPrompts();
        expect(prompts).toHaveLength(chunkCount + 2);
        expect(prompts[1]).toContain(
          `You are summarizing a section of a YouTube video transcript.\n\nTranscript section:\n${service.splitIntoChunks(longText)[0].text}\n`,
        );
        expect(prompts[chunkCount + 1]).toContain(
          'Key Themes: \nSections:\n\n',
        );
      });

      it('logs each fallback chunk under the simple chunking events', async () => {
        const log = jest.spyOn(console, 'log').mockImplementation();
        const dateNow = tickDateNow();
        aiService.callChatOrThrow.mockRejectedValueOnce(providerError);
        answerFallbackRun();
        const chunks = service.splitIntoChunks(longText);

        await runProcess(longText);

        expect(
          loggedEvents(log, 'transcript_simple_chunking_start'),
        ).toStrictEqual([
          {
            event: 'transcript_simple_chunking_start',
            transcriptionId,
            chunkCount,
          },
        ]);
        expect(
          loggedEvents(log, 'transcript_simple_chunk_processed'),
        ).toStrictEqual(
          chunks.map((chunk, i) => ({
            event: 'transcript_simple_chunk_processed',
            transcriptionId,
            chunkIndex: i,
            chunkTokens: chunk.tokenCount,
            processingTimeMs: 250,
          })),
        );
        dateNow.mockRestore();
        log.mockRestore();
      });

      it('falls back when the structure reply is not valid JSON', async () => {
        aiService.callChatOrThrow.mockResolvedValueOnce('no structure here');
        answerFallbackRun();

        const result = await runProcess(longText);

        expect(result).toBe('Fallback summary');
      });

      it('logs why structure extraction failed', async () => {
        const consoleError = jest.spyOn(console, 'error').mockImplementation();
        aiService.callChatOrThrow.mockRejectedValueOnce(providerError);
        answerFallbackRun();

        await runProcess(longText);

        expect(consoleError).toHaveBeenCalledWith(
          JSON.stringify({
            event: 'transcript_structure_extraction_failed',
            transcriptionId,
            reason: `Structure extraction failed for transcription ${transcriptionId}: Structure extraction call failed: 429 Rate limit reached for requests`,
          }),
        );
        consoleError.mockRestore();
      });

      it('applies custom prompt to fallback chunks and synthesis', async () => {
        aiService.callChatOrThrow.mockRejectedValueOnce(providerError);
        answerFallbackRun();

        await runProcess(longText, 'Focus on key points');

        for (const prompt of chatPrompts().slice(1)) {
          expect(prompt).toContain(
            'Additional instructions: Focus on key points',
          );
        }
      });

      it('rejects with the chunk tag when a fallback chunk fails', async () => {
        aiService.callChatOrThrow
          .mockRejectedValueOnce(new Error('structure call failed'))
          .mockResolvedValueOnce('Chunk 1 summary')
          .mockRejectedValueOnce(providerError);

        const error = await rejectionOf(runProcess(longText));

        expect(error).toBeInstanceOf(ChunkSummaryFailed);
        expect(error).toMatchObject({ chunkNumber: 2 });
        expect((error as ChunkSummaryFailed).cause).toBe(providerError);
        // Structure, chunk 1, then the failed chunk 2: nothing after it.
        expect(aiService.callChatOrThrow).toHaveBeenCalledTimes(3);
      });
    });
  });
});
