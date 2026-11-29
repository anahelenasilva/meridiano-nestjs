import axios from 'axios';
import { mock } from 'jest-mock-extended';
import { ArticleIngestionService } from '../articles/ingestion/article-ingestion.service';
import { ConfigService } from '../config/config.service';
import { ProfilesService } from '../profiles/profiles.service';
import { FeedProfile } from '../shared/types/feed';
import { guardedAgents } from '../shared/helpers/private-address-guard';
import { ScraperService } from './scraper.service';

jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe('ScraperService.fetchArticleContentAndOgImage', () => {
  let service: ScraperService;

  beforeEach(() => {
    service = new ScraperService(
      mock<ArticleIngestionService>(),
      mock<ProfilesService>(),
      mock<ConfigService>(),
    );
  });

  afterEach(() => jest.clearAllMocks());

  it('extracts the title from og:title', async () => {
    mockedAxios.get.mockResolvedValue({
      data: `<html><head>
        <meta property="og:title" content="A Field Guide to Fable" />
        <title>ignored</title>
      </head><body><article><p>Body text that is long enough to parse.</p></article></body></html>`,
    });

    const result = await service.fetchArticleContentAndOgImage(
      'https://claude.com/blog/a-field-guide',
    );

    expect(result.title).toBe('A Field Guide to Fable');
  });

  it('falls back to the trimmed <title> when og:title is absent', async () => {
    mockedAxios.get.mockResolvedValue({
      data: `<html><head><title>
          Plain Title
        </title></head>
        <body><article><p>Body text that is long enough to parse.</p></article></body></html>`,
    });

    const result = await service.fetchArticleContentAndOgImage(
      'https://claude.com/blog/plain',
    );

    expect(result.title).toBe('Plain Title');
  });

  it('returns the content with a null title when the page has neither og:title nor <title>', async () => {
    mockedAxios.get.mockResolvedValue({
      data: `<html><body><article><p>Body text that is long enough to parse.</p></article></body></html>`,
    });

    const result = await service.fetchArticleContentAndOgImage(
      'https://claude.com/blog/untitled',
    );

    expect(result).toEqual({
      content: 'Body text that is long enough to parse.',
      ogImage: null,
      title: null,
    });
  });

  it('keeps the og:title when Readability finds no article', async () => {
    mockedAxios.get.mockResolvedValue({
      data: `<html><head><meta property="og:title" content="Empty Page" /></head><body></body></html>`,
    });

    const result = await service.fetchArticleContentAndOgImage(
      'https://claude.com/blog/empty',
    );

    expect(result).toEqual({
      content: null,
      ogImage: null,
      title: 'Empty Page',
    });
  });

  it('resolves a relative og:image against the page url', async () => {
    mockedAxios.get.mockResolvedValue({
      data: `<html><head><meta property="og:image" content="/images/cover.png" /></head>
        <body><article><p>Body text that is long enough to parse.</p></article></body></html>`,
    });

    const result = await service.fetchArticleContentAndOgImage(
      'https://claude.com/blog/cover',
    );

    expect(result.ogImage).toBe('https://claude.com/images/cover.png');
  });

  it('returns a null ogImage for an og:image tag without content', async () => {
    mockedAxios.get.mockResolvedValue({
      data: `<html><head><meta property="og:image" /></head>
        <body><article><p>Body text that is long enough to parse.</p></article></body></html>`,
    });

    const result = await service.fetchArticleContentAndOgImage(
      'https://claude.com/blog/no-cover',
    );

    expect(result.ogImage).toBeNull();
  });

  // Publishers such as TechCrunch refuse requests that don't look like a browser.
  it('requests the page with browser headers', async () => {
    mockedAxios.get.mockResolvedValue({ data: '<html></html>' });

    await service.fetchArticleContentAndOgImage('https://claude.com/blog/x');

    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://claude.com/blog/x',
      expect.objectContaining({
        headers: {
          'User-Agent': expect.stringMatching(/^Mozilla\/5\.0/),
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.5',
          'Accept-Encoding': 'gzip, deflate',
          Connection: 'keep-alive',
          'Upgrade-Insecure-Requests': '1',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'none',
          'Sec-Fetch-User': '?1',
          'Cache-Control': 'max-age=0',
          referer: 'https://www.google.com',
        },
      }),
    );
  });

  it('strips template indentation so markdown rendering never makes code blocks', async () => {
    mockedAxios.get.mockResolvedValue({
      data: `<html><body><article>
        <p>Body text that is long enough to parse as the article.</p>


					<div>
						Kirsten Korosec is a reporter and editor.
					</div>
      </article></body></html>`,
    });

    const result = await service.fetchArticleContentAndOgImage(
      'https://techcrunch.com/2026/11/25/fcc-approves-spacex-plan/',
    );

    expect(result.content).toBe(
      'Body text that is long enough to parse as the article.\n\nKirsten Korosec is a reporter and editor.',
    );
  });

  it('drops the TechCrunch affiliate disclaimer, author card and Most Popular block', async () => {
    mockedAxios.get.mockResolvedValue({
      data: `<html><body><article>
        <div class="is-style-default wp-block-tc23-author-card">Kirsten Korosec</div>
        <p>Body text that is long enough to parse as the article.</p>
        <p>The FCC has given SpaceX seven years to launch its first satellite.</p>
        <p class="affiliate-disclaimer-text">When you purchase through links in our articles, we may earn a small commission.</p>
        <div class="is-style-post-authors wp-block-tc23-author-card">
          <div class="wp-block-tc23-author-card-bio">Kirsten Korosec is a reporter and editor.</div>
          <div class="wp-block-button"><a href="/author/kirsten-korosec/">View Bio</a></div>
        </div>
        <div class="wp-block-techcrunch-most-popular-posts"><h2 id="h-most-popular">Most Popular</h2></div>
      </article></body></html>`,
    });

    const result = await service.fetchArticleContentAndOgImage(
      'https://techcrunch.com/2026/11/25/fcc-approves-spacex-plan/',
    );

    expect(result.content).toBe(
      'Body text that is long enough to parse as the article.\nThe FCC has given SpaceX seven years to launch its first satellite.',
    );
  });

  it('fetches the page through the private-address guard', async () => {
    mockedAxios.get.mockResolvedValue({ data: '<html></html>' });

    await service.fetchArticleContentAndOgImage('https://claude.com/blog/x');

    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://claude.com/blog/x',
      expect.objectContaining(guardedAgents),
    );
  });

  it('returns null title when the fetch throws', async () => {
    mockedAxios.get.mockRejectedValue(new Error('network down'));
    mockedAxios.isAxiosError.mockReturnValue(false);

    const result = await service.fetchArticleContentAndOgImage(
      'https://claude.com/blog/broken',
    );

    expect(result.title).toBeNull();
  });
});

