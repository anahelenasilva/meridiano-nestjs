import { mock } from 'jest-mock-extended';
import Parser from 'rss-parser';
import { ArticleIngestionService } from '../articles/ingestion/article-ingestion.service';
import { ConfigService } from '../config/config.service';
import { ProfilesService } from '../profiles/profiles.service';
import { FeedProfile, RSSFeed } from '../shared/types/feed';
import { ScraperService } from './scraper.service';

describe('ScraperService.scrapeFeedProfile RSS image', () => {
  const ingestion = mock<ArticleIngestionService>();
  const profiles = mock<ProfilesService>();
  const config = mock<ConfigService>();
  const parseURL = jest.spyOn(Parser.prototype, 'parseURL');
  let service: ScraperService;

  const rssFeed: RSSFeed = {
    url: 'https://lethain.com/feeds/',
    name: 'Will Larson',
    enabled: true,
  };

  beforeEach(() => {
    jest.useFakeTimers();
    service = new ScraperService(ingestion, profiles, config);
    config.getAppConfig.mockReturnValue({
      maxArticlesForScrapping: 2,
    } as ReturnType<ConfigService['getAppConfig']>);
    ingestion.articleExists.mockResolvedValue(false);
    profiles.getEnabledFeedsForProfile.mockReturnValue([rssFeed]);
    profiles.getEnabledSitemapSourcesForProfile.mockReturnValue([]);
    jest.spyOn(service, 'fetchArticleContentAndOgImage').mockResolvedValue({
      content: 'body',
      ogImage: 'https://lethain.com/og.png',
      title: 'Post Title',
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  afterAll(() => parseURL.mockRestore());

  // Parses the XML with the service's own parser, so its customFields shape the items.
  function givenFeedXml(itemXml: string) {
    const xml = `<?xml version="1.0"?>
      <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
        <channel>
          <title>Irrational Exuberance</title>
          <item>
            <title>A post</title>
            <link>https://lethain.com/post</link>
            ${itemXml}
          </item>
        </channel>
      </rss>`;
    parseURL.mockImplementationOnce(function (this: Parser) {
      return this.parseString(xml);
    });
  }

  // ScraperService waits 500 ms after each ingested article; advancing fake
  // timers while the call is pending makes that wait pass instantly.
  async function scrape() {
    const pending = service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);
    await jest.runAllTimersAsync();
    return pending;
  }

  function ingestedImageUrls() {
    return ingestion.ingest.mock.calls.map(([input]) => input.imageUrl);
  }

  it.each([
    [
      'an image enclosure',
      '<enclosure url="https://cdn.example/enclosure.jpg" type="image/jpeg" length="1"/>',
      'https://cdn.example/enclosure.jpg',
    ],
    [
      'a media:content with medium="image"',
      '<media:content url="https://cdn.example/media.jpg" medium="image"/>',
      'https://cdn.example/media.jpg',
    ],
    [
      'a media:content with an image type',
      '<media:content url="https://cdn.example/typed.png" type="image/png"/>',
      'https://cdn.example/typed.png',
    ],
    [
      'a media:thumbnail',
      '<media:thumbnail url="https://cdn.example/thumb.jpg"/>',
      'https://cdn.example/thumb.jpg',
    ],
    [
      'an image media:content listed after a video',
      `<media:content url="https://cdn.example/clip.mp4" medium="video" type="video/mp4"/>
       <media:content url="https://cdn.example/poster.jpg" medium="image"/>`,
      'https://cdn.example/poster.jpg',
    ],
  ])('ingests the url of %s as imageUrl', async (_label, itemXml, imageUrl) => {
    givenFeedXml(itemXml);

    await scrape();

    expect(ingestedImageUrls()).toEqual([imageUrl]);
  });

  it('prefers an image enclosure over media:content and media:thumbnail', async () => {
    givenFeedXml(`
      <media:thumbnail url="https://cdn.example/thumb.jpg"/>
      <media:content url="https://cdn.example/media.jpg" medium="image"/>
      <enclosure url="https://cdn.example/enclosure.jpg" type="image/jpeg"/>`);

    await scrape();

    expect(ingestedImageUrls()).toEqual(['https://cdn.example/enclosure.jpg']);
  });

  it('prefers an image media:content over media:thumbnail', async () => {
    givenFeedXml(`
      <media:thumbnail url="https://cdn.example/thumb.jpg"/>
      <media:content url="https://cdn.example/media.jpg" medium="image"/>`);

    await scrape();

    expect(ingestedImageUrls()).toEqual(['https://cdn.example/media.jpg']);
  });

  it.each([
    [
      'a podcast item with an audio enclosure',
      '<enclosure url="https://cdn.example/ep1.mp3" type="audio/mpeg" length="1"/>',
    ],
    [
      'an item whose enclosure has no type',
      '<enclosure url="https://cdn.example/file.bin"/>',
    ],
    [
      'an item whose only media:content is a video',
      '<media:content url="https://cdn.example/clip.mp4" medium="video" type="video/mp4"/>',
    ],
    [
      'an item whose media:content has neither medium nor type',
      '<media:content url="https://cdn.example/unknown"/>',
    ],
    [
      'an item whose image media:content has no url',
      '<media:content medium="image" type="image/jpeg"/>',
    ],
    ['an item whose media:thumbnail has no url', '<media:thumbnail/>'],
    ['an item without media', ''],
  ])('ingests the page og:image for %s', async (_label, itemXml) => {
    givenFeedXml(itemXml);

    await scrape();

    expect(ingestedImageUrls()).toEqual(['https://lethain.com/og.png']);
  });

  it('skips a media:content without attributes and falls back to media:thumbnail', async () => {
    givenFeedXml(`
      <media:content/>
      <media:thumbnail url="https://cdn.example/thumb.jpg"/>`);

    await scrape();

    expect(ingestedImageUrls()).toEqual(['https://cdn.example/thumb.jpg']);
  });

  it('falls back to media:content when the enclosure is audio', async () => {
    givenFeedXml(`
      <enclosure url="https://cdn.example/ep1.mp3" type="audio/mpeg"/>
      <media:content url="https://cdn.example/cover.jpg" medium="image"/>`);

    await scrape();

    expect(ingestedImageUrls()).toEqual(['https://cdn.example/cover.jpg']);
  });

  it('ingests no imageUrl when neither the item nor its page has an image', async () => {
    givenFeedXml(
      '<enclosure url="https://cdn.example/ep1.mp3" type="audio/mpeg"/>',
    );
    jest.spyOn(service, 'fetchArticleContentAndOgImage').mockResolvedValue({
      content: 'body',
      ogImage: null,
      title: 'Post Title',
    });

    await scrape();

    expect(ingestedImageUrls()).toEqual([undefined]);
  });
});
