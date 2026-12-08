import { Logger } from '@nestjs/common';
import OpenAI from 'openai';
import { speakWithRealtime } from './openai-realtime-speech';
import {
  FakeRealtimeServer,
  sendEvent,
  speakTone,
  startFakeRealtimeServer,
  TONE_PCM,
} from './test-helpers';

describe('speakWithRealtime', () => {
  let server: FakeRealtimeServer;

  afterEach(() => server.close());

  const speak = (timeoutMs = 5000) =>
    speakWithRealtime({
      client: server.client,
      model: 'gpt-realtime-2.1-mini',
      voice: 'marin',
      text: 'Olá, mundo',
      timeoutMs,
    });

  it('sends one out-of-band response.create and resolves with the streamed PCM', async () => {
    server = await startFakeRealtimeServer(speakTone);

    const pcm = await speak();

    expect(pcm.equals(TONE_PCM)).toBe(true);
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0].url).toBe(
      '/v1/realtime?model=gpt-realtime-2.1-mini',
    );
    expect(server.requests[0].authorization).toBe('Bearer test-key');
    expect(server.requests[0].event).toEqual({
      type: 'response.create',
      response: expect.objectContaining({
        conversation: 'none',
        output_modalities: ['audio'],
        audio: {
          output: {
            format: { type: 'audio/pcm', rate: 24000 },
            voice: 'marin',
          },
        },
        input: [
          {
            type: 'message',
            role: 'user',
            content: [{ type: 'input_text', text: 'Olá, mundo' }],
          },
        ],
      }),
    });
  });

  it('logs the clip length, usage and transcript of a completed response', async () => {
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    server = await startFakeRealtimeServer((socket) => {
      sendEvent(socket, {
        type: 'response.output_audio.delta',
        delta: TONE_PCM.toString('base64'),
      });
      sendEvent(socket, {
        type: 'response.done',
        response: {
          status: 'completed',
          status_details: null,
          output: [{ content: [{ transcript: 'Olá, mundo' }] }],
          usage: { output_token_details: { audio_tokens: 10 } },
        },
      });
    });

    await speak();

    expect(logSpy).toHaveBeenCalledWith(
      'gpt-realtime-2.1-mini spoke 1.0 s for 10 input chars, usage {"output_token_details":{"audio_tokens":10}}, transcript "Olá, mundo"',
    );
  });

  it('warns when the clip is too short for the text', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    server = await startFakeRealtimeServer(speakTone);

    await speakWithRealtime({
      client: server.client,
      model: 'gpt-realtime-2.1-mini',
      voice: 'marin',
      text: 'Olá, mundo. '.repeat(10),
      timeoutMs: 5000,
    });

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        'spoke 1.0 s for 120 input chars, usage undefined, transcript "". The clip is too short',
      ),
    );
  });

  it('rejects when the response ends without completing', async () => {
    server = await startFakeRealtimeServer((socket) =>
      sendEvent(socket, {
        type: 'response.done',
        response: {
          status: 'incomplete',
          status_details: { reason: 'max_output_tokens' },
        },
      }),
    );

    await expect(speak()).rejects.toThrow(
      new Error(
        'OpenAI Realtime gpt-realtime-2.1-mini response ended as incomplete: {"reason":"max_output_tokens"}',
      ),
    );
  });

  it('rejects with the message of an error event', async () => {
    server = await startFakeRealtimeServer((socket) =>
      sendEvent(socket, {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          code: 'invalid_value',
          message: 'Invalid voice.',
        },
      }),
    );

    await expect(speak()).rejects.toThrow(
      new Error(
        'OpenAI Realtime gpt-realtime-2.1-mini error invalid_request_error/invalid_value: Invalid voice.',
      ),
    );
  });

  it('rejects when the response completes with no audio', async () => {
    server = await startFakeRealtimeServer((socket) =>
      sendEvent(socket, {
        type: 'response.done',
        response: { status: 'completed', status_details: null },
      }),
    );

    await expect(speak()).rejects.toThrow(
      new Error('OpenAI Realtime gpt-realtime-2.1-mini returned no audio'),
    );
  });

  it('rejects a 429 handshake with the SDK RateLimitError', async () => {
    server = await startFakeRealtimeServer(speakTone, 429);

    await expect(speak()).rejects.toBeInstanceOf(OpenAI.RateLimitError);
  });

  it('rejects with the SDK APIConnectionError when the socket closes early', async () => {
    server = await startFakeRealtimeServer((socket) => socket.close());

    await expect(speak()).rejects.toBeInstanceOf(OpenAI.APIConnectionError);
  });

  it('rejects with the SDK APIConnectionTimeoutError when no response arrives in time', async () => {
    server = await startFakeRealtimeServer(() => undefined);

    await expect(speak(50)).rejects.toBeInstanceOf(
      OpenAI.APIConnectionTimeoutError,
    );
  });
});
