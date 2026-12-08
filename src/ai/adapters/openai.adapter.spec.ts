import { OpenAIAdapter } from './openai.adapter';

describe('OpenAIAdapter', () => {
  const mockChatCreate = jest.fn();
  const mockSpeechCreate = jest.fn();
  const mockEmbeddingsCreate = jest.fn();

  const mockChatClient = {
    chat: { completions: { create: mockChatCreate } },
    embeddings: { create: mockEmbeddingsCreate },
  } as any;

  const mockTtsClient = {
    audio: { speech: { create: mockSpeechCreate } },
  } as any;

  const adapter = new OpenAIAdapter(
    mockChatClient,
    mockTtsClient,
    'gpt-6-luna',
    2048,
    'alloy',
    'text-embedding-3-small',
  );

  afterEach(() => jest.clearAllMocks());

  describe('chat', () => {
    it('calls SDK with correct args and returns trimmed content', async () => {
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: '  response  ' } }],
      });

      const result = await adapter.chat('prompt');

      expect(result).toBe('response');
      expect(mockChatCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'gpt-6-luna',
          messages: [{ role: 'user', content: 'prompt' }],
        }),
      );
    });

    it('sends max_completion_tokens and no temperature, which reasoning models reject', async () => {
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: 'ok' } }],
      });

      await adapter.chat('prompt');

      const body = mockChatCreate.mock.calls[0][0];
      expect(body.max_completion_tokens).toBe(2048);
      expect(body).not.toHaveProperty('max_tokens');
      expect(body).not.toHaveProperty('temperature');
    });

    it('disables reasoning by default', async () => {
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: 'ok' } }],
      });

      await adapter.chat('prompt');

      expect(mockChatCreate).toHaveBeenCalledWith(
        expect.objectContaining({ reasoning_effort: 'none' }),
      );
    });

    it('includes system prompt when provided', async () => {
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: 'ok' } }],
      });

      await adapter.chat('user', 'system');

      expect(mockChatCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          messages: [
            { role: 'system', content: 'system' },
            { role: 'user', content: 'user' },
          ],
        }),
      );
    });

    it('uses model override when provided', async () => {
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: 'ok' } }],
      });

      await adapter.chat('prompt', undefined, 'gpt-4');

      expect(mockChatCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: 'gpt-4' }),
      );
    });

    it('throws when SDK returns empty content', async () => {
      mockChatCreate.mockResolvedValue({
        choices: [{ message: { content: '' } }],
      });

      await expect(adapter.chat('prompt')).rejects.toThrow(
        new Error('OpenAI returned empty response (finish_reason=undefined)'),
      );
    });
  });

  describe('embed', () => {
    it('requests the configured embedding model and returns the vector', async () => {
      mockEmbeddingsCreate.mockResolvedValue({
        data: [{ embedding: [0.1, 0.2, 0.3], index: 0 }],
      });

      const result = await adapter.embed('texto em português');

      expect(result).toEqual([0.1, 0.2, 0.3]);
      expect(mockEmbeddingsCreate).toHaveBeenCalledWith({
        model: 'text-embedding-3-small',
        input: 'texto em português',
      });
    });

    it('throws when the response has no embedding', async () => {
      mockEmbeddingsCreate.mockResolvedValue({ data: [] });

      await expect(adapter.embed('text')).rejects.toThrow(
        new Error(
          'OpenAI returned no embedding for model text-embedding-3-small',
        ),
      );
    });

    it('propagates SDK errors so the policy can retry or report them', async () => {
      mockEmbeddingsCreate.mockRejectedValue(new Error('429 rate limit'));

      await expect(adapter.embed('text')).rejects.toThrow(
        new Error('429 rate limit'),
      );
    });
  });

  describe('generateAudio', () => {
    const mockArrayBuffer = new ArrayBuffer(8);

    it('calls TTS SDK with correct args for short text', async () => {
      mockSpeechCreate.mockResolvedValue({
        arrayBuffer: () => Promise.resolve(mockArrayBuffer),
      });

      const result = await adapter.generateAudio('Hello world', 'nova');

      expect(result).toBeInstanceOf(Buffer);
      expect(mockSpeechCreate).toHaveBeenCalledTimes(1);
      expect(mockSpeechCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'tts-1',
          voice: 'nova',
          input: 'Hello world',
          response_format: 'mp3',
        }),
      );
    });

    it('falls back to default voice for invalid voice', async () => {
      mockSpeechCreate.mockResolvedValue({
        arrayBuffer: () => Promise.resolve(mockArrayBuffer),
      });

      await adapter.generateAudio('text', 'bad-voice');

      expect(mockSpeechCreate).toHaveBeenCalledWith(
        expect.objectContaining({ voice: 'alloy' }),
      );
    });

    it('makes a single SDK call regardless of text length', async () => {
      const longText = 'A'.repeat(5000);
      mockSpeechCreate.mockResolvedValue({
        arrayBuffer: () => Promise.resolve(mockArrayBuffer),
      });

      await adapter.generateAudio(longText, 'alloy');

      expect(mockSpeechCreate).toHaveBeenCalledTimes(1);
      expect(mockSpeechCreate).toHaveBeenCalledWith(
        expect.objectContaining({ input: longText }),
      );
    });
  });
});
