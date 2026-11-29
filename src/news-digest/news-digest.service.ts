import { Injectable, Logger } from '@nestjs/common';
import { ArticlesService } from '../articles/articles.service';
import { DBArticle } from '../articles/article.entity';
import { DigestArticleSelectorService } from './digest-article-selector.service';
import { DigestsService } from './digests.service';
import { DigestItem } from './entities/digest.types';

@Injectable()
export class NewsDigestService {
  private readonly logger = new Logger(NewsDigestService.name);

  constructor(
    private readonly articlesService: ArticlesService,
    private readonly digestArticleSelectorService: DigestArticleSelectorService,
    private readonly digestsService: DigestsService,
  ) {}

  buildDigest(articles: DBArticle[]): DigestItem[] {
    return articles.map((article) => ({
      articleId: article.id ?? '',
      title: article.title ?? '',
      feedSource: article.feed_source ?? '',
      url: article.url ?? '',
    }));
  }

  async runDigest(): Promise<void> {
    const articles = await this.articlesService.getYesterdayArticlesByProfile();
    const selected =
      await this.digestArticleSelectorService.selectTopArticles(articles);

    if (selected.length === 0) {
      this.logger.log('No articles selected; skipping digest');
      return;
    }

    await this.digestsService.saveDigest(this.buildDigest(selected));
  }

  async getLatestDigest(): Promise<DigestItem[]> {
    const latest = await this.digestsService.findLatest();
    return latest?.items ?? [];
  }
}
