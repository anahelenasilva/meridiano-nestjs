import { BadRequestException, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '../config/config.service';
import {
  GROQ_TTS_INTER_CHUNK_DELAY_MS,
  GROQ_TTS_MAX_CHARS,
} from './adapters/groq.adapter';
import {
  OPENAI_EMBEDDING_MAX_TOKENS,
  OPENAI_TTS_MAX_CHARS,
} from './adapters/openai.adapter';
import { AiService } from './ai.service';

// A real init, then a look at what it built: no network call is made, so the
// SDK clients and policies are inspected in place instead of mocked.
describe('AiService initializeClients', () => {
  const modelConfig = {
    embeddingModel: 'text-embedding-3-small',
    deepseekChatModel: 'deepseek-chat',
    openaiChatModel: 'gpt-6-luna',
    openaiTtsVoice: 'alloy',
    groqTtsVoice: 'hannah',
    maxTokens: 2048,
    temperature: 0.7,
  };
  const allKeys = {
    deepseekApiKey: 'ds-key',
    openaiApiKey: 'openai-key',
    groqApiKey: 'groq-key',
  };

  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => jest.restoreAllMocks());

  const init = async (
    apiKeys: Record<string, string | undefined>,
    enabledChatModel = 'deepseek',
  ): Promise<AiService> => {
    const mod = await Test.createTestingModule({
      providers: [
        AiService,
        {
          provide: ConfigService,
          useValue: {
            getModelConfig: jest.fn(() => modelConfig),
            getEnabledChatModel: jest.fn(() => enabledChatModel),
            getEnabledTtsModel: jest.fn(() => 'openai'),
            getApiKeys: jest.fn(() => apiKeys),
          },
        },
      ],
    }).compile();
    await mod.init();
    return mod.get(AiService);
  };

  // Private fields, read the way the other AiService specs write them.
  const field = (target: object, name: string): any =>
    (target as Record<string, unknown>)[name];

  it('throws BadRequestException naming DEEPSEEK_API_KEY when it is missing', async () => {
    const promise = init({ ...allKeys, deepseekApiKey: undefined });

    await expect(promise).rejects.toThrow(BadRequestException);
    await expect(promise).rejects.toThrow(
      'DEEPSEEK_API_KEY not found in environment variables',
    );
  });

  it('throws BadRequestException naming OPENAI_API_KEY when it is missing', async () => {
    const promise = init({ ...allKeys, openaiApiKey: undefined });

    await expect(promise).rejects.toThrow(BadRequestException);
    await expect(promise).rejects.toThrow(
      'OPENAI_API_KEY not found in environment variables. It is required for embeddings.',
    );
  });

  it('points the DeepSeek client at the DeepSeek API with its own key and model config', async () => {
    const service = await init(allKeys);

    const adapter = field(service, 'deepseekAdapter');
    expect(field(adapter, 'client').apiKey).toBe('ds-key');
    expect(field(adapter, 'client').baseURL).toBe(
      'https://api.deepseek.com/v1',
    );
    expect(field(adapter, 'defaultModel')).toBe('deepseek-chat');
    expect(field(adapter, 'maxTokens')).toBe(2048);
    expect(field(adapter, 'temperature')).toBe(0.7);
  });

  it('builds the OpenAI adapter on one OpenAI client with the model config', async () => {
    const service = await init(allKeys);

    const adapter = field(service, 'openaiAdapter');
    const client = field(adapter, 'chatClient');
    expect(client.apiKey).toBe('openai-key');
    expect(field(adapter, 'ttsClient')).toBe(client);
    expect(field(adapter, 'defaultChatModel')).toBe('gpt-6-luna');
    expect(field(adapter, 'maxTokens')).toBe(2048);
    expect(field(adapter, 'defaultVoice')).toBe('alloy');
    expect(field(adapter, 'embeddingModel')).toBe('text-embedding-3-small');
  });

  it('chunks embeddings at three quarters of the OpenAI token limit', async () => {
    const service = await init(allKeys);

    const policy = field(service, 'embedPolicyService');
    expect(field(policy, 'adapter')).toBe(field(service, 'openaiAdapter'));
    expect(field(policy, 'embeddingChunkTokenLimit')).toBe(
      Math.floor(OPENAI_EMBEDDING_MAX_TOKENS * 0.75),
    );
  });

  it('caps OpenAI TTS chunks at the OpenAI character limit', async () => {
    const service = await init(allKeys);

    const policy = field(service, 'openaiTtsPolicyService');
    expect(field(policy, 'adapter')).toBe(field(service, 'openaiAdapter'));
    expect(field(policy, 'ttsMaxChars')).toBe(OPENAI_TTS_MAX_CHARS);
    expect(field(policy, 'ttsInterChunkDelayMs')).toBe(0);
  });

  it('logs the OpenAI chat and embedding models', async () => {
    await init(allKeys);

    expect(logSpy).toHaveBeenCalledWith(
      'OpenAI clients initialized (chat: gpt-6-luna, embeddings: text-embedding-3-small)',
    );
  });

  it('builds the Groq TTS policy with its key, voice, chunk limit and delay when GROQ_API_KEY is set', async () => {
    const service = await init(allKeys);

    const adapter = field(service, 'groqAdapter');
    expect(field(adapter, 'client').apiKey).toBe('groq-key');
    expect(field(adapter, 'defaultVoice')).toBe('hannah');
    const policy = field(service, 'groqTtsPolicyService');
    expect(field(policy, 'adapter')).toBe(adapter);
    expect(field(policy, 'ttsMaxChars')).toBe(GROQ_TTS_MAX_CHARS);
    expect(field(policy, 'ttsInterChunkDelayMs')).toBe(
      GROQ_TTS_INTER_CHUNK_DELAY_MS,
    );
    expect(logSpy).toHaveBeenCalledWith(
      'Groq TTS client initialized successfully (provider: groq, voice: hannah)',
    );
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('leaves Groq TTS unconfigured and warns when GROQ_API_KEY is missing', async () => {
    const service = await init({ ...allKeys, groqApiKey: undefined });

    expect(field(service, 'groqAdapter')).toBeNull();
    expect(field(service, 'groqTtsPolicyService')).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      'GROQ_API_KEY not found in environment variables. Groq TTS functionality will not be available.',
    );
  });

  it('gives each chat provider its own policy over its own adapter', async () => {
    const service = await init(allKeys);

    const policies = field(service, 'chatPolicies');
    expect(field(policies.deepseek, 'adapter')).toBe(
      field(service, 'deepseekAdapter'),
    );
    expect(field(policies.openai, 'adapter')).toBe(
      field(service, 'openaiAdapter'),
    );
  });

  it('uses the DeepSeek policy for chat when DeepSeek is the enabled chat model', async () => {
    const service = await init(allKeys, 'deepseek');

    expect(field(service, 'chatPolicyService')).toBe(
      field(service, 'chatPolicies').deepseek,
    );
    expect(logSpy).toHaveBeenCalledWith(
      'API clients initialized successfully (chat provider: deepseek, model: deepseek-chat)',
    );
  });

  it('uses the OpenAI policy for chat when OpenAI is the enabled chat model', async () => {
    const service = await init(allKeys, 'openai');

    expect(field(service, 'chatPolicyService')).toBe(
      field(service, 'chatPolicies').openai,
    );
    expect(logSpy).toHaveBeenCalledWith(
      'API clients initialized successfully (chat provider: openai, model: gpt-6-luna)',
    );
  });
});
