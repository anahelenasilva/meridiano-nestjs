import { Effect, Either } from 'effect';
import {
  ChunkStorageFailed,
  StructureExtractionFailed,
  SynthesisFailed,
} from '../errors/transcript-chunking.errors';
import {
  TranscriptChunkingService,
  VideoStructure,
} from './transcript-chunking.service';
import { defaultChunkingConfig, makeChunkingService } from './test-helpers';

describe('TranscriptChunkingService', () => {
  let service: TranscriptChunkingService;
  let mockAiService: ReturnType<typeof makeChunkingService>['aiService'];
  let mockConfigService: ReturnType<
    typeof makeChunkingService
  >['configService'];
  let mockRedisClient: ReturnType<typeof makeChunkingService>['redisClient'];

  const transcriptionId = 'test-transcription-id';
  const jobId = 'test-job-id';
  const channelId = 'test-channel-id';

  beforeEach(() => {
    ({
      service,
      aiService: mockAiService,
      configService: mockConfigService,
      redisClient: mockRedisClient,
    } = makeChunkingService());
  });

  describe('needsChunking', () => {
    it('returns false for short transcripts', () => {
      const shortText = 'This is a short transcript.';

      const result = service.needsChunking(shortText);

      expect(result).toBe(false);
    });

    it('returns true for long transcripts exceeding maxTranscriptionTokens', () => {
      const longText = 'word '.repeat(150000);

      const result = service.needsChunking(longText);

      expect(result).toBe(true);
    });

    it('uses configured maxTranscriptionTokens threshold', () => {
      mockConfigService.getYoutubeTranscriptionsChunkingConfig.mockReturnValue({
        ...defaultChunkingConfig,
        maxTranscriptionTokens: 50000,
      });

      const mediumText = 'word '.repeat(60000);

      const result = service.needsChunking(mediumText);

      expect(result).toBe(true);
    });
  });

  describe('getProcessingMode', () => {
    it('returns chunked by default', () => {
      mockConfigService.getProcessingModeForChannel.mockReturnValue('chunked');

      const result = service.getProcessingMode(channelId);

      expect(result).toBe('chunked');
    });

    it('returns full-context for configured channels', () => {
      mockConfigService.getProcessingModeForChannel.mockReturnValue(
        'full-context',
      );

      const result = service.getProcessingMode('premium-channel-id');

      expect(result).toBe('full-context');
    });
  });

  describe('splitIntoChunks', () => {
    it('returns single chunk for text under chunk size', () => {
      const shortText = 'This is a short text. It has two sentences.';

      const chunks = service.splitIntoChunks(shortText);

      expect(chunks).toHaveLength(1);
      expect(chunks[0].text).toBe(shortText);
    });

    it('splits text at sentence boundaries', () => {
      const sentence = 'This is a sentence. ';
      const longText = sentence.repeat(10000);

      const chunks = service.splitIntoChunks(longText);

      for (const chunk of chunks) {
        expect(chunk.text.endsWith('.')).toBe(true);
      }
    });

    it('adds overlap between chunks', () => {
      const sentence = 'This is sentence number X. ';
      const sentences: string[] = [];
      for (let i = 0; i < 10000; i++) {
        sentences.push(sentence.replace('X', String(i)));
      }
      const longText = sentences.join('');

      const chunks = service.splitIntoChunks(longText);

      if (chunks.length > 1) {
        const firstChunkEnd = chunks[0].text.slice(-50);
        const secondChunkStart = chunks[1].text.slice(0, 100);
        expect(
          secondChunkStart.includes(firstChunkEnd.trim().slice(-30)) ||
            chunks[1].startIndex > 0,
        ).toBe(true);
      }
    });

    it('handles empty text', () => {
      const chunks = service.splitIntoChunks('');

      expect(chunks).toHaveLength(0);
    });

    it('handles whitespace-only text', () => {
      const chunks = service.splitIntoChunks('   ');

      expect(chunks).toHaveLength(0);
    });
  });

  describe('extractStructure', () => {
    const validStructureJson = JSON.stringify({
      sections: [
        { title: 'Introduction', startPhrase: 'Welcome to the video' },
        { title: 'Main Topic', startPhrase: 'Let us discuss' },
      ],
      keyThemes: ['theme1', 'theme2'],
      crossReferences: [{ from: 0, to: 1, description: 'reference' }],
    });

    const extract = (text = 'Transcript text') =>
      Effect.runPromise(
        Effect.either(service.extractStructure(text, transcriptionId)),
      );

    const failureOf = async (text?: string) => {
      const result = await extract(text);
      if (Either.isRight(result)) throw new Error('Expected a failure');
      return result.left;
    };

    it('extracts and parses video structure', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue(validStructureJson);

      const result = await extract();

      expect(result).toStrictEqual(
        Either.right({
          sections: [
            { title: 'Introduction', startPhrase: 'Welcome to the video' },
            { title: 'Main Topic', startPhrase: 'Let us discuss' },
          ],
          keyThemes: ['theme1', 'theme2'],
          crossReferences: [{ from: 0, to: 1, description: 'reference' }],
        }),
      );
    });

    it('defaults missing keyThemes and crossReferences to empty arrays', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue(
        'Here it is: {"sections": []} done',
      );

      const result = await extract();

      expect(result).toStrictEqual(
        Either.right({ sections: [], keyThemes: [], crossReferences: [] }),
      );
    });

    it('fails with the provider error as cause when the chat call rejects', async () => {
      const providerError = new Error('429 Rate limit reached');
      mockAiService.callChatOrThrow.mockRejectedValue(providerError);

      const error = await failureOf();

      expect(error).toBeInstanceOf(StructureExtractionFailed);
      expect(error.cause).toBe(providerError);
      expect(error.message).toBe(
        `Structure extraction failed for transcription ${transcriptionId}: Structure extraction call failed: 429 Rate limit reached`,
      );
    });

    it('fails without a cause on an empty response', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue('');

      const error = await failureOf();

      expect(error).toMatchObject({
        _tag: 'StructureExtractionFailed',
        transcriptionId,
        reason: 'Structure extraction returned empty response',
      });
      expect(error.cause).toBeUndefined();
      expect(error.message).toBe(
        `Structure extraction failed for transcription ${transcriptionId}: Structure extraction returned empty response`,
      );
    });

    it('fails when no JSON is found, keeping the raw output', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue(
        'No JSON here, just text',
      );

      const error = await failureOf();

      expect(error).toMatchObject({
        _tag: 'StructureExtractionFailed',
        reason: 'No JSON object found in response',
        rawOutput: 'No JSON here, just text',
      });
    });

    it('fails when the sections array is missing', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue('{"notSections": []}');

      const error = await failureOf();

      expect(error).toMatchObject({
        _tag: 'StructureExtractionFailed',
        reason: 'Invalid structure: missing or invalid sections array',
        rawOutput: '{"notSections": []}',
      });
    });

    it('fails when sections is not an array', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue('{"sections": "intro"}');

      const error = await failureOf();

      expect(error).toMatchObject({
        reason: 'Invalid structure: missing or invalid sections array',
      });
    });

    it('fails with the parse error as cause on malformed JSON', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue('{"sections": [}');

      const error = await failureOf();

      expect(error).toMatchObject({
        _tag: 'StructureExtractionFailed',
        reason: 'Failed to parse structure JSON',
        rawOutput: '{"sections": [}',
      });
      expect(error.cause).toBeInstanceOf(SyntaxError);
    });

    it('sends the transcript inside the structure extraction prompt', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue(validStructureJson);

      await extract('Welcome to the video. Let us discuss.');

      expect(mockAiService.callChatOrThrow.mock.calls[0][0]).toContain(
        'Welcome to the video. Let us discuss.',
      );
    });

    it('truncates long transcripts before sending to AI', async () => {
      const veryLongText = 'word '.repeat(200000);
      mockAiService.callChatOrThrow.mockResolvedValue(validStructureJson);

      await extract(veryLongText);

      const prompt = mockAiService.callChatOrThrow.mock.calls[0][0];
      expect(prompt.length).toBeLessThan(veryLongText.length);
    });
  });

  describe('Redis storage', () => {
    const key = `transcript:chunk:${transcriptionId}:${jobId}`;

    it('stores chunk summaries in Redis', async () => {
      const summaries = ['summary1', 'summary2'];

      await Effect.runPromise(
        service.storeChunkSummaries(transcriptionId, jobId, summaries),
      );

      expect(mockRedisClient.setex).toHaveBeenCalledWith(
        key,
        24 * 60 * 60,
        JSON.stringify(summaries),
      );
    });

    it('fails with ChunkStorageFailed when the store write rejects', async () => {
      const redisError = new Error('READONLY');
      mockRedisClient.setex.mockRejectedValueOnce(redisError);

      const result = await Effect.runPromise(
        Effect.either(
          service.storeChunkSummaries(transcriptionId, jobId, ['summary']),
        ),
      );

      expect(result).toStrictEqual(
        Either.left(
          new ChunkStorageFailed({
            transcriptionId,
            jobId,
            operation: 'store',
            cause: redisError,
          }),
        ),
      );
    });

    it('retrieves stored chunk summaries', async () => {
      const summaries = ['summary1', 'summary2'];
      mockRedisClient.get.mockResolvedValue(JSON.stringify(summaries));

      const result = await service.getStoredChunkSummaries(
        transcriptionId,
        jobId,
      );

      expect(result).toEqual(summaries);
      expect(mockRedisClient.get).toHaveBeenCalledWith(key);
    });

    it('returns null when no stored summaries exist', async () => {
      mockRedisClient.get.mockResolvedValue(null);

      const result = await service.getStoredChunkSummaries(
        transcriptionId,
        jobId,
      );

      expect(result).toBeNull();
    });

    it('returns null on invalid JSON in stored summaries', async () => {
      mockRedisClient.get.mockResolvedValue('invalid json');

      const result = await service.getStoredChunkSummaries(
        transcriptionId,
        jobId,
      );

      expect(result).toBeNull();
    });

    it('clears chunk summaries from Redis', async () => {
      await Effect.runPromise(
        service.clearChunkSummaries(transcriptionId, jobId),
      );

      expect(mockRedisClient.del).toHaveBeenCalledWith(key);
    });

    it('logs and succeeds when the clear write rejects', async () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation();
      mockRedisClient.del.mockRejectedValueOnce(
        new Error('Connection is closed.'),
      );

      await Effect.runPromise(
        service.clearChunkSummaries(transcriptionId, jobId),
      );

      expect(consoleError).toHaveBeenCalledWith(
        JSON.stringify({
          event: 'transcript_chunk_summaries_clear_failed',
          transcriptionId,
          jobId,
          reason: `Failed to clear chunk summaries for transcription ${transcriptionId}: Connection is closed.`,
        }),
      );
      consoleError.mockRestore();
    });
  });

  describe('synthesizeSummaries', () => {
    const mockStructure: VideoStructure = {
      sections: [
        { title: 'Section 1', startPhrase: 'First' },
        { title: 'Section 2', startPhrase: 'Second' },
      ],
      keyThemes: ['theme1', 'theme2'],
      crossReferences: [],
    };

    const synthesize = (summaries: string[], customPrompt?: string) =>
      Effect.runPromise(
        Effect.either(
          service.synthesizeSummaries(
            summaries,
            mockStructure,
            transcriptionId,
            jobId,
            customPrompt,
          ),
        ),
      );

    it('synthesizes summaries with structure context', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue(
        'Final synthesized summary',
      );

      const result = await synthesize([
        'Summary of section 1',
        'Summary of section 2',
      ]);

      expect(result).toStrictEqual(Either.right('Final synthesized summary'));
      const prompt = mockAiService.callChatOrThrow.mock.calls[0][0];
      expect(prompt).toContain(
        'Key Themes: theme1, theme2\nSections:\n1. Section 1\n2. Section 2',
      );
      expect(prompt).toContain(
        '## Section 1\nSummary of section 1\n\n## Section 2\nSummary of section 2',
      );
    });

    it('includes custom prompt in synthesis', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue('Final summary');

      await synthesize(['summary'], 'Focus on technical details');

      const prompt = mockAiService.callChatOrThrow.mock.calls[0][0];
      expect(prompt).toContain(
        'Additional instructions: Focus on technical details',
      );
    });

    it('fails with SynthesisFailed and no cause on an empty response', async () => {
      mockAiService.callChatOrThrow.mockResolvedValue('');

      const result = await synthesize(['summary']);

      expect(result).toStrictEqual(
        Either.left(
          new SynthesisFailed({ transcriptionId, jobId, cause: undefined }),
        ),
      );
      expect(result).toMatchObject({
        left: {
          message: `Synthesis failed for transcription ${transcriptionId}: empty response`,
        },
      });
    });

    it('fails with the provider error as cause', async () => {
      const providerError = new Error('Request timed out.');
      mockAiService.callChatOrThrow.mockRejectedValue(providerError);

      const result = await synthesize(['summary']);

      expect(result).toStrictEqual(
        Either.left(
          new SynthesisFailed({ transcriptionId, jobId, cause: providerError }),
        ),
      );
    });
  });

  describe('summariseChunks', () => {
    it("stores only its own run's summaries when the same Effect runs again", async () => {
      const chunks = [
        { text: 'One.', tokenCount: 1, startIndex: 0 },
        { text: 'Two.', tokenCount: 1, startIndex: 1 },
      ];
      const summarise = service['summariseChunks'](
        chunks,
        transcriptionId,
        jobId,
        'transcript_chunk_processed',
        (chunk) => chunk.text,
      );
      mockAiService.callChatOrThrow
        .mockResolvedValueOnce('First run summary')
        .mockResolvedValueOnce('')
        .mockResolvedValueOnce('');

      await Effect.runPromise(Effect.either(summarise));
      await Effect.runPromise(Effect.either(summarise));

      const key = `transcript:chunk:${transcriptionId}:${jobId}`;
      expect(mockRedisClient.setex).toHaveBeenNthCalledWith(
        1,
        key,
        24 * 60 * 60,
        JSON.stringify(['First run summary']),
      );
      expect(mockRedisClient.setex).toHaveBeenNthCalledWith(
        2,
        key,
        24 * 60 * 60,
        JSON.stringify([]),
      );
    });
  });
});
