import { Test, TestingModule } from '@nestjs/testing';
import { FeedProfile } from '../shared/types/feed';
import { Config } from './config.entity';
import { ConfigService } from './config.service';
import {
  articleSummaryPrompt,
  briefSynthesisPrompt,
  categoryClassificationPrompt,
  clusterAnalysisPrompt,
  customBriefingPrompt,
  impactRatingPrompt,
  transcriptionAnalysisPrompt,
  transcriptionClassificationPrompt,
  transcriptionSummaryPrompt,
} from './prompts';

describe('ConfigService', () => {
  let service: ConfigService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ConfigService],
    }).compile();

    service = module.get<ConfigService>(ConfigService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('formatPrompt', () => {
    it('should replace both {article_content} and {article_title} placeholders', () => {
      const template =
        '## Title\n- {article_title}\n\nContent:\n{article_content}';
      const result = service.formatPrompt(template, {
        article_content: 'Some article text',
        article_title: 'My Article Title',
      });

      expect(result).toBe(
        '## Title\n- My Article Title\n\nContent:\nSome article text',
      );
      expect(result).not.toContain('{article_title}');
      expect(result).not.toContain('{article_content}');
    });

    it('should replace {article_title} with empty string when value is explicitly undefined', () => {
      const template =
        '## Title\n- {article_title}\n\nContent:\n{article_content}';
      const result = service.formatPrompt(template, {
        article_content: 'Some text',
        article_title: undefined,
      });

      expect(result).toContain('## Title\n- \n');
    });

    it('should handle templates without {article_title} placeholder', () => {
      const template = 'Content:\n{article_content}';
      const result = service.formatPrompt(template, {
        article_content: 'Some text',
        article_title: 'Title',
      });

      expect(result).toBe('Content:\nSome text');
    });

    it('should insert values containing $ replacement patterns literally', () => {
      const result = service.formatPrompt('Summary: {summary} end', {
        summary: "cost $$5 and $& and $` and $'",
      });

      expect(result).toBe("Summary: cost $$5 and $& and $` and $' end");
    });

    it('should not substitute placeholders that appear inside an inserted value', () => {
      const result = service.formatPrompt(
        'Title: {title}\nContent: {content}',
        {
          title: 'Why {content} matters',
          content: 'Article body',
        },
      );

      expect(result).toBe(
        'Title: Why {content} matters\nContent: Article body',
      );
    });
  });

  describe('prompt builders', () => {
    it('fills the article summary prompt with the article content', () => {
      const result = service.getArticleSummaryPrompt('ARTICLE BODY');

      expect(result).toContain('ARTICLE BODY');
      expect(result).not.toContain('{article_content}');
    });

    it('fills the impact rating prompt with the summary', () => {
      const result = service.getImpactRatingPrompt('SUMMARY TEXT');

      expect(result).toContain('SUMMARY TEXT');
      expect(result).not.toContain('{summary}');
    });

    it('fills the category classification prompt with title and content', () => {
      const result = service.getCategoryClassificationPrompt(
        'TITLE TEXT',
        'CONTENT TEXT',
      );

      expect(result).toContain('TITLE TEXT');
      expect(result).toContain('CONTENT TEXT');
      expect(result).not.toContain('{title}');
      expect(result).not.toContain('{content}');
    });

    it('fills the transcription summary prompt with the transcription', () => {
      const result = service.getTranscriptionSummaryPrompt('TRANSCRIPT TEXT');

      expect(result).toContain('TRANSCRIPT TEXT');
      expect(result).not.toContain('{article_content}');
    });

    it('fills the custom briefing prompt with profile and summaries', () => {
      const result = service.getCustomBriefPrompt(
        FeedProfile.POLITICS,
        'ARTICLE SUMMARIES',
      );

      expect(result).toContain('politics');
      expect(result).toContain('ARTICLE SUMMARIES');
      expect(result).not.toContain('{feed_profile}');
      expect(result).not.toContain('{summaries_text}');
    });

    it('fills a caller prompt instead of the default custom briefing prompt', () => {
      expect(
        service.getCustomBriefPrompt(
          FeedProfile.DEFAULT,
          'SUMMARIES',
          'Custom {feed_profile}: {summaries_text}',
        ),
      ).toBe('Custom default: SUMMARIES');
    });
  });

  describe('getPrompt', () => {
    it.each<[keyof Config['prompts'], string]>([
      ['articleSummary', articleSummaryPrompt],
      ['impactRating', impactRatingPrompt],
      ['categoryClassification', categoryClassificationPrompt],
      ['clusterAnalysis', clusterAnalysisPrompt],
      ['briefSynthesis', briefSynthesisPrompt],
      ['customBriefing', customBriefingPrompt],
      ['transcriptionSummary', transcriptionSummaryPrompt],
      ['transcriptionClassification', transcriptionClassificationPrompt],
      ['transcriptionAnalysis', transcriptionAnalysisPrompt],
    ])('returns the %s prompt', (promptType, prompt) => {
      expect(service.getPrompt(promptType)).toBe(prompt);
    });

    it('returns a cluster analysis prompt that formatPrompt fills with profile and summaries', () => {
      const result = service.formatPrompt(
        service.getPrompt('clusterAnalysis'),
        {
          feed_profile: FeedProfile.TECHNOLOGY,
          cluster_summaries_text: 'CLUSTER SUMMARIES',
        },
      );

      expect(result).toBe(
        clusterAnalysisPrompt
          .replaceAll('{feed_profile}', 'technology')
          .replaceAll('{cluster_summaries_text}', 'CLUSTER SUMMARIES'),
      );
      expect(result).not.toContain('{feed_profile}');
      expect(result).not.toContain('{cluster_summaries_text}');
    });

    it('returns a brief synthesis prompt that formatPrompt fills with profile and analyses', () => {
      const result = service.formatPrompt(service.getPrompt('briefSynthesis'), {
        feed_profile: FeedProfile.BUSINESS,
        cluster_analyses_text: 'CLUSTER ANALYSES',
      });

      expect(result).toBe(
        briefSynthesisPrompt
          .replaceAll('{feed_profile}', 'business')
          .replaceAll('{cluster_analyses_text}', 'CLUSTER ANALYSES'),
      );
      expect(result).not.toContain('{feed_profile}');
      expect(result).not.toContain('{cluster_analyses_text}');
    });
  });

  describe('getBriefingConfig', () => {
    it('returns the configured defaults without options', () => {
      expect(service.getBriefingConfig()).toEqual({
        feedProfile: FeedProfile.DEFAULT,
        lookbackHours: 24,
        minArticles: 5,
        clustersQtd: 10,
        articlesPerPage: 15,
      });
    });

    it('prefers the options over the defaults', () => {
      const customPrompts = { clusterAnalysis: 'cluster prompt' };

      expect(
        service.getBriefingConfig({
          feedProfile: FeedProfile.SCIENCE,
          lookbackHours: 48,
          minArticles: 2,
          customPrompts,
        }),
      ).toEqual(
        expect.objectContaining({
          feedProfile: FeedProfile.SCIENCE,
          lookbackHours: 48,
          minArticles: 2,
          customPrompts,
        }),
      );
    });
  });

  describe('isValidImpactRating', () => {
    it.each([1, 5, 10])('accepts %p', (rating) => {
      expect(service.isValidImpactRating(rating)).toBe(true);
    });

    it.each([0, 11, -3, 5.5, NaN])('rejects %p', (rating) => {
      expect(service.isValidImpactRating(rating)).toBe(false);
    });
  });
});
