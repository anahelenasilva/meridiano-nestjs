import axios from 'axios';
import https from 'https';
import { mock } from 'jest-mock-extended';
import Parser from 'rss-parser';
import { ArticleIngestionService } from '../articles/ingestion/article-ingestion.service';
import { ConfigService } from '../config/config.service';
import { ProfilesService } from '../profiles/profiles.service';
import { FeedProfile, RSSFeed, SitemapSource } from '../shared/types/feed';
import { guardedAgents } from '../shared/helpers/private-address-guard';
import { ScraperService } from './scraper.service';
import * as sitemapFetcher from './sitemap-fetcher';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

jest.mock('./sitemap-fetcher');
const mockedFetchEntries =
  sitemapFetcher.fetchSitemapEntries as jest.MockedFunction<
    typeof sitemapFetcher.fetchSitemapEntries
  >;

describe('ScraperService.scrapeFeedProfile', () => {
  const ingestion = mock<ArticleIngestionService>();
  const profiles = mock<ProfilesService>();
  const config = mock<ConfigService>();
  const realParseURL = Parser.prototype.parseURL;
  const parseURL = jest.spyOn(Parser.prototype, 'parseURL');
  let service: ScraperService;

  const rssFeed: RSSFeed = {
    url: 'https://lethain.com/feeds/',
    name: 'Will Larson',
    enabled: true,
  };

  const sitemapSource: SitemapSource = {
    sitemapUrl: 'https://claude.com/sitemap.xml',
    urlPrefix: 'https://claude.com/blog/',
    name: 'Claude Blog',
    enabled: true,
  };

  // What the publisher emits: a feed <title> that differs from the config name.
  const publisherFeed = {
    title: 'Irrational Exuberance',
    items: [
      {
        link: 'https://lethain.com/post',
        title: 'A post',
        pubDate: 'Mon, 24 Aug 2026 10:00:00 GMT',
      },
    ],
  };

  function givenSources(feeds: RSSFeed[], sitemaps: SitemapSource[]) {
    profiles.getEnabledFeedsForProfile.mockReturnValue(feeds);
    profiles.getEnabledSitemapSourcesForProfile.mockReturnValue(sitemaps);
  }

  function ingestedSources() {
    return ingestion.ingest.mock.calls.map(([input]) => input.source);
  }

  beforeEach(() => {
    service = new ScraperService(ingestion, profiles, config);
    config.getAppConfig.mockReturnValue({
      maxArticlesForScrapping: 2,
    } as ReturnType<ConfigService['getAppConfig']>);
    ingestion.articleExists.mockResolvedValue(false);
    parseURL.mockResolvedValue(publisherFeed as never);
    mockedFetchEntries.mockResolvedValue([]);
    jest.spyOn(service, 'fetchArticleContentAndOgImage').mockResolvedValue({
      content: 'body',
      ogImage: null,
      title: 'Post Title',
    });
  });

  afterEach(() => jest.clearAllMocks());

  afterAll(() => parseURL.mockRestore());

  it('reports no sources and scrapes nothing for a profile without sources', async () => {
    givenSources([], []);

    const result = await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(result).toEqual({ status: 'no_sources' });
    expect(parseURL).not.toHaveBeenCalled();
    expect(mockedFetchEntries).not.toHaveBeenCalled();
  });

  it('scrapes RSS feeds and sitemap sources in one call', async () => {
    givenSources([rssFeed], [sitemapSource]);
    mockedFetchEntries.mockResolvedValue([
      { url: 'https://claude.com/blog/new', lastmod: new Date('2026-08-01') },
    ]);

    const result = await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(result).toMatchObject({
      status: 'scraped',
      rss: { newArticles: 1, errors: 0 },
      sitemap: { newArticles: 1, errors: 0 },
    });
    expect(ingestedSources()).toEqual([
      { type: 'rss', feedName: 'Will Larson' },
      { type: 'sitemap', feedName: 'Claude Blog' },
    ]);
  });

  it('scrapes a profile that has only sitemap sources', async () => {
    givenSources([], [sitemapSource]);
    mockedFetchEntries.mockResolvedValue([
      { url: 'https://claude.com/blog/new', lastmod: new Date('2026-08-01') },
    ]);

    const result = await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(result).toMatchObject({
      status: 'scraped',
      rss: { newArticles: 0 },
      sitemap: { newArticles: 1 },
    });
    expect(parseURL).not.toHaveBeenCalled();
  });

  it('names the Article Source from the configured feed name, not the publisher title', async () => {
    givenSources([rssFeed], []);

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(ingestedSources()).toEqual([
      { type: 'rss', feedName: 'Will Larson' },
    ]);
  });

  function ingestedUrls() {
    return ingestion.ingest.mock.calls.map(([input]) => input.url);
  }

  it('ingests at most maxArticlesForScrapping items per feed', async () => {
    givenSources([rssFeed], []);
    parseURL.mockResolvedValue({
      items: [
        { link: 'https://lethain.com/1', title: 'One' },
        { link: 'https://lethain.com/2', title: 'Two' },
        { link: 'https://lethain.com/3', title: 'Three' },
      ],
    } as never);

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(ingestedUrls()).toEqual([
      'https://lethain.com/1',
      'https://lethain.com/2',
    ]);
  });

  it('skips an entry without a link and titles one without a title "No Title"', async () => {
    givenSources([rssFeed], []);
    parseURL.mockResolvedValue({
      items: [{ title: 'Linkless' }, { link: 'https://lethain.com/untitled' }],
    } as never);

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(ingestion.ingest).toHaveBeenCalledTimes(1);
    expect(ingestion.ingest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://lethain.com/untitled',
        title: 'No Title',
      }),
    );
  });

  it('ingests an RSS entry with the og:image of its page', async () => {
    givenSources([rssFeed], []);
    jest.spyOn(service, 'fetchArticleContentAndOgImage').mockResolvedValue({
      content: 'body',
      ogImage: 'https://lethain.com/og.png',
      title: 'Post Title',
    });

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(ingestion.ingest).toHaveBeenCalledWith(
      expect.objectContaining({ imageUrl: 'https://lethain.com/og.png' }),
    );
  });

  function givenEpisodeWithTranscripts(
    transcripts: { $: { url?: string; type: string } }[],
  ) {
    parseURL.mockResolvedValue({
      title: 'And Someday Came',
      items: [
        {
          link: 'https://rss.com/podcasts/and-someday-came/3181774',
          title: 'I traded money for time',
          pubDate: 'Thu, 01 Oct 2026 17:07:03 GMT',
          podcastTranscripts: transcripts,
        },
      ],
    } as never);
  }

  const vttTranscript = {
    $: { url: 'https://transcripts.example/ep1.vtt', type: 'text/vtt' },
  };

  function ingestedContents() {
    return ingestion.ingest.mock.calls.map(([input]) => input.content);
  }

  it('ingests the show notes followed by the transcript when an entry has a VTT transcript', async () => {
    givenSources([rssFeed], []);
    givenEpisodeWithTranscripts([vttTranscript]);
    mockedAxios.get.mockResolvedValue({
      data: "WEBVTT\n\n00:00:00.280 --> 00:00:04.560\nHi, I'm Maggie.",
    });

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://transcripts.example/ep1.vtt',
      expect.objectContaining({ responseType: 'text', ...guardedAgents }),
    );
    expect(ingestedContents()).toEqual([
      "body\n\nTranscript:\nHi, I'm Maggie.",
    ]);
  });

  it('fetches the VTT transcript when the feed lists another format first', async () => {
    givenSources([rssFeed], []);
    givenEpisodeWithTranscripts([
      {
        $: {
          url: 'https://transcripts.example/ep1.srt',
          type: 'application/srt',
        },
      },
      vttTranscript,
    ]);
    mockedAxios.get.mockResolvedValue({
      data: 'WEBVTT\n\n00:00:00.280 --> 00:00:04.560\nHello.',
    });

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(mockedAxios.get).toHaveBeenCalledTimes(1);
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://transcripts.example/ep1.vtt',
      expect.anything(),
    );
  });

  it('ingests the show notes alone without a fetch when the entry has no VTT transcript', async () => {
    givenSources([rssFeed], []);
    givenEpisodeWithTranscripts([
      {
        $: {
          url: 'https://transcripts.example/ep1.srt',
          type: 'application/srt',
        },
      },
    ]);

    const result = await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(mockedAxios.get).not.toHaveBeenCalled();
    expect(ingestedContents()).toEqual(['body']);
    expect(result).toMatchObject({ rss: { newArticles: 1, errors: 0 } });
  });

  it('skips a VTT entry without a url and fetches the next VTT transcript', async () => {
    givenSources([rssFeed], []);
    givenEpisodeWithTranscripts([{ $: { type: 'text/vtt' } }, vttTranscript]);
    mockedAxios.get.mockResolvedValue({
      data: 'WEBVTT\n\n00:00:00.280 --> 00:00:04.560\nHello.',
    });

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(ingestedContents()).toEqual(['body\n\nTranscript:\nHello.']);
  });

  it.each([
    [
      'the transcript fetch fails',
      () => mockedAxios.get.mockRejectedValue(new Error('timeout')),
    ],
    [
      'the transcript has no cues',
      () => mockedAxios.get.mockResolvedValue({ data: 'WEBVTT\n' }),
    ],
  ])(
    'ingests the show notes alone and counts no error when %s',
    async (_label, givenTranscriptResponse) => {
      givenSources([rssFeed], []);
      givenEpisodeWithTranscripts([vttTranscript]);
      givenTranscriptResponse();

      const result = await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

      expect(ingestedContents()).toEqual(['body']);
      expect(result).toMatchObject({
        rss: { newArticles: 1, errors: 0 },
      });
    },
  );

  it('skips an episode whose page fails to extract without fetching its transcript', async () => {
    givenSources([rssFeed], []);
    givenEpisodeWithTranscripts([vttTranscript]);
    jest
      .spyOn(service, 'fetchArticleContentAndOgImage')
      .mockResolvedValue({ content: null, ogImage: null, title: null });

    const result = await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(mockedAxios.get).not.toHaveBeenCalled();
    expect(ingestion.ingest).not.toHaveBeenCalled();
    expect(result).toMatchObject({ rss: { newArticles: 0, errors: 1 } });
  });

  it('counts an RSS error and still scrapes sitemaps when a feed fails', async () => {
    givenSources([rssFeed], [sitemapSource]);
    parseURL.mockRejectedValue(new Error('feed 500'));
    mockedFetchEntries.mockResolvedValue([
      { url: 'https://claude.com/blog/new', lastmod: new Date('2026-08-01') },
    ]);

    const result = await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(result).toMatchObject({
      status: 'scraped',
      rss: { newArticles: 0, errors: 1 },
      sitemap: { newArticles: 1, errors: 0 },
    });
  });

  it('requests RSS feeds with a browser User-Agent', async () => {
    givenSources([rssFeed], []);
    parseURL.mockImplementationOnce(function (this: Parser, feedUrl: string) {
      return realParseURL.call(this, feedUrl) as ReturnType<Parser['parseURL']>;
    });
    const get = jest.spyOn(https, 'get').mockImplementation(((
      _options: unknown,
      onResponse: (res: { statusCode: number; headers: object }) => void,
    ) => {
      onResponse({ statusCode: 403, headers: {} });
      return { on: jest.fn() };
    }) as unknown as typeof https.get);

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(get).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({
          'User-Agent': expect.stringMatching(/^Mozilla\/5\.0/),
        }),
      }),
      expect.any(Function),
    );
    get.mockRestore();
  });

  it('ingests sitemap entries newest-first, capped at maxArticlesForScrapping', async () => {
    givenSources([], [sitemapSource]);
    mockedFetchEntries.mockResolvedValue([
      { url: 'https://claude.com/blog/old', lastmod: new Date('2026-01-01') },
      { url: 'https://claude.com/blog/new', lastmod: new Date('2026-08-01') },
      { url: 'https://claude.com/blog/mid', lastmod: new Date('2026-05-01') },
    ]);

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(ingestedUrls()).toEqual([
      'https://claude.com/blog/new',
      'https://claude.com/blog/mid',
    ]);
  });

  it('sorts sitemap entries without a lastmod after dated ones', async () => {
    givenSources([], [sitemapSource]);
    mockedFetchEntries.mockResolvedValue([
      { url: 'https://claude.com/blog/old', lastmod: new Date('2026-01-01') },
      { url: 'https://claude.com/blog/undated', lastmod: null },
      { url: 'https://claude.com/blog/new', lastmod: new Date('2026-08-01') },
    ]);

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(ingestedUrls()).toEqual([
      'https://claude.com/blog/new',
      'https://claude.com/blog/old',
    ]);
  });

  it('ingests a sitemap entry with its lastmod date, extracted title and og:image', async () => {
    givenSources([], [sitemapSource]);
    mockedFetchEntries.mockResolvedValue([
      {
        url: 'https://claude.com/blog/new',
        lastmod: new Date('2026-08-01T00:00:00.000Z'),
      },
    ]);
    jest.spyOn(service, 'fetchArticleContentAndOgImage').mockResolvedValue({
      content: 'body',
      ogImage: 'https://claude.com/og.png',
      title: 'Post Title',
    });

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(ingestion.ingest).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Post Title',
        publishedDate: new Date('2026-08-01T00:00:00.000Z'),
        imageUrl: 'https://claude.com/og.png',
      }),
    );
  });

  it('skips a sitemap article whose page fails to extract and counts an error', async () => {
    givenSources([], [sitemapSource]);
    mockedFetchEntries.mockResolvedValue([
      { url: 'https://claude.com/blog/new', lastmod: new Date('2026-08-01') },
    ]);
    jest
      .spyOn(service, 'fetchArticleContentAndOgImage')
      .mockResolvedValue({ content: null, ogImage: null, title: null });

    const result = await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(ingestion.ingest).not.toHaveBeenCalled();
    expect(result).toMatchObject({ sitemap: { newArticles: 0, errors: 1 } });
  });

  it('skips urls that already exist', async () => {
    givenSources([rssFeed], [sitemapSource]);
    mockedFetchEntries.mockResolvedValue([
      { url: 'https://claude.com/blog/new', lastmod: new Date('2026-08-01') },
    ]);
    ingestion.articleExists.mockResolvedValue(true);

    await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(ingestion.ingest).not.toHaveBeenCalled();
  });

  it('counts a sitemap error when a sitemap fetch throws', async () => {
    givenSources([], [sitemapSource]);
    mockedFetchEntries.mockRejectedValue(new Error('sitemap 500'));

    const result = await service.scrapeFeedProfile(FeedProfile.TECHNOLOGY);

    expect(result).toMatchObject({
      status: 'scraped',
      sitemap: { newArticles: 0, errors: 1 },
    });
  });
});
