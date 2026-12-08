import {
  FakeRealtimeServer,
  speakTone,
  startFakeRealtimeServer,
} from '../helpers/test-helpers';
import { OpenAIAdapter } from './openai.adapter';

describe('OpenAIAdapter', () => {
  const mockChatCreate = jest.fn();
  const mockEmbeddingsCreate = jest.fn();

  const mockChatClient = {
    chat: { completions: { create: mockChatCreate } },
    embeddings: { create: mockEmbeddingsCreate },
  } as any;

  const adapter = new OpenAIAdapter(
    mockChatClient,
    mockChatClient,
    'gpt-6-luna',
    2048,
    'alloy',
    'text-embedding-3-small',
  );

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
    let server: FakeRealtimeServer;

    afterEach(() => server.close());

    const ttsAdapter = () =>
      new OpenAIAdapter(
        mockChatClient,
        server.client,
        'gpt-6-luna',
        2048,
        'alloy',
        'text-embedding-3-small',
      );

    it('speaks the text with gpt-realtime-2.1-mini and returns mp3', async () => {
      server = await startFakeRealtimeServer(speakTone);

      const result = await ttsAdapter().generateAudio('Hello world', 'marin');

      // An mp3 frame starts with 11 set sync bits.
      expect(result[0]).toBe(0xff);
      expect(result[1] & 0xe0).toBe(0xe0);
      expect(server.requests[0].url).toBe(
        '/v1/realtime?model=gpt-realtime-2.1-mini',
      );
      expect(server.requests[0].event).toEqual(
        expect.objectContaining({
          response: expect.objectContaining({
            audio: expect.objectContaining({
              output: expect.objectContaining({ voice: 'marin' }),
            }),
          }),
        }),
      );
    });

    it('falls back to the default voice for a tts-1 voice Realtime lacks', async () => {
      server = await startFakeRealtimeServer(speakTone);

      await ttsAdapter().generateAudio('text', 'nova');

      expect(server.requests[0].event).toEqual(
        expect.objectContaining({
          response: expect.objectContaining({
            audio: expect.objectContaining({
              output: expect.objectContaining({ voice: 'alloy' }),
            }),
          }),
        }),
      );
    });
  });
});
