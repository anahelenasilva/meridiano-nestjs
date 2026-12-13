import { mock, mockReset } from 'jest-mock-extended';
import { CategoryResponseDto } from '../../categories/category';
import { ChannelCategoriesService } from '../channel-categories.service';
import { buildCategory, buildChannel } from '../test-helpers';
import { YoutubeChannelsService } from '../youtube-channels.service';
import { GetYoutubeChannelsQuery } from './get-youtube-channels.query';

describe('GetYoutubeChannelsQuery', () => {
  const channels = mock<YoutubeChannelsService>();
  const channelCategories = mock<ChannelCategoriesService>();
  const query = new GetYoutubeChannelsQuery(channels, channelCategories);

  beforeEach(() => {
    mockReset(channels);
    mockReset(channelCategories);
    channelCategories.getCategoriesForChannels.mockResolvedValue(new Map());
  });

  it('looks up categories for every channel id in one call', async () => {
    channels.getAllChannels.mockResolvedValue([
      buildChannel(),
      buildChannel({ id: 'ch-2' }),
    ]);

    await query.execute();

    expect(channelCategories.getCategoriesForChannels).toHaveBeenCalledTimes(1);
    expect(channelCategories.getCategoriesForChannels).toHaveBeenCalledWith([
      'ch-1',
      'ch-2',
    ]);
  });

  it('maps each channel to its response fields', async () => {
    channels.getAllChannels.mockResolvedValue([buildChannel()]);

    await expect(query.execute()).resolves.toStrictEqual([
      {
        id: 'ch-1',
        channelId: 'UC123',
        url: 'https://youtube.com/channel/UC123',
        name: 'Channel',
        description: 'About the channel',
        enabled: true,
        maxVideos: 3,
        categories: [],
      },
    ]);
  });

  it('turns a null description into an empty string and keeps a null maxVideos', async () => {
    channels.getAllChannels.mockResolvedValue([
      buildChannel({ description: null, maxVideos: null }),
    ]);

    const [channel] = await query.execute();

    expect(channel.description).toBe('');
    expect(channel.maxVideos).toBeNull();
  });

  it('attaches each channel its own categories as response DTOs', async () => {
    const tech = buildCategory();
    const news = buildCategory({ id: 'cat-2', name: 'News', color: '#abcdef' });
    channels.getAllChannels.mockResolvedValue([
      buildChannel(),
      buildChannel({ id: 'ch-2' }),
    ]);
    channelCategories.getCategoriesForChannels.mockResolvedValue(
      new Map([
        ['ch-1', [tech, news]],
        ['ch-2', [news]],
      ]),
    );

    const [first, second] = await query.execute();

    expect(first.categories).toStrictEqual([
      new CategoryResponseDto(tech),
      new CategoryResponseDto(news),
    ]);
    expect(second.categories).toEqual([
      { id: 'cat-2', name: 'News', color: '#abcdef' },
    ]);
    expect(second.categories[0]).toBeInstanceOf(CategoryResponseDto);
  });

  it('gives a channel missing from the category map no categories', async () => {
    channels.getAllChannels.mockResolvedValue([buildChannel({ id: 'ch-9' })]);
    channelCategories.getCategoriesForChannels.mockResolvedValue(
      new Map([['ch-1', [buildCategory()]]]),
    );

    const [channel] = await query.execute();

    expect(channel.categories).toEqual([]);
  });

  it('returns an empty list when there are no channels', async () => {
    channels.getAllChannels.mockResolvedValue([]);

    await expect(query.execute()).resolves.toEqual([]);
    expect(channelCategories.getCategoriesForChannels).toHaveBeenCalledWith([]);
  });
});
