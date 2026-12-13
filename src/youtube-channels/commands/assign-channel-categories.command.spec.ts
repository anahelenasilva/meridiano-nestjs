import { NotFoundException } from '@nestjs/common';
import { mock, mockReset } from 'jest-mock-extended';
import { FindOrCreateCategoriesCommand } from '../../categories/find-or-create-categories';
import { ChannelCategoriesService } from '../channel-categories.service';
import { buildCategory, buildChannel } from '../test-helpers';
import { YoutubeChannelsService } from '../youtube-channels.service';
import { AssignChannelCategoriesCommand } from './assign-channel-categories.command';

describe('AssignChannelCategoriesCommand', () => {
  const channels = mock<YoutubeChannelsService>();
  const findOrCreate = mock<FindOrCreateCategoriesCommand>();
  const channelCategories = mock<ChannelCategoriesService>();
  const command = new AssignChannelCategoriesCommand(
    channels,
    findOrCreate,
    channelCategories,
  );

  const tech = buildCategory();
  const news = buildCategory({ id: 'cat-2', name: 'News' });

  beforeEach(() => {
    mockReset(channels);
    mockReset(findOrCreate);
    mockReset(channelCategories);
  });

  it('throws NotFoundException naming the channel when it does not exist', async () => {
    channels.getChannelById.mockResolvedValue(null);

    await expect(command.execute('missing', ['Tech'])).rejects.toThrow(
      new NotFoundException('Channel with ID missing not found'),
    );
    expect(findOrCreate.execute).not.toHaveBeenCalled();
    expect(channelCategories.replaceChannelCategories).not.toHaveBeenCalled();
  });

  it('finds or creates the named categories', async () => {
    channels.getChannelById.mockResolvedValue(buildChannel());
    findOrCreate.execute.mockResolvedValue([tech, news]);

    await command.execute('ch-1', ['Tech', 'News']);

    expect(findOrCreate.execute).toHaveBeenCalledWith(['Tech', 'News']);
  });

  it('replaces the channel categories with the resolved ids', async () => {
    channels.getChannelById.mockResolvedValue(buildChannel());
    findOrCreate.execute.mockResolvedValue([tech, news]);

    await command.execute('ch-1', ['Tech', 'News']);

    expect(channelCategories.replaceChannelCategories).toHaveBeenCalledWith(
      'ch-1',
      ['cat-1', 'cat-2'],
    );
  });

  it('returns the categories stored for the channel after the replace', async () => {
    channels.getChannelById.mockResolvedValue(buildChannel());
    findOrCreate.execute.mockResolvedValue([tech, news]);
    channelCategories.getCategoriesForChannel.mockResolvedValue([news]);

    await expect(command.execute('ch-1', ['Tech', 'News'])).resolves.toEqual([
      news,
    ]);
    expect(channelCategories.getCategoriesForChannel).toHaveBeenCalledWith(
      'ch-1',
    );
  });

  it('clears the channel categories for an empty name list', async () => {
    channels.getChannelById.mockResolvedValue(buildChannel());
    findOrCreate.execute.mockResolvedValue([]);
    channelCategories.getCategoriesForChannel.mockResolvedValue([]);

    await expect(command.execute('ch-1', [])).resolves.toEqual([]);
    expect(channelCategories.replaceChannelCategories).toHaveBeenCalledWith(
      'ch-1',
      [],
    );
  });
});
