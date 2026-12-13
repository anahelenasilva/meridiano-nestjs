import { mock, mockReset } from 'jest-mock-extended';
import { buildCategory, buildChannel } from '../test-helpers';
import { YoutubeChannelsService } from '../youtube-channels.service';
import { AssignChannelCategoriesCommand } from './assign-channel-categories.command';
import {
  CreateYoutubeChannelCommand,
  CreateYoutubeChannelInput,
} from './create-youtube-channel.command';

describe('CreateYoutubeChannelCommand', () => {
  const channels = mock<YoutubeChannelsService>();
  const assign = mock<AssignChannelCategoriesCommand>();
  const command = new CreateYoutubeChannelCommand(channels, assign);

  const channel = buildChannel();
  const input: CreateYoutubeChannelInput = {
    channelId: 'UC123',
    name: 'Channel',
    url: 'https://youtube.com/channel/UC123',
    description: 'About the channel',
    enabled: true,
    maxVideos: 3,
  };

  beforeEach(() => {
    mockReset(channels);
    mockReset(assign);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    channels.createChannel.mockResolvedValue(channel);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates the channel with every input field in order', async () => {
    await command.execute(input);

    expect(channels.createChannel).toHaveBeenCalledWith(
      'UC123',
      'Channel',
      'https://youtube.com/channel/UC123',
      'About the channel',
      true,
      3,
    );
  });

  it('passes an undefined maxVideos through', async () => {
    await command.execute({ ...input, maxVideos: undefined });

    expect(channels.createChannel).toHaveBeenCalledWith(
      'UC123',
      'Channel',
      'https://youtube.com/channel/UC123',
      'About the channel',
      true,
      undefined,
    );
  });

  it('returns the channel with no categories when none are named', async () => {
    await expect(command.execute(input)).resolves.toEqual({
      success: true,
      message: 'Channel created successfully',
      channel,
      categories: [],
    });
    expect(assign.execute).not.toHaveBeenCalled();
  });

  it('skips category assignment for an empty name list', async () => {
    const result = await command.execute({ ...input, categoryNames: [] });

    expect(result.categories).toEqual([]);
    expect(assign.execute).not.toHaveBeenCalled();
  });

  it('assigns the named categories to the new channel and returns them', async () => {
    const tech = buildCategory();
    assign.execute.mockResolvedValue([tech]);

    const result = await command.execute({ ...input, categoryNames: ['Tech'] });

    expect(assign.execute).toHaveBeenCalledWith('ch-1', ['Tech']);
    expect(result.categories).toEqual([tech]);
  });

  it('logs and rethrows when the channel cannot be created', async () => {
    const failure = new Error('duplicate channel');
    channels.createChannel.mockRejectedValue(failure);

    await expect(
      command.execute({ ...input, categoryNames: ['Tech'] }),
    ).rejects.toBe(failure);
    expect(console.error).toHaveBeenCalledWith(
      'Error creating channel:',
      failure,
    );
    expect(assign.execute).not.toHaveBeenCalled();
  });

  it('logs the created channel id and rethrows when category assignment fails', async () => {
    const failure = new Error('category insert failed');
    assign.execute.mockRejectedValue(failure);

    await expect(
      command.execute({ ...input, categoryNames: ['Tech'] }),
    ).rejects.toBe(failure);
    expect(console.error).toHaveBeenCalledWith(
      'Channel ch-1 was created but category assignment failed:',
      failure,
    );
  });
});
