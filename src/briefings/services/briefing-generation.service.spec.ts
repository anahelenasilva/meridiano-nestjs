import { Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { mock } from 'jest-mock-extended';
import { AiService } from '../../ai/ai.service';
import { BriefingCandidate, DBArticle } from '../../articles/article.entity';
import { ArticlesService } from '../../articles/articles.service';
import { ConfigService } from '../../config/config.service';
import { ProfilesService } from '../../profiles/profiles.service';
import { FeedConfiguration, FeedProfile } from '../../shared/types/feed';
import { ArticleClusterer } from '../article-clusterer';
import { BriefingsService } from '../briefings.service';
import { BriefingGenerationService } from './briefing-generation.service';

function createArticle(overrides: Partial<DBArticle> = {}): DBArticle {
  const base: DBArticle = {
    id: 'article-1',
    url: 'https://example.com/a',
    title: 'Test Article',
    published_date: new Date('2025-01-01'),
    feed_source: 'feed',
    raw_content: '',
    processed_content: 'Processed body for briefing.',
    impact_rating: 8,
    feed_profile: FeedProfile.DEFAULT,
    created_at: new Date('2025-01-01'),
  };
  return { ...base, ...overrides };
}

function createCandidate(
  overrides: Partial<BriefingCandidate> = {},
): BriefingCandidate {
  return { ...createArticle(), embedding: [0, 0, 0, 0], ...overrides };
}

describe('BriefingGenerationService', () => {
  let service: BriefingGenerationService;
  let clusterer: ArticleClusterer;
  const mockArticlesService = mock<ArticlesService>();
  const mockBriefingsService = mock<BriefingsService>();
  const mockAiService = mock<AiService>();
  const mockConfigService = mock<ConfigService>();
  const mockProfilesService = mock<ProfilesService>();

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BriefingGenerationService,
        ArticleClusterer,
        { provide: ArticlesService, useValue: mockArticlesService },
        { provide: BriefingsService, useValue: mockBriefingsService },
        { provide: AiService, useValue: mockAiService },
        { provide: ConfigService, useValue: mockConfigService },
        { provide: ProfilesService, useValue: mockProfilesService },
      ],
    }).compile();

    service = module.get<BriefingGenerationService>(BriefingGenerationService);
    clusterer = module.get<ArticleClusterer>(ArticleClusterer);
  });

  // Briefing and processing config with a minimum of 2 articles, so tests
  // control the pool size and the requested k.
  function givenClustersQtd(clustersQtd: number) {
    mockConfigService.getBriefingConfig.mockReturnValue({
      feedProfile: FeedProfile.DEFAULT,
      lookbackHours: 24,
      minArticles: 2,
      clustersQtd,
      articlesPerPage: 15,
      customPrompts: undefined,
    });
    mockConfigService.getProcessingConfig.mockReturnValue({
      briefingArticleLookbackHours: 24,
      minArticlesForBriefing: 2,
      articlesPerPage: 15,
      clustersQtd,
      clusterAnalysisDelayMs: 0,
      articleProcessingDelayMs: 1000,
    });
  }

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('analyzeCluster filters articles with null processed_content before building prompt', async () => {
    const embedding = (x: number, y: number) => [x, y, x + 0.1, y + 0.1];

    const validArticle = (id: string, x: number, y: number) =>
      createCandidate({
        id,
        processed_content: `content-${id}`,
        embedding: embedding(x, y),
      });

    const articles = [
      validArticle('a1', 0.1, 0.2),
      validArticle('a2', 0.3, 0.4),
      createCandidate({
        id: 'a3',
        processed_content: null,
        embedding: embedding(0.5, 0.6),
      }),
      createCandidate({
        id: 'a4',
        processed_content: undefined,
        embedding: embedding(0.7, 0.8),
      }),
    ];

    givenClustersQtd(2);
    mockArticlesService.getArticlesForBriefing.mockResolvedValue(articles);
    mockProfilesService.getPromptsForProfile.mockReturnValue({
      clusterAnalysis: undefined,
      briefSynthesis: undefined,
      customBriefing: undefined,
    });
    mockConfigService.getPrompt.mockReturnValue('{cluster_summaries_text}');
    mockConfigService.formatPrompt.mockImplementation((template, vars) =>
      template
        .replace(
          '{cluster_summaries_text}',
          (vars as Record<string, string>).cluster_summaries_text ?? '',
        )
        .replace(
          '{cluster_analyses_text}',
          (vars as Record<string, string>).cluster_analyses_text ?? '',
        )
        .replace('{feed_profile}', ''),
    );
    mockAiService.callChatOrThrow.mockResolvedValue('cluster-analysis-text');
    mockBriefingsService.saveBrief.mockResolvedValue('brief-uuid');

    await service.generateBrief(FeedProfile.DEFAULT);

    const clusterAnalysisCalls =
      mockAiService.callChatOrThrow.mock.calls.filter(
        ([prompt]) => !prompt.includes('cluster-analysis-text'),
      );
    for (const [prompt] of clusterAnalysisCalls) {
      expect(prompt).not.toContain('- null');
      expect(prompt).not.toContain('- undefined');
    }
  });

  it('analyzeCluster returns null without calling AI when all articles have null processed_content', async () => {
    const embedding = (x: number, y: number) => [x, y, x + 0.1, y + 0.1];

    const articles = [
      createCandidate({
        id: 'a1',
        processed_content: null,
        embedding: embedding(0.1, 0.2),
      }),
      createCandidate({
        id: 'a2',
        processed_content: null,
        embedding: embedding(0.3, 0.4),
      }),
      createCandidate({
        id: 'a3',
        processed_content: undefined,
        embedding: embedding(0.5, 0.6),
      }),
      createCandidate({
        id: 'a4',
        processed_content: undefined,
        embedding: embedding(0.7, 0.8),
      }),
    ];

    givenClustersQtd(2);
    mockArticlesService.getArticlesForBriefing.mockResolvedValue(articles);

    const result = await service.generateBrief(FeedProfile.DEFAULT);

    expect(result.success).toBe(false);
    expect(mockAiService.callChatOrThrow).not.toHaveBeenCalled();
  });

  it('builds the brief from one cluster when there are too few articles for two', async () => {
    givenClustersQtd(10);
    mockArticlesService.getArticlesForBriefing.mockResolvedValue([
      createCandidate({ id: 'a1', embedding: [0.1, 0.2] }),
      createCandidate({ id: 'a2', embedding: [0.9, 0.8] }),
      createCandidate({ id: 'a3', embedding: [0.5, 0.5] }),
    ]);
    mockProfilesService.getPromptsForProfile.mockReturnValue({});
    mockConfigService.getPrompt.mockReturnValue('prompt');
    mockConfigService.formatPrompt.mockReturnValue('prompt');
    mockAiService.callChatOrThrow.mockResolvedValue('analysis');
    mockBriefingsService.saveBrief.mockResolvedValue('brief-uuid');

    const result = await service.generateBrief(FeedProfile.DEFAULT);

    expect(result).toMatchObject({
      success: true,
      stats: { articlesAnalyzed: 3, clustersGenerated: 1, clustersUsed: 1 },
    });
  });

  describe('when the chat call fails', () => {
    const providerError = new Error('503 Service Unavailable');

    beforeEach(() => {
      givenClustersQtd(10);
      mockArticlesService.getArticlesForBriefing.mockResolvedValue([
        createCandidate({ id: 'a1', embedding: [0.1, 0.2] }),
        createCandidate({ id: 'a2', embedding: [0.9, 0.8] }),
        createCandidate({ id: 'a3', embedding: [0.5, 0.5] }),
      ]);
      mockProfilesService.getPromptsForProfile.mockReturnValue({});
      mockConfigService.getPrompt.mockReturnValue('prompt');
      mockConfigService.formatPrompt.mockReturnValue('prompt');
    });

    it('generateBrief skips a cluster whose analysis fails and briefs from the rest', async () => {
      jest.spyOn(clusterer, 'cluster').mockReturnValue([
        { label: 0, articleIds: ['a1'] },
        { label: 1, articleIds: ['a2', 'a3'] },
      ]);
      mockAiService.callChatOrThrow
        .mockRejectedValueOnce(providerError)
        .mockResolvedValueOnce('analysis')
        .mockResolvedValueOnce('brief');
      mockBriefingsService.saveBrief.mockResolvedValue('brief-uuid');

      const result = await service.generateBrief(FeedProfile.DEFAULT);

      expect(result).toMatchObject({
        success: true,
        stats: { clustersGenerated: 2, clustersUsed: 1 },
      });
    });

    it('generateBrief fails without saving when every cluster analysis fails', async () => {
      mockAiService.callChatOrThrow.mockRejectedValue(providerError);

      const result = await service.generateBrief(FeedProfile.DEFAULT);

      expect(result).toEqual({
        success: false,
        error: 'No meaningful clusters found or analyzed.',
      });
      expect(mockBriefingsService.saveBrief).not.toHaveBeenCalled();
    });

    it('generateBrief rejects with the provider error from brief synthesis', async () => {
      mockAiService.callChatOrThrow
        .mockResolvedValueOnce('analysis')
        .mockRejectedValueOnce(providerError);

      await expect(service.generateBrief(FeedProfile.DEFAULT)).rejects.toBe(
        providerError,
      );
      expect(mockBriefingsService.saveBrief).not.toHaveBeenCalled();
    });

    it('generateCustomBrief rejects with the provider error from the brief content', async () => {
      mockArticlesService.getArticlesByIds.mockResolvedValue([
        createArticle({ id: 'article-1', title: 'First' }),
      ]);
      mockConfigService.getCustomBriefPrompt.mockReturnValue('brief prompt');
      mockAiService.callChatOrThrow.mockRejectedValue(providerError);

      await expect(
        service.generateCustomBrief(['article-1'], FeedProfile.DEFAULT),
      ).rejects.toBe(providerError);
      expect(mockBriefingsService.saveBrief).not.toHaveBeenCalled();
    });
  });

  describe('briefing window', () => {
    const profileWithWindow: FeedConfiguration = {
      profile: FeedProfile.TECHNOLOGY,
      rssFeeds: [],
      briefing: { lookbackHours: 720, minArticles: 3 },
    };

    beforeEach(() => {
      givenClustersQtd(10);
      mockArticlesService.getArticlesForBriefing.mockResolvedValue([]);
    });

    it("uses the profile's window when the call passes none", async () => {
      mockProfilesService.getFeedConfig.mockReturnValue(profileWithWindow);

      await service.generateBrief(FeedProfile.TECHNOLOGY);

      expect(mockConfigService.getBriefingConfig).toHaveBeenCalledWith(
        expect.objectContaining({ lookbackHours: 720, minArticles: 3 }),
      );
    });

    it("prefers a window passed in the call over the profile's", async () => {
      mockProfilesService.getFeedConfig.mockReturnValue(profileWithWindow);

      await service.generateBrief(FeedProfile.TECHNOLOGY, {
        lookbackHours: 48,
      });

      expect(mockConfigService.getBriefingConfig).toHaveBeenCalledWith(
        expect.objectContaining({ lookbackHours: 48, minArticles: 3 }),
      );
    });

    it("loads articles over the profile's lookback and briefs from its minimum", async () => {
      mockProfilesService.getFeedConfig.mockReturnValue(profileWithWindow);
      mockConfigService.getBriefingConfig.mockImplementation((options) => ({
        feedProfile: FeedProfile.TECHNOLOGY,
        lookbackHours: options?.lookbackHours || 24,
        minArticles: options?.minArticles || 5,
        clustersQtd: 10,
        articlesPerPage: 15,
        customPrompts: undefined,
      }));
      mockArticlesService.getArticlesForBriefing.mockResolvedValue([
        createCandidate({ id: 'a1', embedding: [0.1, 0.2] }),
        createCandidate({ id: 'a2', embedding: [0.9, 0.8] }),
        createCandidate({ id: 'a3', embedding: [0.5, 0.5] }),
      ]);
      mockProfilesService.getPromptsForProfile.mockReturnValue({});
      mockConfigService.getPrompt.mockReturnValue('prompt');
      mockConfigService.formatPrompt.mockReturnValue('prompt');
      mockAiService.callChatOrThrow.mockResolvedValue('analysis');
      mockBriefingsService.saveBrief.mockResolvedValue('brief-uuid');

      const result = await service.generateBrief(FeedProfile.TECHNOLOGY);

      expect(mockArticlesService.getArticlesForBriefing).toHaveBeenCalledWith(
        720,
        FeedProfile.TECHNOLOGY,
      );
      expect(result).toMatchObject({
        success: true,
        stats: { articlesAnalyzed: 3 },
      });
    });

    it('leaves the window to the global defaults when the profile has no config', async () => {
      mockProfilesService.getFeedConfig.mockReturnValue(undefined);

      await service.generateBrief(FeedProfile.DEFAULT);

      expect(mockConfigService.getBriefingConfig).toHaveBeenCalledWith(
        expect.objectContaining({
          lookbackHours: undefined,
          minArticles: undefined,
        }),
      );
    });
  });

  it('generateCustomBrief saves the brief when title generation fails', async () => {
    mockArticlesService.getArticlesByIds.mockResolvedValue([
      createArticle({ id: 'article-1', title: 'First' }),
      createArticle({ id: 'article-2', title: 'Second' }),
    ]);
    mockProfilesService.getPromptsForProfile.mockReturnValue({
      customBriefing: 'Default custom brief prompt',
    });
    mockConfigService.getCustomBriefPrompt.mockReturnValue('brief prompt');
    mockAiService.callChatOrThrow
      .mockResolvedValueOnce('# Custom Brief')
      .mockRejectedValueOnce(new Error('title model unavailable'));
    mockBriefingsService.saveBrief.mockResolvedValue('brief-uuid');

    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();

    const result = await service.generateCustomBrief(
      ['article-1', 'article-2'],
      FeedProfile.DEFAULT,
    );

    expect(warnSpy).toHaveBeenCalledWith(
      `Custom brief title generation failed for feed profile ${FeedProfile.DEFAULT}: title model unavailable`,
    );
    expect(result.success).toBe(true);
    expect(result.customTitle).toBeNull();
    expect(mockBriefingsService.saveBrief).toHaveBeenCalledWith(
      '# Custom Brief',
      ['article-1', 'article-2'],
      FeedProfile.DEFAULT,
      { isCustom: true },
    );
  });

  it('generateCustomBrief returns the generated custom title in the result', async () => {
    mockArticlesService.getArticlesByIds.mockResolvedValue([
      createArticle({ id: 'article-1', title: 'First' }),
      createArticle({ id: 'article-2', title: 'Second' }),
    ]);
    mockProfilesService.getPromptsForProfile.mockReturnValue({
      customBriefing: 'Default custom brief prompt',
    });
    mockConfigService.getCustomBriefPrompt.mockReturnValue('brief prompt');
    mockAiService.callChatOrThrow
      .mockResolvedValueOnce('# Custom Brief')
      .mockResolvedValueOnce('AI Briefing Highlights');
    mockBriefingsService.saveBrief.mockResolvedValue('brief-uuid');

    const result = await service.generateCustomBrief(
      ['article-1', 'article-2'],
      FeedProfile.DEFAULT,
    );

    expect(result.success).toBe(true);
    expect(result.customTitle).toBe('AI Briefing Highlights');
    expect(mockBriefingsService.saveBrief).toHaveBeenCalledWith(
      '# Custom Brief',
      ['article-1', 'article-2'],
      FeedProfile.DEFAULT,
      { isCustom: true, customTitle: 'AI Briefing Highlights' },
    );
  });
});
