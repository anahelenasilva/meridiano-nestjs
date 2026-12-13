import { DBArticle } from '../../articles/article.entity';
import { ProcessingStep } from './processing-errors';

export const PROCESSING_NOTIFIER = Symbol('PROCESSING_NOTIFIER');

export interface ProcessingFailureNotification {
  article: DBArticle;
  step: ProcessingStep;
  error: string;
}

export interface ProcessingNotifier {
  notifyFailure(notification: ProcessingFailureNotification): Promise<void>;
}