describe('ScraperService.scrapeSingleArticle', () => {
  const ingestion = mock<ArticleIngestionService>();
  let service: ScraperService;

  beforeEach(() => {
    service = new ScraperService(
      ingestion,
      mock<ProfilesService>(),
      mock<ConfigService>(),
    );
    ingestion.articleExists.mockResolvedValue(false);
    ingestion.ingest.mockResolvedValue({ id: 'article-1' } as never);
  });

  afterEach(() => jest.clearAllMocks());

  it('fetches the page once and ingests the title and og:image it extracted as a manual source', async () => {
    mockedAxios.get.mockResolvedValue({
      data: `<html><head>
          <meta property="og:title" content="Guarded Fetches" />
          <meta property="og:image" content="https://claude.com/cover.png" />
        </head>
        <body><article><p>Body text that is long enough to parse.</p></article></body></html>`,
    });

    await service.scrapeSingleArticle(
      'https://claude.com/blog/guarded',
      FeedProfile.TECHNOLOGY,
    );

    expect(mockedAxios.get).toHaveBeenCalledTimes(1);
    expect(ingestion.ingest).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Guarded Fetches',
        imageUrl: 'https://claude.com/cover.png',
        source: { type: 'manual' },
      }),
    );
  });

  it('ingests a page without a title as "Untitled Article"', async () => {
    mockedAxios.get.mockResolvedValue({
      data: `<html><body><article><p>Body text that is long enough to parse.</p></article></body></html>`,
    });

    await service.scrapeSingleArticle(
      'https://claude.com/blog/untitled',
      FeedProfile.TECHNOLOGY,
    );

    expect(ingestion.ingest).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Untitled Article' }),
    );
  });

  it('returns null without fetching when the article already exists', async () => {
    ingestion.articleExists.mockResolvedValue(true);

    const result = await service.scrapeSingleArticle(
      'https://claude.com/blog/known',
      FeedProfile.TECHNOLOGY,
    );

    expect(result).toBeNull();
    expect(mockedAxios.get).not.toHaveBeenCalled();
  });

  it('throws when the page has no extractable content', async () => {
    mockedAxios.get.mockResolvedValue({ data: '<html><body></body></html>' });

    await expect(
      service.scrapeSingleArticle(
        'https://claude.com/blog/empty',
        FeedProfile.TECHNOLOGY,
      ),
    ).rejects.toThrow('Failed to extract article content');
    expect(ingestion.ingest).not.toHaveBeenCalled();
  });
});
