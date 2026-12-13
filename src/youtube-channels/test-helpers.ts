import { Category } from '../categories/category';
import { YoutubeChannel } from './domain/youtube-channel';

export const buildChannel = (
  overrides: Partial<YoutubeChannel> = {},
): YoutubeChannel => ({
  id: 'ch-1',
  channelId: 'UC123',
  name: 'Channel',
  url: 'https://youtube.com/channel/UC123',
  description: 'About the channel',
  enabled: true,
  maxVideos: 3,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  ...overrides,
});

export const buildCategory = (overrides: Partial<Category> = {}): Category => ({
  id: 'cat-1',
  name: 'Tech',
  color: '#123456',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});
