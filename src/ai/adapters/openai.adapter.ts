import OpenAI from 'openai';
import { encodePcm16ToMp3 } from '../helpers/encode-pcm16-to-mp3';
import { openaiCompatibleChat } from '../helpers/openai-compatible-chat';
import {
  REALTIME_PCM_SAMPLE_RATE,
  speakWithRealtime,
} from '../helpers/openai-realtime-speech';
import { AiAdapter } from './ai-adapter.interface';

// OpenAI shuts down every /v1/audio/speech model on 2027-01-06 and names this
// Realtime model as the replacement: https://developers.openai.com/api/docs/deprecations
const OPENAI_TTS_MODEL = 'gpt-realtime-2.1-mini';

// The Realtime voices: https://developers.openai.com/api/docs/guides/realtime-conversations (Voice options)
const OPENAI_VALID_VOICES = [
  'alloy',
  'ash',
  'ballad',
  'coral',
  'echo',
  'sage',
  'shimmer',
  'verse',
  'marin',
  'cedar',
] as const;

// Matches the OpenAI SDK's default request timeout.
const OPENAI_TTS_TIMEOUT_MS = 10 * 60 * 1000;

// AiPolicyService splits text into chunks of at most this many chars, one
// Realtime response each. With 4096-char chunks gpt-realtime-2.1-mini skipped
// up to 97% of a chunk's text; with 1000 it read a 15k-char article in full.
export const OPENAI_TTS_MAX_CHARS = 1000;

// text-embedding-3-* rejects inputs over 8191 tokens; AiPolicyService chunks below it.
export const OPENAI_EMBEDDING_MAX_TOKENS = 8191;

export class OpenAIAdapter implements AiAdapter {
  constructor(
    private readonly chatClient: OpenAI,
    private readonly ttsClient: OpenAI,
    private readonly defaultChatModel: string,
    private readonly maxTokens: number,
    private readonly defaultVoice: string,
    private readonly embeddingModel: string,
  ) {}

  chat(prompt: string, systemPrompt?: string, model?: string): Promise<string> {
    // Reasoning models reject `max_tokens` and any non-default temperature.
    // Reasoning is off for the reason given in DeepseekAdapter.chat.
    return openaiCompatibleChat(
      this.chatClient,
      prompt,
      systemPrompt,
      model ?? this.defaultChatModel,
      'OpenAI',
      { max_completion_tokens: this.maxTokens, reasoning_effort: 'none' },
    );
  }

  async embed(text: string): Promise<number[]> {
    const response = await this.chatClient.embeddings.create({
      model: this.embeddingModel,
      input: text,
    });
    const embedding = response.data[0]?.embedding;
    if (!embedding) {
      throw new Error(
        `OpenAI returned no embedding for model ${this.embeddingModel}`,
      );
    }
    return embedding;
  }

  async generateAudio(text: string, voice: string): Promise<Buffer> {
    const selectedVoice = OPENAI_VALID_VOICES.includes(
      voice as (typeof OPENAI_VALID_VOICES)[number],
    )
      ? voice
      : this.defaultVoice;

    const pcm = await speakWithRealtime({
      client: this.ttsClient,
      model: OPENAI_TTS_MODEL,
      voice: selectedVoice,
      text,
      timeoutMs: OPENAI_TTS_TIMEOUT_MS,
    });
    return encodePcm16ToMp3(pcm, REALTIME_PCM_SAMPLE_RATE);
  }
}
