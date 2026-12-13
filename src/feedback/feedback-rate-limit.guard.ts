import { RateLimitGuard, RateLimitRequest } from '@libs/rate-limit';
import { Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../auth/decorators';

export const FEEDBACK_RATE_LIMIT = {
  windowMs: 60 * 60 * 1000,
  maxAttempts: 5,
};

@Injectable()
export class FeedbackRateLimitGuard extends RateLimitGuard {
  protected override resolveKey(
    request: RateLimitRequest & { user?: AuthenticatedUser },
  ): string {
    return request.user?.id
      ? `feedback:user:${request.user.id}`
      : `feedback:ip:${super.resolveKey(request)}`;
  }
}
