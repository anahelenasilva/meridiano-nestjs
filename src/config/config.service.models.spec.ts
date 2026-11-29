import { BadRequestException } from '@nestjs/common';
import { Config } from './config.entity';
import { ConfigService } from './config.service';

// Each test builds its own service, so editing its CONFIGS leaks nowhere.
const configsOf = (service: ConfigService): Config =>
  (service as unknown as { CONFIGS: Config }).CONFIGS;

describe('ConfigService models', () => {
  let service: ConfigService;

  beforeEach(() => {
    service = new ConfigService();
  });

  describe('getEnabledChatModel', () => {
    it('should return environment variable value when ENABLED_CHAT_MODEL is set', () => {
      process.env.ENABLED_CHAT_MODEL = 'deepseek';

      const result = service.getEnabledChatModel();

      expect(result).toBe('deepseek');

      delete process.env.ENABLED_CHAT_MODEL;
    });

    it('prefers the env var over the config value', () => {
      process.env.ENABLED_CHAT_MODEL = 'openai';

      expect(service.getEnabledChatModel()).toBe('openai');

      delete process.env.ENABLED_CHAT_MODEL;
    });

    it('throws naming the valid models when the env var is unknown', () => {
      process.env.ENABLED_CHAT_MODEL = 'claude';

      expect(() => service.getEnabledChatModel()).toThrow(
        "Invalid ENABLED_CHAT_MODEL value: 'claude'. Must be one of: openai, deepseek.",
      );

      delete process.env.ENABLED_CHAT_MODEL;
    });

    it('should return config value when ENABLED_CHAT_MODEL env var is not set', () => {
      delete process.env.ENABLED_CHAT_MODEL;

      const result = service.getEnabledChatModel();

      expect(result).toBe('deepseek');
    });

    it('should throw error when neither env var nor config value is available', () => {
      delete process.env.ENABLED_CHAT_MODEL;

      // Temporarily override the config value to be empty
      const originalValue = (
        service as unknown as {
          CONFIGS: { models: { enabledChatModel: string } };
        }
      ).CONFIGS.models.enabledChatModel;
      (
        service as unknown as {
          CONFIGS: { models: { enabledChatModel: string } };
        }
      ).CONFIGS.models.enabledChatModel = '';

      expect(() => service.getEnabledChatModel()).toThrow(
        new BadRequestException(
          'No enabled chat model found in environment variables or config file',
        ),
      );

      // Restore original value
      (
        service as unknown as {
          CONFIGS: { models: { enabledChatModel: string } };
        }
      ).CONFIGS.models.enabledChatModel = originalValue;
    });
  });

  describe('getEnabledTtsModel', () => {
    afterEach(() => {
      delete process.env.ENABLED_TTS_MODEL;
    });

    it('returns the config value when the env var is not set', () => {
      expect(service.getEnabledTtsModel()).toBe('openai');
    });

    it('prefers the env var over the config value', () => {
      process.env.ENABLED_TTS_MODEL = 'groq';

      expect(service.getEnabledTtsModel()).toBe('groq');
    });

    it('throws naming the valid models when the env var is unknown', () => {
      process.env.ENABLED_TTS_MODEL = 'elevenlabs';

      expect(() => service.getEnabledTtsModel()).toThrow(
        "Invalid ENABLED_TTS_MODEL value: 'elevenlabs'. Must be one of: openai, groq.",
      );
    });

    it('throws when neither env var nor config value is available', () => {
      (
        configsOf(service).models as { enabledTtsModel: string }
      ).enabledTtsModel = '';

      expect(() => service.getEnabledTtsModel()).toThrow(
        new BadRequestException(
          'No enabled TTS model found in environment variables or config file',
        ),
      );
    });
  });

  describe('getModelConfig', () => {
    afterEach(() => {
      delete process.env.EMBEDDING_MODEL;
      delete process.env.DEEPSEEK_CHAT_MODEL;
      delete process.env.CHAT_MAX_TOKENS;
    });

    it('returns the model defaults when no env var is set', () => {
      expect(service.getModelConfig()).toEqual({
        deepseekChatModel: 'deepseek-flash',
        openaiChatModel: 'gpt-6-luna',
        embeddingModel: 'text-embedding-3-small',
        enabledChatModel: 'deepseek',
        enabledTtsModel: 'openai',
        openaiTtsVoice: 'alloy',
        groqTtsVoice: 'hannah',
        maxTokens: 8192,
        temperature: 0.7,
      });
    });

    it('takes the models and token budget from env vars', () => {
      process.env.EMBEDDING_MODEL = 'text-embedding-3-large';
      process.env.DEEPSEEK_CHAT_MODEL = 'deepseek-pro';
      process.env.CHAT_MAX_TOKENS = '16000';

      expect(service.getModelConfig()).toEqual(
        expect.objectContaining({
          embeddingModel: 'text-embedding-3-large',
          deepseekChatModel: 'deepseek-pro',
          maxTokens: 16000,
        }),
      );
    });

    it.each(['0', '-5', 'Infinity', 'lots'])(
      'keeps 8192 max tokens when CHAT_MAX_TOKENS is %p',
      (value) => {
        process.env.CHAT_MAX_TOKENS = value;

        expect(service.getModelConfig().maxTokens).toBe(8192);
      },
    );
  });

  describe('getYoutubeTranscriptionsChunkingConfig', () => {
    it('returns the chunking defaults', () => {
      expect(service.getYoutubeTranscriptionsChunkingConfig()).toEqual({
        maxTranscriptionTokens: 100000,
        transcriptionChunkSize: 50000,
        transcriptionChunkOverlap: 500,
      });
    });

    it.each([100000, 150000])(
      'throws when the chunk size is %p, not below the token limit',
      (chunkSize) => {
        configsOf(service).youtubeTranscriptions.transcriptionChunkSize =
          chunkSize;

        expect(() => service.getYoutubeTranscriptionsChunkingConfig()).toThrow(
          'transcriptionChunkSize must be less than maxTranscriptionTokens',
        );
      },
    );
  });

  describe('getProcessingModeForChannel', () => {
    it('starts with no full-context channels', () => {
      expect(
        service.getConfig().youtubeTranscriptions.fullContextChannels,
      ).toEqual([]);
    });

    it('returns the default mode for a channel not listed', () => {
      expect(service.getProcessingModeForChannel('UC123')).toBe('chunked');
    });

    it('returns full-context for a listed channel', () => {
      configsOf(service).youtubeTranscriptions.fullContextChannels = ['UC123'];

      expect(service.getProcessingModeForChannel('UC123')).toBe('full-context');
    });
  });
});
