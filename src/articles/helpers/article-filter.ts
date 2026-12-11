import { SqlParams } from '@libs/database';
import {
  CalendarUnit,
  meridianoDate,
  startOfMeridianoDay,
  startOfNextMeridianoDay,
  subtractFromMeridianoDate,
} from '../../shared/helpers/meridiano-day';
import { archiveClause, ArchiveScope } from './archive-scope';

export type ArticleFilter = {
  feedProfile?: string;
  feedSource?: string;
  searchTerm?: string;
  startDate?: string;
  endDate?: string;
  preset?: string;
  category?: string;
  archiveScope?: ArchiveScope;
};

const PRESET_LOOKBACKS = new Map<string, readonly [number, CalendarUnit]>([
  ['last_week', [7, 'days']],
  ['last_30d', [30, 'days']],
  ['last_3m', [3, 'months']],
  ['last_12m', [12, 'months']],
]);

function presetWindow(
  preset: string,
  now: Date,
): { startDate: string; endDate: string } | undefined {
  if (preset === 'yesterday') {
    const yesterday = subtractFromMeridianoDate(now, 1, 'days');
    return { startDate: yesterday, endDate: yesterday };
  }

  const lookback = PRESET_LOOKBACKS.get(preset);
  if (!lookback) {
    return undefined;
  }

  const [amount, unit] = lookback;
  return {
    startDate: subtractFromMeridianoDate(now, amount, unit),
    endDate: meridianoDate(now),
  };
}

export function compileArticleFilter(
  filter: ArticleFilter,
  now = new Date(),
): { where: string; params: SqlParams } {
  const { feedProfile, feedSource, searchTerm, category, preset } = filter;
  const window = preset ? presetWindow(preset, now) : undefined;
  const startDate = window?.startDate ?? filter.startDate;
  const endDate = window?.endDate ?? filter.endDate;

  const clauses: string[] = [];
  const params: SqlParams = [];

  const scopeClause = archiveClause(filter.archiveScope ?? 'active');
  if (scopeClause) {
    clauses.push(scopeClause);
  }

  if (feedProfile) {
    clauses.push('feed_profile = ?');
    params.push(feedProfile);
  }

  if (feedSource) {
    clauses.push('feed_source = ?');
    params.push(feedSource);
  }

  if (searchTerm) {
    clauses.push(
      '(title LIKE ? OR raw_content LIKE ? OR processed_content LIKE ?)',
    );
    const searchPattern = `%${searchTerm}%`;
    params.push(searchPattern, searchPattern, searchPattern);
  }

  // DATE(published_date) truncates a UTC wall clock, cutting the Sao Paulo day
  // at 21:00 (issue #333), so the window compares instants.
  if (startDate) {
    clauses.push('published_date >= ?');
    params.push(startOfMeridianoDay(startDate).toISOString());
  }

  if (endDate) {
    clauses.push('published_date < ?');
    params.push(startOfNextMeridianoDay(endDate).toISOString());
  }

  if (category) {
    clauses.push('categories LIKE ?');
    params.push(`%"${category}"%`);
  }

  return {
    where: clauses.length > 0 ? clauses.join(' AND ') : 'TRUE',
    params,
  };
}
