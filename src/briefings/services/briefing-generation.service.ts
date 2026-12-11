import { Injectable, Logger } from '@nestjs/common';
import { AiService } from '../../ai/ai.service';
import {
  BriefingCandidate,
  ClusterAnalysis,
} from '../../articles/article.entity';
import { ArticlesService } from '../../articles/articles.service';
import { ConfigService } from '../../config/config.service';
import { ProfilesService } from '../../profiles/profiles.service';
import { FeedProfile } from '../../shared/types/feed';
import { ArticleClusterer } from '../article-clusterer';
import { BriefingsService } from '../briefings.service';
import {
  BriefGenerationOptions,
  GenerateBriefResult,
  SimpleBriefResult,
} from '../entities/briefing.types';

@Injectable()
export class BriefingGenerationService {
  private readonly logger = new Logger(BriefingGenerationService.name);

  constructor(
    private readonly articlesService: ArticlesService,
    private readonly briefingsService: BriefingsService,
    private readonly aiService: AiService,
    private readonly configService: ConfigService,
    private readonly profilesService: ProfilesService,
    private readonly articleClusterer: ArticleClusterer,
  ) {}

  private async analyzeCluster(
    clusterArticles: BriefingCandidate[],
    feedProfile: FeedProfile,
    clusterIndex: number,
    customPrompt?: string,
  ): Promise<ClusterAnalysis | null> {
    if (clusterArticles.length === 0) {
      return null;
    }

    this.logger.log(
      `  Analyzing Cluster ${clusterIndex} (${clusterArticles.length} articles)`,
    );

    const maxSummariesPerCluster = 10;
    const selectedArticles = clusterArticles.slice(0, maxSummariesPerCluster);

    const clusterSummariesText = selectedArticles
      .filter((article) => article.processed_content != null)
      .map((article) => `- ${article.processed_content}`)
      .join('\n\n');

    if (!clusterSummariesText) {
      return null;
    }

    const profilePrompts =
      this.profilesService.getPromptsForProfile(feedProfile);
    const promptToUse =
      customPrompt ||
      profilePrompts.clusterAnalysis ||
      this.configService.getPrompt('clusterAnalysis');
    const analysisPrompt = this.configService.formatPrompt(promptToUse, {
      feed_profile: feedProfile,
      cluster_summaries_text: clusterSummariesText,
    });

    const clusterAnalysis =
      await this.aiService.callChatOrThrow(analysisPrompt);

    if (!clusterAnalysis) {
      return null;
    }

    if (
      clusterAnalysis.toLowerCase().includes('unrelated') &&
      clusterArticles.length <= 2
    ) {
      return null;
    }

    return {
      topic: `Cluster ${clusterIndex + 1}`,
      analysis: clusterAnalysis,
      size: clusterArticles.length,
    };
  }

