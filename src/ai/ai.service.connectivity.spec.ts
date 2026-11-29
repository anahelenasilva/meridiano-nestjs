import { ConfigService } from '../config/config.service';
import { AiService } from './ai.service';

describe('AiService testApiConnectivity', () => {
  let service: AiService;
  let deepseekChat: jest.Mock;
  let embed: jest.Mock;

  // Replaces the adapter and policy initializeClients would build, so the
  // probes reach mocks instead of the network.
  const setField = (name: string, value: unknown) =>
    Object.defineProperty(service, name, { value, writable: true });

  beforeEach(() => {
    service = new AiService({} as ConfigService);
    deepseekChat = jest.fn();
    embed = jest.fn();
    setField('deepseekAdapter', { chat: deepseekChat });
    setField('embedPolicyService', { embed });
  });

  it('returns both true when all APIs respond', async () => {
    deepseekChat.mockResolvedValue('OK');
    embed.mockResolvedValue([0.1, 0.2]);

    const result = await service.testApiConnectivity();

    expect(result).toEqual({ deepseek: true, embedding: true, errors: [] });
  });

  it('sends a fixed probe prompt to DeepSeek and a fixed probe text to the embedder', async () => {
    deepseekChat.mockResolvedValue('OK');
    embed.mockResolvedValue([0.1]);

    await service.testApiConnectivity();

    expect(deepseekChat).toHaveBeenCalledWith(
      'Respond with "OK" if you can read this.',
    );
    expect(embed).toHaveBeenCalledWith(
      'This is a test for embedding API connectivity.',
    );
  });

  it('reports deepseek failure with the error when adapter throws', async () => {
    deepseekChat.mockRejectedValue(new Error('deepseek down'));
    embed.mockResolvedValue([0.1]);

    const result = await service.testApiConnectivity();

    expect(result.deepseek).toBe(false);
    expect(result.embedding).toBe(true);
    expect(result.errors).toEqual(['Deepseek API error: Error: deepseek down']);
  });

  it('reports deepseek failure when the adapter returns an empty response', async () => {
    deepseekChat.mockResolvedValue('');
    embed.mockResolvedValue([0.1]);

    const result = await service.testApiConnectivity();

    expect(result.deepseek).toBe(false);
    expect(result.errors).toEqual(['Deepseek API returned null response']);
  });

  it('reports an uninitialized deepseek adapter without calling it', async () => {
    setField('deepseekAdapter', null);
    embed.mockResolvedValue([0.1]);

    const result = await service.testApiConnectivity();

    expect(result.deepseek).toBe(false);
    expect(result.errors).toEqual([
      'Deepseek API error: Error: Deepseek adapter not initialized',
    ]);
  });

  it('reports embedding failure when policy returns null', async () => {
    deepseekChat.mockResolvedValue('OK');
    embed.mockResolvedValue(null);

    const result = await service.testApiConnectivity();

    expect(result.deepseek).toBe(true);
    expect(result.embedding).toBe(false);
    expect(result.errors).toEqual([
      'Embedding API returned null or empty embedding',
    ]);
  });

  it('reports embedding failure when policy returns an empty embedding', async () => {
    deepseekChat.mockResolvedValue('OK');
    embed.mockResolvedValue([]);

    const result = await service.testApiConnectivity();

    expect(result.embedding).toBe(false);
    expect(result.errors).toEqual([
      'Embedding API returned null or empty embedding',
    ]);
  });

  it('reports an uninitialized embedding policy without calling it', async () => {
    deepseekChat.mockResolvedValue('OK');
    setField('embedPolicyService', null);

    const result = await service.testApiConnectivity();

    expect(result.embedding).toBe(false);
    expect(result.errors).toEqual([
      'Embedding API error: Error: Embedding adapter not initialized',
    ]);
  });

  it('reports both errors in order when both throw', async () => {
    deepseekChat.mockRejectedValue(new Error('deepseek down'));
    embed.mockRejectedValue(new Error('embed down'));

    const result = await service.testApiConnectivity();

    expect(result).toEqual({
      deepseek: false,
      embedding: false,
      errors: [
        'Deepseek API error: Error: deepseek down',
        'Embedding API error: Error: embed down',
      ],
    });
  });
});
