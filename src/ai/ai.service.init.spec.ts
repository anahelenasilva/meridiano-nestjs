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

// A real init, then a look at what it built: the OpenAI constructor only stores
// its options and makes no network call (node_modules/openai/index.js, and
// node_modules/openai/core.js APIClient constructor), so the SDK clients and
// policies are inspected in place instead of mocked.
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

  const readPrivateField = (target: object, name: string): any =>
    (target as Record<string, unknown>)[name];

  it('throws BadRequestException naming DEEPSEEK_API_KEY when it is missing', async () => {
    const promise = init({ ...allKeys, deepseekApiKey: undefined });

    await expect(promise).rejects.toThrow(
      new BadRequestException(
        'DEEPSEEK_API_KEY not found in environment variables',
      ),
    );
  });

  it('throws BadRequestException naming OPENAI_API_KEY when it is missing', async () => {
    const promise = init({ ...allKeys, openaiApiKey: undefined });

    await expect(promise).rejects.toThrow(
      new BadRequestException(
        'OPENAI_API_KEY not found in environment variables. It is required for embeddings.',
      ),
    );
  });

  it('points the DeepSeek client at the DeepSeek API with its own key and model config', async () => {
    const service = await init(allKeys);

    const adapter = readPrivateField(service, 'deepseekAdapter');
    expect(readPrivateField(adapter, 'client').apiKey).toBe('ds-key');
    expect(readPrivateField(adapter, 'client').baseURL).toBe(
      'https://api.deepseek.com/v1',
    );
    expect(readPrivateField(adapter, 'defaultModel')).toBe('deepseek-chat');
    expect(readPrivateField(adapter, 'maxTokens')).toBe(2048);
    expect(readPrivateField(adapter, 'temperature')).toBe(0.7);
  });

  it('builds the OpenAI adapter on one OpenAI client with the model config', async () => {
    const service = await init(allKeys);

    const adapter = readPrivateField(service, 'openaiAdapter');
    const client = readPrivateField(adapter, 'chatClient');
    expect(client.apiKey).toBe('openai-key');
    expect(readPrivateField(adapter, 'ttsClient')).toBe(client);
    expect(readPrivateField(adapter, 'defaultChatModel')).toBe('gpt-6-luna');
    expect(readPrivateField(adapter, 'maxTokens')).toBe(2048);
    expect(readPrivateField(adapter, 'defaultVoice')).toBe('alloy');
    expect(readPrivateField(adapter, 'embeddingModel')).toBe(
      'text-embedding-3-small',
    );
  });

  it('chunks embeddings at three quarters of the OpenAI token limit', async () => {
    const service = await init(allKeys);

    const policy = readPrivateField(service, 'embedPolicyService');
    expect(readPrivateField(policy, 'adapter')).toBe(
      readPrivateField(service, 'openaiAdapter'),
    );
    expect(readPrivateField(policy, 'embeddingChunkTokenLimit')).toBe(
      Math.floor(OPENAI_EMBEDDING_MAX_TOKENS * 0.75),
    );
  });

  it('caps OpenAI TTS chunks at the OpenAI character limit', async () => {
    const service = await init(allKeys);

    const policy = readPrivateField(service, 'openaiTtsPolicyService');
    expect(readPrivateField(policy, 'adapter')).toBe(
      readPrivateField(service, 'openaiAdapter'),
    );
    expect(readPrivateField(policy, 'ttsMaxChars')).toBe(OPENAI_TTS_MAX_CHARS);
    expect(readPrivateField(policy, 'ttsInterChunkDelayMs')).toBe(0);
  });

  it('logs the OpenAI chat and embedding models', async () => {
    await init(allKeys);

    expect(logSpy).toHaveBeenCalledWith(
      'OpenAI clients initialized (chat: gpt-6-luna, embeddings: text-embedding-3-small)',
    );
  });

  it('builds the Groq TTS policy with its key, voice, chunk limit and delay when GROQ_API_KEY is set', async () => {
    const service = await init(allKeys);

    const adapter = readPrivateField(service, 'groqAdapter');
    expect(readPrivateField(adapter, 'client').apiKey).toBe('groq-key');
    expect(readPrivateField(adapter, 'defaultVoice')).toBe('hannah');
    const policy = readPrivateField(service, 'groqTtsPolicyService');
    expect(readPrivateField(policy, 'adapter')).toBe(adapter);
    expect(readPrivateField(policy, 'ttsMaxChars')).toBe(GROQ_TTS_MAX_CHARS);
    expect(readPrivateField(policy, 'ttsInterChunkDelayMs')).toBe(
      GROQ_TTS_INTER_CHUNK_DELAY_MS,
    );
    expect(logSpy).toHaveBeenCalledWith(
      'Groq TTS client initialized successfully (provider: groq, voice: hannah)',
    );
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('leaves Groq TTS unconfigured and warns when GROQ_API_KEY is missing', async () => {
    const service = await init({ ...allKeys, groqApiKey: undefined });

    expect(readPrivateField(service, 'groqAdapter')).toBeNull();
    expect(readPrivateField(service, 'groqTtsPolicyService')).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith(
      'GROQ_API_KEY not found in environment variables. Groq TTS functionality will not be available.',
    );
  });

  it('gives each chat provider its own policy over its own adapter', async () => {
    const service = await init(allKeys);

    const policies = readPrivateField(service, 'chatPolicies');
    expect(readPrivateField(policies.deepseek, 'adapter')).toBe(
      readPrivateField(service, 'deepseekAdapter'),
    );
    expect(readPrivateField(policies.openai, 'adapter')).toBe(
      readPrivateField(service, 'openaiAdapter'),
    );
  });

  it('uses the DeepSeek policy for chat when DeepSeek is the enabled chat model', async () => {
    const service = await init(allKeys, 'deepseek');

    expect(readPrivateField(service, 'chatPolicyService')).toBe(
      readPrivateField(service, 'chatPolicies').deepseek,
    );
    expect(logSpy).toHaveBeenCalledWith(
      'API clients initialized successfully (chat provider: deepseek, model: deepseek-chat)',
    );
  });

  it('uses the OpenAI policy for chat when OpenAI is the enabled chat model', async () => {
    const service = await init(allKeys, 'openai');

    expect(readPrivateField(service, 'chatPolicyService')).toBe(
      readPrivateField(service, 'chatPolicies').openai,
    );
    expect(logSpy).toHaveBeenCalledWith(
      'API clients initialized successfully (chat provider: openai, model: gpt-6-luna)',
    );
  });
});
