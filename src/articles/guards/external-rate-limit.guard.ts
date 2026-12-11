import {
  RateLimitGuard,
  RateLimitService,
  RateLimitRequest,
} from '@libs/rate-limit';
import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StaticCredential } from '../../shared/helpers/static-credential';
import { ConfigService } from '../../config/config.service';
import { EXTERNAL_TOKEN_HEADER } from './external-token.guard';

@Injectable()
export class ExternalRateLimitGuard extends RateLimitGuard {
  constructor(
    reflector: Reflector,
    rateLimitService: RateLimitService,
    private readonly configService: ConfigService,
  ) {
    super(reflector, rateLimitService);
  }

  protected override resolveKey(request: RateLimitRequest): string {
    const digest = StaticCredential.from(
      this.configService.getExternalApiTokens(),
    ).verifiedDigest(request, EXTERNAL_TOKEN_HEADER);

    return digest
      ? `external:token:${digest}`
      : `external:ip:${super.resolveKey(request)}`;
  }
}
