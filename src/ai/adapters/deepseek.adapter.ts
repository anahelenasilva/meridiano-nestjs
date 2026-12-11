import OpenAI from 'openai';
import { openaiCompatibleChat } from '../helpers/openai-compatible-chat';
import { AiAdapter } from './ai-adapter.interface';

export class DeepseekAdapter implements AiAdapter {
  constructor(
    private readonly client: OpenAI,
    private readonly defaultModel: string,
    private readonly maxTokens: number,
    private readonly temperature: number,
  ) {}

  chat(prompt: string, systemPrompt?: string, model?: string): Promise<string> {
    // Reasoning tokens count against max_tokens and can leak into JSON (ADR-0008).
    return openaiCompatibleChat(
      this.client,
      prompt,
      systemPrompt,
      model ?? this.defaultModel,
      'Deepseek',
      {
        max_tokens: this.maxTokens,
        temperature: this.temperature,
        thinking: { type: 'disabled' },
      },
    );
  }

  embed(_text: string): Promise<number[]> {
    return Promise.reject(new Error('Deepseek does not support embeddings'));
  }

  generateAudio(_text: string, _voice: string): Promise<Buffer> {
    return Promise.reject(
      new Error('Deepseek does not support audio generation'),
    );
  }
}