  async generateBrief(
    feedProfile: FeedProfile,
    options: Partial<BriefGenerationOptions> = {},
  ): Promise<GenerateBriefResult> {
    const profileWindow =
      this.profilesService.getFeedConfig(feedProfile)?.briefing;
    const briefingConfig = this.configService.getBriefingConfig({
      feedProfile,
      lookbackHours: options.lookbackHours ?? profileWindow?.lookbackHours,
      minArticles: options.minArticles ?? profileWindow?.minArticles,
      customPrompts: options.customPrompts,
    });

    this.logger.log(
      `Starting Brief Generation [${feedProfile}], last ${briefingConfig.lookbackHours}h, min ${briefingConfig.minArticles} articles`,
    );

    const articles = await this.articlesService.getArticlesForBriefing(
      briefingConfig.lookbackHours,
      feedProfile,
    );

    if (!articles || articles.length < briefingConfig.minArticles) {
      const error = `Not enough recent articles (${articles?.length || 0}) for profile '${feedProfile}'. Min required: ${briefingConfig.minArticles}.`;
      this.logger.warn(error);
      return { success: false, error };
    }

    this.logger.log(`Generating brief from ${articles.length} articles.`);

    const articleIds = articles.map((a) => a.id);
    const clusters = this.articleClusterer.cluster(
      articles,
      briefingConfig.clustersQtd,
    );

    const articleById = new Map(articles.map((a) => [a.id, a]));
    const clusterGroups = clusters.map((cluster) =>
      cluster.articleIds
        .map((id) => articleById.get(id))
        .filter((a): a is BriefingCandidate => a !== undefined),
    );

    this.logger.log('Analyzing clusters...');
    const clusterAnalyses: ClusterAnalysis[] = [];
    // AI API rate-limit guard between cluster calls; skipped after the last cluster
    const { clusterAnalysisDelayMs } = this.configService.getProcessingConfig();

    for (let index = 0; index < clusterGroups.length; index++) {
      const clusterArticles = clusterGroups[index];

      if (clusterArticles.length === 0) continue;

      const analysis = await this.analyzeCluster(
        clusterArticles,
        feedProfile,
        index,
        options.customPrompts?.clusterAnalysis,
      );

      if (analysis) {
        clusterAnalyses.push(analysis);
      }

      if (clusterAnalysisDelayMs > 0 && index < clusterGroups.length - 1) {
        await new Promise((resolve) =>
          setTimeout(resolve, clusterAnalysisDelayMs),
        );
      }
    }

    if (clusterAnalyses.length === 0) {
      const error = 'No meaningful clusters found or analyzed.';
      this.logger.warn(error);
      return { success: false, error };
    }

    clusterAnalyses.sort((a, b) => b.size - a.size);

    const clusterAnalysesText = clusterAnalyses
      .slice(0, 5)
      .map(
        (cluster, index) =>
          `--- Cluster ${index + 1} (${cluster.size} articles) ---\nAnalysis: ${cluster.analysis}\n`,
      )
      .join('\n');

    const profilePrompts =
      this.profilesService.getPromptsForProfile(feedProfile);
    const promptToUse =
      options.customPrompts?.briefSynthesis ||
      profilePrompts.briefSynthesis ||
      this.configService.getPrompt('briefSynthesis');
    const briefSynthesisPrompt = this.configService.formatPrompt(promptToUse, {
      feed_profile: feedProfile,
      cluster_analyses_text: clusterAnalysesText,
    });

    const finalBriefMarkdown =
      await this.aiService.callChatOrThrow(briefSynthesisPrompt);

    if (!finalBriefMarkdown) {
      const error = 'Could not synthesize final brief.';
      this.logger.warn(`Brief Generation Failed [${feedProfile}]: ${error}`);
      return { success: false, error };
    }

    try {
      const briefingId = await this.briefingsService.saveBrief(
        finalBriefMarkdown,
        articleIds,
        feedProfile,
      );

      this.logger.log(
        `Brief Generation Finished Successfully [${feedProfile}]`,
      );

      return {
        success: true,
        briefingId,
        content: finalBriefMarkdown,
        stats: {
          articlesAnalyzed: articles.length,
          clustersGenerated: clusters.length,
          clustersUsed: clusterAnalyses.length,
        },
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to save brief',
      };
    }
  }

  async generateCustomBrief(
    articleIds: string[],
    feedProfile: FeedProfile,
    customPrompt?: string,
  ): Promise<SimpleBriefResult> {
    this.logger.log(
      `Generating Custom Brief [${feedProfile}] with ${articleIds.length} articles`,
    );

    const articles = await this.articlesService.getArticlesByIds(articleIds);

    const articlesWithContent = articles.filter(
      (a) => a.processed_content != null,
    );

    if (articlesWithContent.length === 0) {
      return {
        success: false,
        error: 'No articles with processed content found',
      };
    }

    const summariesText = articlesWithContent
      .map(
        (article, index) =>
          `${index + 1}. **${article.title}** (Impact: ${article.impact_rating || 'N/A'})\n   ${article.processed_content}\n`,
      )
      .join('\n');

    const profilePrompts =
      this.profilesService.getPromptsForProfile(feedProfile);
    const promptToUse = customPrompt || profilePrompts.customBriefing;
    const briefPrompt = this.configService.getCustomBriefPrompt(
      feedProfile,
      summariesText,
      promptToUse,
    );

    const briefContent = await this.aiService.callChatOrThrow(briefPrompt);

    if (!briefContent) {
      return { success: false, error: 'Failed to generate brief content' };
    }

    let customTitle: string | undefined;
    try {
      const titlePrompt = `Give this briefing a short title (max 8 words): \n\n${briefContent.slice(0, 500)}`;
      customTitle =
        (await this.aiService.callChatOrThrow(titlePrompt)) || undefined;
    } catch (error) {
      this.logger.warn(
        `Custom brief title generation failed for [${feedProfile}]: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    try {
      const briefingId = await this.briefingsService.saveBrief(
        briefContent,
        articleIds,
        feedProfile,
        { isCustom: true, customTitle: customTitle || undefined },
      );

      return {
        success: true,
        briefingId,
        content: briefContent,
        customTitle: customTitle ?? null,
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to save brief',
      };
    }
  }
}
